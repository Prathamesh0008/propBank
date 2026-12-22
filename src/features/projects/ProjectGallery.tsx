"use client";

import {useEffect,useRef,useState} from 'react';
import {Building2} from 'lucide-react';
import styles from './Projects.module.css';

export type PhotoOrientation='unknown'|'portrait'|'landscape'|'balanced';
type Photo={url?:string;kind?:string};

export function ProjectImage({src,alt,className='',eager=false,onOrientation}:{
 src?:string;alt:string;className?:string;eager?:boolean;onOrientation?:(value:PhotoOrientation)=>void;
}){
 const [failed,setFailed]=useState(false);
 const [orientation,setOrientation]=useState<PhotoOrientation>('unknown');
 useEffect(()=>{setFailed(false);setOrientation('unknown');},[src]);
 return <div className={`${styles.projectImage} ${className}`} data-orientation={orientation}>
  {src&&!failed?<img src={src} alt={alt} loading={eager?'eager':'lazy'} decoding="async"
   onLoad={event=>{const image=event.currentTarget,ratio=image.naturalWidth/image.naturalHeight;const next:PhotoOrientation=ratio<.85?'portrait':ratio>1.2?'landscape':'balanced';setOrientation(next);onOrientation?.(next);}}
   onError={()=>{setFailed(true);onOrientation?.('unknown');}}/>:
   <div className={styles.imagePlaceholder} role="img" aria-label={alt||'Project image unavailable'}><Building2 size={34} strokeWidth={1.2} aria-hidden="true"/><span>Image unavailable</span></div>}
 </div>;
}

export default function ProjectGallery({photos,name,onOrientation}:{photos:Photo[];name:string;onOrientation?:(value:PhotoOrientation)=>void}){
 const [selected,setSelected]=useState(0),rail=useRef<HTMLDivElement>(null);
 const photoKey=photos.map(p=>p.url).join('|');
 useEffect(()=>{setSelected(0);},[photoKey]);
 const active=Math.min(selected,Math.max(photos.length-1,0));
 function select(index:number){setSelected(index);onOrientation?.('unknown');}
 return <div className={styles.galleryShowcase} data-empty={!photos.length||undefined}>
  <div className={styles.galleryStage}>
   <ProjectImage key={photos[active]?.url||'empty'} src={photos[active]?.url} alt={`${name} — photo ${active+1}`} className={styles.galleryPhoto} eager onOrientation={onOrientation}/>
   {photos.length>1&&<span className={styles.photoCount}>{active+1} / {photos.length}</span>}
  </div>
  {photos.length>1&&<div className={styles.photoRail} ref={rail} role="group" aria-label="Project photos">
   {photos.map((photo,index)=><button type="button" key={photo.url||`photo-${index}`} data-photo-index={index} aria-label={`View photo ${index+1}`} aria-pressed={active===index}
    onClick={()=>select(index)} onKeyDown={event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?photos.length-1:(index+(event.key==='ArrowRight'?1:-1)+photos.length)%photos.length;select(next);rail.current?.querySelector<HTMLButtonElement>(`[data-photo-index="${next}"]`)?.focus();}}>
    <ProjectImage src={photo.url} alt="" className={styles.galleryThumb}/>
   </button>)}
  </div>}
 </div>;
}
