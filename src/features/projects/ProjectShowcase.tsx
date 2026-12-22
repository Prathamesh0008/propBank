"use client";

import {useState} from 'react';
import {projectLabel,projectDate,priceRange,type ProjectPresentationData} from './ProjectPresentation';
import ProjectGallery,{ProjectImage,type PhotoOrientation} from './ProjectGallery';
import styles from './Projects.module.css';

export function focusProjectEnquiry(){
 const section=document.getElementById('project-enquiry');
 section?.scrollIntoView({block:'start',behavior:'auto'});
 section?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({preventScroll:true});
}

/** Buyer-facing presentation; the existing Admin preview remains unchanged. */
export default function ProjectShowcase({project}:{project:ProjectPresentationData}){
 const [orientation,setOrientation]=useState<PhotoOrientation>('unknown');
 const media=project.media||[],photos=media.filter(m=>['cover','gallery','phase_image'].includes(m.kind));
 const orderedPhotos=[...photos.filter(m=>m.kind==='cover'),...photos.filter(m=>m.kind!=='cover')];
 const plans=media.filter(m=>m.kind==='floor_plan'),brochures=media.filter(m=>m.kind==='brochure'&&m.brochureReviewed);
 const location=[project.location.locality,project.location.city,project.location.state].filter(Boolean).join(', ');
 const units=[...new Set(project.configurations.map(c=>c.unitType).filter(Boolean))];
 const possessions=[...new Set(project.phases.map(p=>p.possessionDate).filter(Boolean))];
 const categories=project.categories.length>1;
 return <div className={styles.publicDetails}>
  <div className={styles.showcase} data-orientation={orientation}>
   <header className={styles.showcaseIdentity}><p className={styles.eyebrow}>{projectLabel(project.category)} project</p><h1>{project.name}</h1><p className={styles.developer}>By {project.developerName}</p><p className={styles.projectLocation}>{location}</p></header>
   <div className={styles.showcaseVisual}><ProjectGallery photos={orderedPhotos} name={project.name} onOrientation={setOrientation}/></div>
   <div className={styles.showcaseSummary}>
    <div className={styles.showcasePrice}><span>Price range</span><strong>{priceRange(project.configurations)}</strong></div>
    <span className={styles.constructionStatus}>{projectLabel(project.constructionStatus)}</span>
    {units.length>0&&<dl className={styles.summaryFacts}><div><dt>Configurations</dt><dd>{units.join(' · ')}</dd></div>
     {possessions.length>0&&<div><dt>Possession</dt><dd>{possessions.length===1?projectDate(possessions[0]):<a href="#project-registration">View phase-wise dates</a>}</dd></div>}
    </dl>}
    <a className={styles.primary} href="#project-enquiry" onClick={()=>requestAnimationFrame(focusProjectEnquiry)}>Contact PropBank</a>
   </div>
  </div>

  {project.description.trim()&&<section className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Overview</h2></div><p className={styles.overviewCopy}>{project.description}</p></section>}

  {project.configurations.length>0&&<section className={styles.detailSection} aria-labelledby="project-configurations"><div className={styles.sectionTitle}><h2 id="project-configurations">Configurations & pricing</h2></div>
   <table className={styles.comparisonTable} role="table"><caption className={styles.srOnly}>{project.name} unit configurations</caption><thead><tr><th scope="col">Configuration</th><th scope="col">Carpet area</th><th scope="col">Price</th><th scope="col">Availability</th></tr></thead><tbody>
    {project.configurations.map(c=><tr key={c.id} role="row"><th scope="row" className={styles.unitCell}><strong>{c.unitType}</strong>{(categories||project.phases.length>1)&&<span>{[categories?projectLabel(c.category):'',project.phases.length>1?project.phases.find(p=>p.id===c.phaseId)?.name:''].filter(Boolean).join(' · ')}</span>}</th><td className={styles.areaCell} data-label="Carpet area">{c.carpetArea} {c.areaUnit==='sq_ft'?'sq ft':'sq m'}</td><td className={styles.priceCell} data-label="Price">{priceRange([c])}</td><td className={styles.availabilityCell} data-label="Availability"><span className={styles.availability} data-state={c.availability}>{projectLabel(c.availability)}</span></td></tr>)}
   </tbody></table>
  </section>}

  {plans.length>0&&<section className={styles.detailSection}><div className={styles.sectionTitle}><h2>Floor plans</h2></div><div className={styles.floorPlans}>{plans.map(plan=>{const unit=project.configurations.find(c=>c.id===plan.configurationId);return <figure key={plan.url}><a href={plan.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${unit?.unitType||'project'} floor plan`}><ProjectImage src={plan.url} alt={`${unit?.unitType||'Project'} floor plan`} className={styles.floorPlanImage}/></a><figcaption>{unit?.unitType}{project.phases.length>1&&unit?' · '+(project.phases.find(p=>p.id===unit.phaseId)?.name||''):''}</figcaption></figure>;})}</div></section>}

  {project.amenities.some(a=>a.trim())&&<section className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Amenities</h2></div><ul className={styles.amenityChips}>{project.amenities.filter(a=>a.trim()).map((a,i)=><li key={`${a}-${i}`}>{a}</li>)}</ul></section>}

  {location&&<section className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Location</h2></div><p className={styles.locationCopy}>{location}</p></section>}

  {project.phases.length>0&&<section id="project-registration" className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Possession & registration</h2></div><div className={styles.registrationRows}>{project.phases.map(phase=><article key={phase.id}><div><h3>{phase.name}</h3>{phase.possessionDate&&<p>Possession: {projectDate(phase.possessionDate)}</p>}</div><div>{phase.registrationType==='registered'?<><span className={styles.factLabel}>RERA registration</span><p>{phase.registrationNumber}</p></>:phase.registrationType==='exempt'?<><span className={styles.factLabel}>Claimed exemption</span><p>{phase.exemptionReason}</p></>:<p>Registration not recorded</p>}</div></article>)}</div><p className={styles.legalNote}>Registration or exemption is not independently verified by PropBank.</p></section>}

  {brochures.length>0&&<section className={styles.detailSection}><div className={styles.sectionTitle}><h2>Project brochure</h2></div><div className={styles.brochureLinks}>{brochures.map((brochure,index)=><a className={styles.secondary} href={brochure.url} key={brochure.url}>Download brochure{brochures.length>1?` ${index+1}`:''}</a>)}</div></section>}
 </div>;
}
