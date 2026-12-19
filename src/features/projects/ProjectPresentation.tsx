"use client";
import type {ProjectDraft} from '@/lib/new-project-domain';
import SessionMediaImage from '@/components/SessionMediaImage';
import styles from './Projects.module.css';
export type ProjectPresentationData=ProjectDraft;
export const projectLabel=(value:string)=>value.replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
export const projectMoney=(value:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(value);
export const projectDate=(value:string)=>new Date(value+'T00:00:00+05:30').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'});
export function priceRange(units:ProjectDraft['configurations']){const prices=units.filter(c=>c.minimumPrice>0);if(!prices.length)return 'Price on request';const min=Math.min(...prices.map(c=>c.minimumPrice)),max=Math.max(...prices.map(c=>c.maximumPrice||c.minimumPrice));return projectMoney(min)+(max>min?' – '+projectMoney(max):'');}
export default function ProjectPresentation({project,preview=false}:{project:ProjectPresentationData;preview?:boolean}){
 const photos=(project.media||[]).filter(m=>['cover','gallery','phase_image'].includes(m.kind)),plans=(project.media||[]).filter(m=>m.kind==='floor_plan'),brochures=(project.media||[]).filter(m=>m.kind==='brochure'&&m.brochureReviewed);
 const image=(url:string,alt:string,cover=false)=>preview?<SessionMediaImage src={url} alt={alt} className={cover?styles.cover:styles.thumbnail} width={cover?960:240} height={cover?380:160}/>:<img src={url} alt={alt} loading={cover?'eager':'lazy'} className={cover?styles.cover:styles.thumbnail}/>;
 const cover=photos.find(m=>m.kind==='cover')||photos[0];
 return <div className={styles.presentation}><header className={styles.identity}>{preview?<h3>{project.name||'Project name'}</h3>:<h1>{project.name}</h1>}<p>{project.developerName}</p><p className={styles.muted}>{[project.location.locality,project.location.city,project.location.state].filter(Boolean).join(', ')}</p><div className={styles.headingActions}><strong>{priceRange(project.configurations)}</strong><span className={styles.badge}>{projectLabel(project.constructionStatus)}</span>{!preview&&<a className={styles.primary} href="#project-enquiry">Contact PropBank</a>}</div></header>
 {cover&&<div className={styles.gallery}>{image(cover.url,project.name,true)}{photos.length>1&&<div className={styles.thumbnails}>{photos.filter(m=>m!==cover).map(m=><div key={m.url}>{image(m.url,project.name+' photo')}</div>)}</div>}</div>}
 {project.description&&<section><h2>Overview</h2><p className={styles.description}>{project.description}</p></section>}
 {project.configurations.length>0&&<section><h2>Configurations & pricing</h2><div className={styles.configurationList}>{project.configurations.map(c=><article key={c.id} className={styles.configuration}><div><h3>{c.unitType||'Unit type'}</h3><p className={styles.muted}>{projectLabel(c.category)}{project.phases.length>1?' · '+(project.phases.find(p=>p.id===c.phaseId)?.name||''):''}</p></div><div><span className={styles.caption}>Carpet area</span><strong>{c.carpetArea} {c.areaUnit==='sq_ft'?'sq ft':'sq m'}</strong></div><div><span className={styles.caption}>Price</span><strong>{priceRange([c])}</strong></div><span className={styles.badge}>{projectLabel(c.availability)}</span></article>)}</div></section>}
 {plans.length>0&&<section><h2>Floor plans</h2><div className={styles.planGrid}>{plans.map(m=><figure key={m.url}>{image(m.url,project.configurations.find(c=>c.id===m.configurationId)?.unitType||'Floor plan',true)}<figcaption>{project.configurations.find(c=>c.id===m.configurationId)?.unitType}</figcaption></figure>)}</div></section>}
 {project.amenities.filter(Boolean).length>0&&<section><h2>Amenities</h2><ul className={styles.amenities}>{project.amenities.filter(Boolean).map((a,i)=><li key={i}>{a}</li>)}</ul></section>}
 <section><h2>Location</h2><p>{[project.location.locality,project.location.city,project.location.state].filter(Boolean).join(', ')}</p></section>
 {project.phases.length>0&&<section><h2>Possession & registration</h2>{project.phases.map(p=><div className={styles.phase} key={p.id}><h3>{p.name}</h3>{p.possessionDate&&<p>Possession: {projectDate(p.possessionDate)}</p>}<p>{p.registrationType==='registered'?'RERA: '+p.registrationNumber:p.registrationType==='exempt'?'Exemption: '+p.exemptionReason:'Registration pending'}</p><small className={styles.muted}>Registration or exemption is not independently verified by PropBank.</small></div>)}</section>}
 {brochures.length>0&&<section><h2>Brochure</h2>{brochures.map(m=>preview?<p key={m.url}>Reviewed for public release</p>:<a className={styles.secondary} key={m.url} href={m.url}>Download brochure</a>)}</section>}
 </div>;
}
