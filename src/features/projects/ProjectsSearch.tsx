"use client";
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Search, SlidersHorizontal, X} from 'lucide-react';
import {PROJECT_UNIT_TYPES,projectCarpetAreaText} from '@/lib/new-project-domain';
import {emptyProjectSearch,readProjectSearch,projectSearchParams,projectCursorHistory,previousProjectPage,type ProjectSearchFields} from '@/lib/project-search-state';
import {projectLabel,projectDate,priceRange,type ProjectPresentationData} from './ProjectPresentation';
import {purchasePricePresets,pricePresetLabel} from '@/lib/property-search-price';
import {ProjectImage} from './ProjectGallery';
import styles from './Projects.module.css';
type Item=ProjectPresentationData & {id:string;matchingConfigurationIds?:string[]};
export default function ProjectsSearch(){
 const [fields,setFields]=useState({...emptyProjectSearch}),[items,setItems]=useState<Item[]>([]),[page,setPage]=useState(1),[more,setMore]=useState(false),[error,setError]=useState(''),[loading,setLoading]=useState(true),[nextCursor,setNextCursor]=useState(''),[cursorMode,setCursorMode]=useState(false),[customBudget,setCustomBudget]=useState(false),[customMin,setCustomMin]=useState(false),[formError,setFormError]=useState('');
 const request=useRef<AbortController|null>(null),applied=useRef({...emptyProjectSearch}),cursors=useRef<string[]>(['']);
 async function load(params:URLSearchParams){request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);setError('');const values=readProjectSearch(params);setFields(values);setCustomBudget(false);setCustomMin(false);setFormError('');applied.current=values;try{const response=await fetch('/api/projects?'+params,{cache:'no-store',signal:controller.signal}),data=await response.json();if(!response.ok)throw Error(data.message||'Unable to load projects');if(controller.signal.aborted)return;setItems(data.projects);setMore(data.hasMore);setNextCursor(data.nextCursor||'');setCursorMode(data.cursorMode===true);setPage(Number(params.get('page')||1));}catch(e){if(!controller.signal.aborted){setItems([]);setMore(false);setError(e instanceof Error?e.message:'Unable to load projects');}}finally{if(!controller.signal.aborted)setLoading(false);}}
 useEffect(()=>{const restore=()=>{const params=new URLSearchParams(window.location.search);cursors.current=projectCursorHistory(readProjectSearch(params),params,window.history.state?.projectSearch);void load(params);};restore();window.addEventListener('popstate',restore);return()=>{window.removeEventListener('popstate',restore);request.current?.abort();};},[]);
 function navigate(values:ProjectSearchFields,next=1,cursor=''){const params=projectSearchParams(values,next,cursor);window.history.pushState({projectSearch:{key:projectSearchParams(values).toString(),cursors:[...cursors.current]}},'','/projects?'+params);void load(params);}
 const input=(label:string,key:keyof ProjectSearchFields,type='text')=><label>{label}<input type={type} min={type==='number'?'0':undefined} step={type==='number'?'any':undefined} value={fields[key]} onChange={e=>setFields(v=>({...v,[key]:e.target.value,...(key==='unit'?{bhk:''}:{})}))}/></label>;
 const priceChoice=(key:'min'|'max',custom:boolean)=>custom||fields[key]&&!purchasePricePresets.some(value=>String(value)===fields[key])?'custom':fields[key];
 const priceControl=(key:'min'|'max',custom:boolean,setCustom:(value:boolean)=>void)=><div className={styles.budgetControl}><label>{key==='min'?'Starting Price':'Ending Price'}<select value={priceChoice(key,custom)} onChange={e=>{const value=e.target.value;setCustom(value==='custom');if(value!=='custom')setFields(v=>({...v,[key]:value}));}}><option value="">{key==='min'?'Any Price':'No Limit'}</option>{purchasePricePresets.map(value=><option key={value} value={value}>{pricePresetLabel(value)}</option>)}<option value="custom">Custom Amount</option></select></label>{priceChoice(key,custom)==='custom'&&input(key==='min'?'Minimum amount (INR)':'Maximum amount (INR)',key,'number')}</div>;
 const unitOptions=fields.category==='residential'?PROJECT_UNIT_TYPES.residential.filter(v=>!/BHK/i.test(v)):fields.category==='commercial'?PROJECT_UNIT_TYPES.commercial:fields.category==='industrial'?PROJECT_UNIT_TYPES.industrial:[];
 const detailValue=fields.bhk?'bhk:'+fields.bhk:fields.unit?'unit:'+fields.unit:'';
 const activeCount=Object.entries(fields).filter(([key,value])=>key!=='sort'&&!!value).length;
 function submitSearch(){const min=Number(fields.min||0),max=fields.max?Number(fields.max):Infinity,minArea=Number(fields.minArea||0),maxArea=fields.maxArea?Number(fields.maxArea):Infinity;if(!Number.isFinite(min)||min<0||Number.isNaN(max)||max<min||!Number.isFinite(minArea)||minArea<0||Number.isNaN(maxArea)||maxArea<minArea){setFormError('Enter a valid price and carpet area range.');return;}setFormError('');cursors.current=[''];navigate(fields);}
 const filtered=Object.entries(applied.current).some(([key,value])=>key!=='sort'&&!!value);
 const sortOptions=[['reference','Default order'],['name','Name A-Z'],['name_desc','Name Z-A'],['price','Price low to high'],['price_desc','Price high to low']];
 return <main className={`${styles.main} ${styles.listingPage}`}>
  <header className={styles.pageHeading}><h1>New Projects</h1><p>Explore residential, commercial and industrial projects.</p></header>
  <form id="projects-search" data-demo-autofill="off" className={styles.searchPanel} onSubmit={e=>{e.preventDefault();submitSearch();}}>
   <div className={styles.quickFilters} data-detail={!!fields.category}>
    <label>Project or location<input type="search" value={fields.q||fields.location||fields.name} placeholder="Project name, city or locality" onChange={e=>setFields(v=>({...v,q:e.target.value,location:'',name:''}))}/></label>
    <label>Property Type<select value={fields.category} onChange={e=>setFields(v=>({...v,category:e.target.value,unit:'',bhk:''}))}><option value="">All categories</option>{['residential','commercial','industrial'].map(v=><option key={v} value={v}>{projectLabel(v)}</option>)}</select></label>
    {fields.category&&<label>{fields.category==='residential'?'BHK / Unit Type':'Structure'}<select value={detailValue} onChange={e=>{const value=e.target.value;setFields(v=>({...v,bhk:value.startsWith('bhk:')?value.slice(4):'',unit:value.startsWith('unit:')?value.slice(5):''}));}}><option value="">{fields.category==='residential'?'Any BHK / Unit':'Any Type'}</option>{fields.category==='residential'&&['1','2','3','4','5+'].map(v=><option key={v} value={'bhk:'+v}>{v} BHK</option>)}{unitOptions.map(v=><option key={v} value={'unit:'+v}>{v}</option>)}{fields.unit&&!unitOptions.some(v=>v===fields.unit)&&<option value={'unit:'+fields.unit}>{fields.unit}</option>}</select></label>}
    {priceControl('min',customMin,setCustomMin)}{priceControl('max',customBudget,setCustomBudget)}
    <button className={styles.primary} disabled={loading}><Search size={18} aria-hidden="true"/> Search Projects</button>
   </div>
   {formError&&<p role="alert" className={styles.fieldError}>{formError}</p>}
   <div className={styles.filterToolbar}>
    <details className={styles.moreFilters}><summary><SlidersHorizontal size={17} aria-hidden="true"/> More filters</summary><div className={styles.filters}>
     {input('Developer','developer')}{!fields.category&&<label>BHK or unit type<input value={fields.unit||(fields.bhk?fields.bhk+' BHK':'')} placeholder="e.g. 2 BHK or Shop" onChange={e=>setFields(v=>({...v,unit:e.target.value,bhk:''}))}/></label>}
     {input('Minimum carpet area (sq ft)','minArea','number')}{input('Maximum carpet area (sq ft)','maxArea','number')}{input('Possession by','possessionBefore','date')}
     <label>Construction status<select value={fields.status} onChange={e=>setFields(v=>({...v,status:e.target.value}))}><option value="">All statuses</option>{['planned','under_construction','ready'].map(v=><option key={v} value={v}>{projectLabel(v)}</option>)}</select></label>
    </div></details>
    {activeCount>0&&<button type="button" className={styles.clearSearch} onClick={()=>{cursors.current=[''];navigate({...emptyProjectSearch});}}><X size={15} aria-hidden="true"/> Clear filters</button>}
   </div>
  </form>
  <section aria-labelledby="project-results-heading" className={styles.resultsSection}>
   <div className={styles.resultsHeading}><div><h2 id="project-results-heading">Explore projects</h2>{!loading&&!error&&items.length>0&&<p>Showing {items.length} {items.length===1?'project':'projects'}{filtered?' matching your search':''}</p>}</div><label className={styles.sortControl}>Sort by<select value={fields.sort} disabled={loading} onChange={e=>{cursors.current=[''];navigate({...fields,sort:e.target.value});}}>{sortOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></div>
   {error&&<div className={styles.resultState} role="alert"><h3>Projects could not be loaded</h3><p>{error}</p><div className={styles.stateActions}><button type="button" className={styles.secondary} onClick={()=>void load(new URLSearchParams(window.location.search))}>Try again</button>{fields.sort!=='reference'&&<button type="button" className={styles.secondary} onClick={()=>{cursors.current=[''];navigate({...fields,sort:'reference'});}}>Use default order</button>}</div></div>}
   {loading&&<div className={styles.loadingState} role="status"><span className={styles.loadingIndicator} aria-hidden="true"/>Loading projects...</div>}
   {!loading&&!error&&!items.length&&<div className={styles.resultState}><h3>{more?'Continue exploring':filtered?'No matching projects':'No projects available right now'}</h3><p>{more?'No matches here yet. Continue to check more projects.':filtered?'Try another location or adjust your filters.':'Please check back for new listings.'}</p></div>}
   <div className={styles.list} aria-busy={loading}>{!loading&&items.map(item=>{
    const units=item.matchingConfigurationIds?item.configurations.filter(c=>item.matchingConfigurationIds!.includes(c.id)):item.configurations;
    const cover=item.media?.find(m=>m.kind==='cover'),phaseIds=new Set(units.map(c=>c.phaseId)),phases=item.phases.filter(p=>phaseIds.has(p.id)),possessions=phases.filter(p=>p.possessionDate),registrations=phases.filter(p=>p.registrationType==='registered'&&p.registrationNumber),href='/projects/'+encodeURIComponent(item.id);
    return <article key={item.id} className={styles.projectCard}>
     <Link href={href} className={styles.cardImageLink} tabIndex={-1} aria-hidden="true"><ProjectImage key={cover?.url||'empty'} src={cover?.url} alt="" className={styles.cardPhoto}/></Link>
     <div className={styles.cardBody}><div className={styles.cardIdentity}><p className={styles.cardDeveloper}>By {item.developerName}</p><h3>{item.name}</h3><p className={styles.projectLocation}>{[item.location.locality,item.location.city].filter(Boolean).join(', ')}</p></div>
      <div className={styles.cardPrice}><strong>{priceRange(units)}</strong><p>{units.map(c=>`${c.unitType}: ${projectCarpetAreaText(c)}`).join(' / ')}</p></div>
      <div className={styles.cardFacts}><span className={styles.constructionStatus}>{projectLabel(item.constructionStatus)}</span>{possessions.slice(0,2).map(p=><span key={p.id}>{phases.length>1?p.name+' / ':''}Possession {projectDate(p.possessionDate)}</span>)}{possessions.length>2&&<span>More phase-wise dates in details</span>}</div>
      {registrations.length>0&&<p className={styles.registrationReference}>RERA: {registrations.slice(0,2).map(p=>(phases.length>1?p.name+': ':'')+p.registrationNumber).join(' / ')}{registrations.length>2?' / More registrations in details':''}</p>}
      <div className={styles.cardActions}><Link className={styles.primary} href={href} aria-label={`View details for ${item.name}`}>View Details</Link><Link className={styles.secondary} href={href+'#project-enquiry'}>Contact PropBank</Link></div>
     </div>
    </article>;
   })}</div>
   {!error&&(page>1||more)&&<nav className={styles.actions} aria-label="Project results pages"><button type="button" disabled={page<=1||loading} onClick={()=>{const previous=previousProjectPage(page,cursorMode,cursors.current);navigate(applied.current,previous.page,previous.cursor);}}>{cursorMode&&page>1&&cursors.current[page-2]===undefined?'First page':'Previous'}</button><span>Page {page}</span><button type="button" disabled={!more||loading} onClick={()=>{const cursor=cursorMode?nextCursor:'';cursors.current[page]=cursor;navigate(applied.current,page+1,cursor);}}>Next</button></nav>}
  </section>
 </main>;
}
