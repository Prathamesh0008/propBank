"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import Image from "next/image";
import {HERO_DEFAULT_IMAGES,type PublicHeroSlide} from '@/lib/hero-banners';
import styles from "./HeroSection.module.css";

export const HERO_PHOTOGRAPHS = HERO_DEFAULT_IMAGES;

/** Timing is isolated from the hero copy and the homepage's search/data state. */
export default function HeroImageCarousel({ bannerImages = [],slides,onOpen }: { bannerImages?: string[];slides?:PublicHeroSlide[];onOpen?:(event:MouseEvent<HTMLAnchorElement>,slide:PublicHeroSlide)=>void }) {
  const configured = Array.isArray(bannerImages) ? bannerImages.filter(src => typeof src === "string" && src.trim()) : [];
  const photographs = slides!==undefined?slides.map(slide=>({src:slide.imageUrl,alt:slide.title||'Featured property architecture',desktop:slide.desktop||'50% 50%',mobile:slide.mobile||'50% 50%',href:slide.href,id:slide.id})):configured.length ? configured.map(src => ({ src, alt: "Featured property architecture", desktop: "50% 50%", mobile: "50% 50%",href:"",id:src })) : HERO_PHOTOGRAPHS.map(photo=>({...photo,href:"",id:photo.src}));
  const signature = photographs.map(photo => photo.src).join("|");
  const [selected, setSelected] = useState(0);
  const [loaded, setLoaded] = useState<string[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  // Start paused until the browser's accessibility preference has been read.
  const [reducedMotion, setReducedMotion] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [focused,setFocused]=useState(false);
  const transitionUntil=useRef(0);
  const index = selected % Math.max(1,photographs.length);
  const next = (index + 1) % Math.max(1,photographs.length);
  const source = (slide: number) => failed.includes(photographs[slide].src)
    ? HERO_PHOTOGRAPHS[slide % HERO_PHOTOGRAPHS.length].src : photographs[slide].src;
  const nextReady = photographs.length>0&&loaded.includes(source(next));
  const current=photographs[index];

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    const visibility = () => setHidden(document.hidden);
    update(); visibility();
    preference.addEventListener("change", update);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      preference.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    if (photographs.length < 2 || reducedMotion || hidden || focused || !nextReady) return;
    const timer = window.setInterval(() => {transitionUntil.current=Date.now()+400;setSelected(value => (value + 1) % photographs.length);}, 3000);
    return () => window.clearInterval(timer);
  }, [signature, photographs.length, index, nextReady, reducedMotion, hidden,focused]);

  return <div className={styles.scene} role="region" aria-roledescription="carousel" aria-label="Property architecture photographs">
    {photographs.map((photo, slide) => <div key={`${slide}-${photo.src}`}
      className={`${styles.frame} ${slide === index ? styles.activeFrame : ""}`} aria-hidden={slide !== index}
      style={{
        "--hero-focal-desktop": (failed.includes(photo.src) ? HERO_PHOTOGRAPHS[slide % HERO_PHOTOGRAPHS.length] : photo).desktop,
        "--hero-focal-mobile": (failed.includes(photo.src) ? HERO_PHOTOGRAPHS[slide % HERO_PHOTOGRAPHS.length] : photo).mobile,
      } as CSSProperties}>
      <Image src={source(slide)} alt={photo.alt} fill preload={slide === 0}
        loading={slide === 0 ? undefined : "eager"} unoptimized={/^https?:\/\//.test(source(slide))}
        sizes="100vw" className={styles.image}
        onLoad={() => setLoaded(previous => previous.includes(source(slide)) ? previous : [...previous, source(slide)])}
        onError={() => setFailed(previous => previous.includes(photo.src) ? previous : [...previous, photo.src])} />
    </div>)}
    {current?.href&&!failed.includes(current.src)&&loaded.includes(current.src)&&<a href={current.href} className={styles.imageLink} onClick={event=>{if(Date.now()<transitionUntil.current){event.preventDefault();return;}onOpen?.(event,{id:current.id,imageUrl:current.src,title:current.alt,href:current.href});}} aria-label={`View details for ${current.alt}`} onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}/>}
  </div>;
}
