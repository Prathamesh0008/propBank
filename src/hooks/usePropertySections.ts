"use client";
import {useEffect,useRef,useState} from 'react';

export const propertySections=['overview','pending-connections','relationships','agreement','documents','maintenance','inspection','reports','visits','negotiation','activity'];

/** Existing anchors remain native links; observing sections never reads account data. */
export function usePropertySections(propertyId:string|undefined,ready:boolean){
  const root=useRef<HTMLElement>(null),nav=useRef<HTMLElement>(null);
  const [active,setActive]=useState('overview');
  useEffect(()=>{
    if(!ready||!root.current||!nav.current)return;
    const page=root.current,bar=nav.current;
    const header=Array.from(document.querySelectorAll<HTMLElement>('header')).find(node=>!page.contains(node)&&['sticky','fixed'].includes(getComputedStyle(node).position));
    let observer:IntersectionObserver|undefined,lastOffset=-1;
    const measure=()=>{
      const height=Math.ceil(header?.getBoundingClientRect().height||0),offset=height+Math.ceil(bar.getBoundingClientRect().height)+12;
      page.style.setProperty('--hub-header-height',height+'px');page.style.setProperty('--hub-scroll-offset',offset+'px');
      if(lastOffset===offset)return;lastOffset=offset;observer?.disconnect();
      if(typeof IntersectionObserver==='undefined')return;
      const visible=new Set<HTMLElement>();
      observer=new IntersectionObserver(entries=>{
        for(const entry of entries){if(entry.isIntersecting)visible.add(entry.target as HTMLElement);else visible.delete(entry.target as HTMLElement);}
        const first=[...visible].sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top)[0];
        if(first)setActive(first.id);
      },{rootMargin:`-${offset}px 0px -45% 0px`,threshold:0});
      page.querySelectorAll<HTMLElement>('[data-hub-section]').forEach(section=>observer!.observe(section));
    };
    measure();
    const resize=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):undefined;
    if(header)resize?.observe(header);resize?.observe(bar);
    const hash=()=>{const hashId=window.location.hash.slice(1),id=hashId==='rent'?'overview':hashId;if(!propertySections.includes(id))return;setActive(id);const target=page.querySelector<HTMLElement>('#'+id);target?.scrollIntoView({block:'start',behavior:'auto'});target?.focus({preventScroll:true});};hash();
    window.addEventListener('resize',measure);window.addEventListener('hashchange',hash);
    return()=>{observer?.disconnect();resize?.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('hashchange',hash);};
  },[propertyId,ready]);
  useEffect(()=>{
    const link=nav.current?.querySelector<HTMLElement>(`a[href="#${active}"]`),bar=nav.current;
    if(!link||!bar)return;
    const left=link.offsetLeft,right=left+link.offsetWidth;
    if(left<bar.scrollLeft||right>bar.scrollLeft+bar.clientWidth)bar.scrollTo({left:Math.max(0,left-(bar.clientWidth-link.offsetWidth)/2),behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
  },[active]);
  function navigate(id:string){
    const target=root.current?.querySelector<HTMLElement>('#'+id);if(!target)return;
    setActive(id);target.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
    target.focus({preventScroll:true});
    if(window.location.hash!=='#'+id)window.history.pushState(null,'','#'+id);
  }
  return{root,nav,active,navigate};
}
