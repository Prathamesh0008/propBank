"use client";
import {useEffect,useRef,useState} from 'react';
import {apiFetch} from '@/lib/api-client';
import {publishDataRefresh} from '@/lib/data-refresh';
import {useQueryClient} from '@tanstack/react-query';
import {loadHeroPropertyOptions,type HeroPropertyOption} from './hero-property-options';
import type {HeroSlide} from '@/lib/hero-banners';
import {ArrowUp,ArrowDown} from 'lucide-react';
import styles from './AdminHeroBanners.module.css';
async function call(url:string,init?:RequestInit){const response=await apiFetch(url,init);const data=await response.json().catch(()=>null);if(!response.ok||!data?.success)throw Error(data?.message||'Request failed. Please retry.');return data;}
function Preview({src}:{src:string}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const controller=new AbortController();let local='',cancelled=false;setUrl('');if(src.startsWith('/images/')){setUrl(src);return;}void apiFetch(src,{signal:controller.signal}).then(async response=>{if(!response.ok)throw Error();const blob=await response.blob();if(!blob.type.startsWith('image/'))throw Error();if(!cancelled){local=URL.createObjectURL(blob);setUrl(local);}}).catch(()=>{});return()=>{cancelled=true;controller.abort();if(local)URL.revokeObjectURL(local);};},[src]);
 return url?<img src={url} alt="Hero banner preview"/>:<p>Preview unavailable or loading.</p>;
}
export default function AdminHeroBanners(){
 const [slides,setSlides]=useState<HeroSlide[]>([]),[version,setVersion]=useState<number|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [choices,setChoices]=useState<HeroPropertyOption[]>([]),[choicesStatus,setChoicesStatus]=useState<'loading'|'ready'|'error'>('loading');
 const published=useRef<HeroSlide[]>([]);
 const lock=useRef(false),cache=useQueryClient();
 useEffect(()=>{const controller=new AbortController();void call('/api/admin/hero-banners',{signal:controller.signal}).then(data=>{published.current=data.version===0?[]:data.slides;setSlides(published.current);setVersion(data.version);}).catch(error=>{if(!controller.signal.aborted)setError(error.message);});return()=>controller.abort();},[]);
 useEffect(()=>{const controller=new AbortController();void loadHeroPropertyOptions(cursor=>call('/api/properties/search?'+new URLSearchParams({pageSize:'100',...(cursor?{cursor}:{})}),{signal:controller.signal})).then(options=>{setChoices(options);setChoicesStatus('ready');}).catch(()=>{if(!controller.signal.aborted){setChoices([]);setChoicesStatus('error');}});return()=>controller.abort();},[]);
 async function upload(file:File,id:string){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>4*1024*1024)throw Error('Choose a JPEG, PNG or WebP image up to 4 MB.');const form=new FormData();form.set('image',file);const data=await call('/api/admin/hero-banners/upload',{method:'POST',body:form});setSlides(previous=>previous.map(slide=>slide.id===id?{...slide,imageUrl:data.imageUrl,propertyImage:false}:slide));setMessage('Image ready to save.');}catch(error){setError((error as Error).message);}finally{lock.current=false;setBusy(false);}}
 function move(index:number,offset:number){setSlides(previous=>{const next=[...previous];[next[index],next[index+offset]]=[next[index+offset],next[index]];return next;});}
 async function save(id:string,remove=false){if(lock.current||version===null)return;const slide=slides.find(row=>row.id===id);if(!remove&&(!slide?.imageUrl||!slide.propertyId||choicesStatus!=='ready'||!choices.some(choice=>choice.id===slide.propertyId))){setError('Upload an image and select an available property.');return;}lock.current=true;setBusy(true);setError('');setMessage('');try{const old=published.current;let next=remove?old.filter(row=>row.id!==id):old.some(row=>row.id===id)?old.map(row=>row.id===id?slide!:row):[...old,slide!];next=next.sort((a,b)=>slides.findIndex(row=>row.id===a.id)-slides.findIndex(row=>row.id===b.id));const data=await call('/api/admin/hero-banners',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({version,slides:next})});published.current=data.slides;setSlides(previous=>{const drafts=previous.filter(row=>!old.some(saved=>saved.id===row.id)&&row.id!==id);return [...data.slides,...drafts];});setVersion(data.version);await cache.invalidateQueries({queryKey:['publicHeroBanners']});publishDataRefresh(['settings']);setMessage(remove?'Banner removed.':'Banner saved.');}catch(error){setError((error as Error).message);}finally{lock.current=false;setBusy(false);}}
 function remove(id:string){if(!published.current.some(row=>row.id===id)){setSlides(previous=>previous.filter(row=>row.id!==id));return;}if(window.confirm('Remove this banner?'))void save(id,true);}

 return <section className={styles.workspace} aria-label="Homepage Hero Banners"><h3>Homepage Hero Banners</h3>
  {version===null?<p role="status">Loading banners…</p>:<>
   {!slides.length&&<p>No homepage banners yet.</p>}
   {slides.map((slide,index)=><article className={styles.slide} key={slide.id}>
    <header><strong>Banner {index+1}</strong><div className={styles.order}>{slides.length>1&&<><button type="button" aria-label={`Move banner ${index+1} up`} disabled={busy||index===0} onClick={()=>move(index,-1)}><ArrowUp size={17}/></button><button type="button" aria-label={`Move banner ${index+1} down`} disabled={busy||index===slides.length-1} onClick={()=>move(index,1)}><ArrowDown size={17}/></button></>}</div></header>
    {slide.imageUrl&&<Preview src={slide.imageUrl}/>}
    <label className={styles.upload}>{slide.imageUrl?'Replace Image':'Upload Image'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(file)void upload(file,slide.id);}}/></label>
    <label>Linked Property<select aria-label={`Linked property for banner ${index+1}`} value={slide.propertyId} disabled={busy||choicesStatus!=='ready'} onChange={event=>{const id=event.target.value;setSlides(previous=>previous.map(row=>row.id===slide.id?{...row,propertyId:id,propertyLabel:choices.find(choice=>choice.id===id)?.label}:row));}}><option value="">{choicesStatus==='loading'?'Loading properties…':choicesStatus==='error'?'Property list unavailable':choices.length?'Select Property':'No available properties'}</option>{slide.propertyId&&!choices.some(choice=>choice.id===slide.propertyId)&&<option value={slide.propertyId} disabled>{slide.propertyLabel||'Previously linked property'} — unavailable</option>}{choices.map(choice=><option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label>
    {choicesStatus==='error'&&<p role="alert">Could not load the complete property list. Reload this page to retry.</p>}
    <label className={styles.check}>Show on Homepage <input type="checkbox" checked={slide.active} disabled={busy} onChange={event=>{const active=event.target.checked;setSlides(previous=>previous.map(row=>row.id===slide.id?{...row,active}:row));}}/></label>
    <div className={styles.actions}><button className={styles.save} type="button" disabled={busy} onClick={()=>void save(slide.id)}>Save Banner</button><button type="button" disabled={busy} onClick={()=>remove(slide.id)}>Remove</button></div>
   </article>)}
   <button type="button" disabled={busy||slides.length>=12} onClick={()=>setSlides(previous=>[...previous,{id:crypto.randomUUID(),imageUrl:'',propertyId:'',active:true,imageVersion:1,order:previous.length}])}>Add Banner</button>
   {busy&&<progress aria-label="Saving Hero banners"/>}
  </>}{error&&<p role="alert">{error}</p>}{version===null&&error&&<button type="button" onClick={()=>window.location.reload()}>Retry</button>}{message&&<p role="status">{message}</p>}
 </section>;
}
