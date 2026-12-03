"use client";
import {useState} from 'react';
import {Building2,MapPin,Search,Wallet} from 'lucide-react';
import {purchasePricePresets,rentalPricePresets,pricePresetLabel} from '@/lib/property-search-price';
import styles from './HeroPropertySearch.module.css';
export interface HeroPropertySearchSelection {type:'buy'|'rent';location:string;category:string;condition:string;minPrice:number;}
export function HeroPropertySearch({onSearch,embedded=false}:{onSearch:(selection:HeroPropertySearchSelection)=>void;embedded?:boolean}){
 const [mode,setMode]=useState<'buy'|'rent'|'projects'>('buy'),[location,setLocation]=useState(''),[category,setCategory]=useState(''),[startingPrice,setStartingPrice]=useState(0);
 const budgets=mode==='rent'?rentalPricePresets:purchasePricePresets;
 return <section className={`${styles.section} ${embedded?styles.embedded:''}`} aria-label="Find a property"><div className={styles.shell}>
  <div className={styles.tabs} role="group" aria-label="Search listing type">{(['buy','rent','projects'] as const).map(tab=><button key={tab} type="button" aria-pressed={mode===tab} className={mode===tab?styles.activeTab:styles.tab} onClick={()=>{setMode(tab);if((mode==='rent')!==(tab==='rent'))setStartingPrice(0);}}>{tab==='buy'?'Buy':tab==='rent'?'Rent':'Projects'}</button>)}</div>
  <form data-demo-autofill="off" className={styles.panel} onSubmit={event=>{event.preventDefault();onSearch({type:mode==='rent'?'rent':'buy',location:location.trim(),category,condition:mode==='projects'?'New Project':'',minPrice:startingPrice});}}>
   <div className={styles.field}><MapPin size={21} strokeWidth={1.5} aria-hidden="true"/><div><label htmlFor="hero-search-location">Location</label><input id="hero-search-location" type="search" placeholder="City or locality" value={location} onChange={event=>setLocation(event.target.value)}/></div></div>
   <div className={styles.field}><Building2 size={21} strokeWidth={1.5} aria-hidden="true"/><div><label htmlFor="hero-search-category">Property Type</label><select id="hero-search-category" value={category} onChange={event=>setCategory(event.target.value)}><option value="">All property types</option><option value="residential">Residential</option><option value="commercial">Commercial</option><option value="industrial">Industrial</option></select></div></div>
   <div className={styles.field}><Wallet size={21} strokeWidth={1.5} aria-hidden="true"/><div><label htmlFor="hero-search-starting-price">{mode==='rent'?'Starting Monthly Rent':'Starting Price'}</label>
    <select id="hero-search-starting-price" value={startingPrice} onChange={event=>setStartingPrice(Number(event.target.value))}><option value={0}>{mode==='rent'?'Any Rent':'Any Price'}</option>{budgets.map(value=><option key={value} value={value}>{pricePresetLabel(value)}</option>)}</select>
   </div></div>
   <button type="submit" className={styles.submit}><Search size={19} strokeWidth={1.7} aria-hidden="true"/>Search Properties</button>
  </form></div></section>;
}
