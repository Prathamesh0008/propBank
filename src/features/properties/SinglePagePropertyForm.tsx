"use client";
import {Children,cloneElement,isValidElement,useEffect,useRef,useState,type RefObject,type ReactElement,type ReactNode} from 'react';
import {clearFieldFeedback,focusInvalidControl,formControls,showFieldErrors} from '@/lib/form-feedback';
import styles from './SinglePagePropertyForm.module.css';
export const PROPERTY_SECTIONS=['Basic Property Details','Property Type and Configuration','Address and Location','Rent / Sale / Listing Details','Agreement and Possession Details','Amenities and Additional Details','Property Images and Documents','Final Review and Submit'] as const;
export function propertySection(name:string){
 if(['structure','propertyType','propertyCategory','configuration','carpetArea','constructedArea','plotArea','floor','carpetAreaUnit','plotAreaUnit'].includes(name))return 2;
 if(['location','structuredAddress','unitNumber'].includes(name))return 3;
 if(['listingType','rentalStatus','saleStatus','monthlyRent','expectedRent','securityDeposit','sellingPrice','preLeased'].includes(name)||name.startsWith('buyer'))return 4;
 if(/agreement|paymentDue|noticePeriod|lockInPeriod|possession|escalation|rentSchedule|tenant|mobileNumber|reportedOwner|nextAgreement/i.test(name))return 5;
 if(['unitCondition','furnishedChecklist','maintenanceToBePaidBy','projectCondition','specificComments','amenities'].includes(name))return 6;
 if(['images','internalImages','documents'].includes(name))return 7;
 return 1;
}
type Parts={panel:unknown;field?:unknown;client?:unknown;address?:unknown;purpose?:unknown;schedule?:unknown;nextAgreement?:unknown;review?:unknown};
/** Reuse the existing controls and callbacks; only their presentation changes. */
export function projectPropertySection(nodes:ReactNode,section:number,parts:Parts,origin=1,ancestry=''):ReactNode[]{
 return Children.toArray(nodes).flatMap<ReactNode>(node=>{
  if(!isValidElement(node))return origin===section?[node]:[];
  const source=node as ReactElement<Record<string,any>>,key=ancestry+'/'+String(source.key),element=cloneElement(source,{key}),p=element.props;
  if(element.type===parts.panel){const fallback=({1:1,2:4,3:3,4:5,5:7,6:8} as Record<number,number>)[p.number];const children=projectPropertySection(p.children,section,parts,fallback,key);return children.length?[<fieldset key={key} data-form-step={p.number} disabled={p.locked}>{children}</fieldset>]:[];}
  if(parts.client&&element.type===parts.client){const fields=section===1?['propertyTitle']:section===2?['structure','areaUnit','carpetAreaUnit','constructedAreaUnit','plotAreaUnit']:[];return fields.length?[cloneElement(element,{onlyFields:fields,hideLegend:true})]:[];}
  if(parts.field&&element.type===parts.field)return propertySection(String(p.name))===section?[element]:[];
  const target=p['data-client-section']||(parts.address&&element.type===parts.address?3:parts.schedule&&element.type===parts.schedule?5:parts.nextAgreement&&element.type===parts.nextAgreement?5:undefined);
  if(target)return target===section?[element]:[];
  if(parts.purpose&&element.type===parts.purpose)return section===4?[cloneElement(element,{section:'details'})]:section===7?[cloneElement(element,{section:'media'})]:[];
  if(parts.review&&element.type===parts.review)return section===8?[<p key={key}>Review the details above before submitting.</p>]:[];
  if(typeof element.type==='string'&&/^h[1-6]$|^legend$/.test(element.type))return [];
  if(!p.children)return origin===section?[element]:[];
  const children=projectPropertySection(p.children,section,parts,origin,key);return children.length?[cloneElement(element,{},children)]:[];
 });
}
export function SinglePagePropertySections({panels,parts}:{panels:ReactNode;parts:Parts}){return <div className={styles.sections}>{PROPERTY_SECTIONS.map((title,index)=><section key={title} id={'property-section-'+(index+1)} aria-labelledby={'property-heading-'+index} className={styles.section}><h2 id={'property-heading-'+index}>{title}</h2>{projectPropertySection(panels,index+1,parts)}</section>)}</div>;}
export function focusSinglePageError(form:HTMLFormElement,name?:string,message?:string){requestAnimationFrame(()=>{const controls=formControls(form),target=controls.find(control=>name&&(control.getAttribute('name')===name||control.getAttribute('data-field')===name||control.closest('[data-field]')?.getAttribute('data-field')===name))||controls.find(control=>control.getAttribute('aria-invalid')==='true')||controls.find(control=>'checkValidity' in control&&!(control as HTMLInputElement).checkValidity())||controls[0];if(target&&message){const field=target.getAttribute('name')||target.getAttribute('data-field');if(field)showFieldErrors(form,{[field]:message},false);}focusInvalidControl(target);});}
export function usePropertyLeaveWarning(dirty:boolean){const saved=useRef(false);useEffect(()=>{const warn=(event:BeforeUnloadEvent)=>{if(dirty&&!saved.current){event.preventDefault();event.returnValue='';}};const click=(event:MouseEvent)=>{const link=(event.target as Element)?.closest?.('a[href]');if(!link||event.defaultPrevented||!dirty||saved.current)return;const url=new URL(link.getAttribute('href')!,location.href);if(url.origin===location.origin&&url.pathname===location.pathname&&url.search===location.search)return;if(!window.confirm('Leave without saving your property details?')){event.preventDefault();event.stopPropagation();}};const navigation=(window as Window & {navigation?:EventTarget}).navigation;const traverse=(event:Event)=>{if((event as Event & {navigationType?:string}).navigationType==='traverse'&&event.cancelable&&dirty&&!saved.current&&!window.confirm('Leave without saving your property details?'))event.preventDefault();};window.addEventListener('beforeunload',warn);document.addEventListener('click',click,true);navigation?.addEventListener('navigate',traverse);return()=>{window.removeEventListener('beforeunload',warn);document.removeEventListener('click',click,true);navigation?.removeEventListener('navigate',traverse);};},[dirty]);return {saved,canLeave:()=>saved.current||!dirty||window.confirm('Leave without saving your property details?')};}

/** Native validity gates submission without changing existing business validators. */
export function usePropertyFormValidity(root:RefObject<HTMLFormElement|null>){
 const [valid,setValid]=useState(false);
 useEffect(()=>{
  const form=root.current;if(!form)return;
  const update=(event?:Event)=>{
   if(event?.target instanceof HTMLElement)clearFieldFeedback(event.target);
   // checkValidity() emits invalid events, which the global feedback listener
   // focuses. Read validity passively while editing so unfinished fields cannot
   // steal focus. Keep explicit submit-time validation in the form handlers.
   setValid(Array.from(form.elements).every(control=>!('willValidate' in control)||!control.willValidate||(control as HTMLInputElement).validity.valid));
  };
  const blur=(event:Event)=>{
   const control=event.target as HTMLInputElement;
   if(control.name&&control.willValidate&&!control.validity.valid)showFieldErrors(form,{[control.name]:control.validationMessage},false);
  };
  update();form.addEventListener('input',update);form.addEventListener('change',update);form.addEventListener('focusout',blur);
  return()=>{form.removeEventListener('input',update);form.removeEventListener('change',update);form.removeEventListener('focusout',blur);};
 });
 return valid;
}
