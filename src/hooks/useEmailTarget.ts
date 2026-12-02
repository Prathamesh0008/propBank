"use client";
import {useEffect,useRef,useState} from 'react';
import {emailRecordTarget} from '@/lib/email-links';
/** Focus existing authorized DOM only. Never fetch or activate a relationship. */
export function useEmailTarget(key:string,prefix:string,ids:string[],ready:boolean){
 const [missing,setMissing]=useState(false),seen=useRef(''),signature=ids.join('|');
 useEffect(()=>{
  if(!ready)return;const target=key?emailRecordTarget(window.location.search,key):window.location.hash.slice(1);
  if(!target)return;if(!ids.includes(target)){if(key)setMissing(true);return;}
  setMissing(false);const identity=key+':'+target;if(seen.current===identity)return;
  const focus=()=>{const node=document.getElementById(prefix+target);if(!node)return false;seen.current=identity;let parent=node.parentElement;while(parent){if(parent.tagName==='DETAILS')(parent as HTMLDetailsElement).open=true;parent=parent.parentElement;}node.setAttribute('tabindex','-1');node.style.scrollMarginTop='112px';node.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});node.focus({preventScroll:true});return true;};
  let observer:MutationObserver|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  const frame=requestAnimationFrame(()=>{if(focus())return;observer=new MutationObserver(()=>{if(focus())observer?.disconnect();});observer.observe(document.body,{childList:true,subtree:true});timer=setTimeout(()=>observer?.disconnect(),3000);});
  return()=>{cancelAnimationFrame(frame);observer?.disconnect();if(timer)clearTimeout(timer);};
 },[key,prefix,signature,ready]);
 return missing?'The requested record is not in your authorized results currently loaded. It may be unavailable; use the existing filters or Load More where offered.':'';
}
