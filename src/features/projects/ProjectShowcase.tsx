"use client";

import {useState} from 'react';
import {FileText,X,ZoomIn,ZoomOut,RotateCcw} from 'lucide-react';
import {
 PROJECT_MEDIA_LABELS,
 isProjectPlanKind,
 isProjectApprovalDocumentKind,
 isProjectPdfMedia,
 projectCarpetAreaText,
} from '@/lib/new-project-domain';
import {projectLabel,projectDate,priceRange,type ProjectPresentationData} from './ProjectPresentation';
import ProjectGallery,{ProjectImage,type PhotoOrientation} from './ProjectGallery';
import ProjectConstructionProgress from './ProjectConstructionProgress';
import styles from './Projects.module.css';

export function focusProjectEnquiry(){
 const section=document.getElementById('project-enquiry');
 section?.scrollIntoView({block:'start',behavior:'auto'});
 section?.querySelector<HTMLInputElement>('input[name="name"]')?.focus({preventScroll:true});
}

/** Buyer-facing presentation; the existing Admin preview remains unchanged. */
export default function ProjectShowcase({project}:{project:ProjectPresentationData}){
 const [orientation,setOrientation]=useState<PhotoOrientation>('unknown');
 const [planFilter,setPlanFilter]=useState('all');
 const [viewer,setViewer]=useState<{url:string;title:string;zoom:number}|null>(null);
 const media=project.media||[],photos=media.filter(m=>['cover','gallery','phase_image'].includes(m.kind));
 const orderedPhotos=[...photos.filter(m=>m.kind==='cover'),...photos.filter(m=>m.kind!=='cover')];
 const plans=media.filter(m=>m.kind==='floor_plan');
 const planUnitIds=[...new Set(plans.map(p=>p.configurationId).filter(Boolean))];
 const visiblePlans=planFilter==='all'?plans:plans.filter(p=>p.configurationId===planFilter);
 const architecturalPlans=media.filter(m=>isProjectPlanKind(m.kind));
 const brochures=media.filter(m=>m.kind==='brochure'&&m.brochureReviewed);
 const publicDocs=media.filter(m=>isProjectApprovalDocumentKind(m.kind)&&m.publicApproved===true&&m.documentReviewed===true);
 const location=[project.location.locality,project.location.city,project.location.state].filter(Boolean).join(', ');
 const units=[...new Set(project.configurations.map(c=>c.unitType).filter(Boolean))];
 const possessions=[...new Set(project.phases.map(p=>p.possessionDate).filter(Boolean))];
 const categories=project.categories.length>1;
 const openViewer=(url:string,title:string)=>setViewer({url,title,zoom:1});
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
    {project.configurations.map(c=><tr key={c.id} role="row"><th scope="row" className={styles.unitCell}><strong>{c.unitType}</strong>{(categories||project.phases.length>1)&&<span>{[categories?projectLabel(c.category):'',project.phases.length>1?project.phases.find(p=>p.id===c.phaseId)?.name:''].filter(Boolean).join(' · ')}</span>}</th><td className={styles.areaCell} data-label="Carpet area">{projectCarpetAreaText(c)}</td><td className={styles.priceCell} data-label="Price">{priceRange([c])}</td><td className={styles.availabilityCell} data-label="Availability"><span className={styles.availability} data-state={c.availability}>{projectLabel(c.availability)}</span></td></tr>)}
   </tbody></table>
  </section>}

  {plans.length>0&&<section className={styles.detailSection} aria-labelledby="project-floor-plans"><div className={styles.sectionTitle}><h2 id="project-floor-plans">Floor Plans &amp; Layouts</h2></div>
   {planUnitIds.length>1&&<div className={styles.planFilterRow} role="group" aria-label="Filter floor plans by configuration">
    <button type="button" aria-pressed={planFilter==='all'} onClick={()=>setPlanFilter('all')}>All</button>
    {planUnitIds.map(id=>{const unit=project.configurations.find(c=>c.id===id);return <button key={id} type="button" aria-pressed={planFilter===id} onClick={()=>setPlanFilter(id)}>{unit?.unitType||'Unit'}</button>;})}
   </div>}
   <div className={styles.floorPlans}>{visiblePlans.map(plan=>{
    const unit=project.configurations.find(c=>c.id===plan.configurationId);
    const pdf=isProjectPdfMedia(plan);
    const caption=plan.title||unit?.unitType||'Floor plan';
    const phaseName=project.phases.length>1&&unit?project.phases.find(p=>p.id===unit.phaseId)?.name:'';
    return <figure key={plan.url} className={styles.planFigure}>
     {pdf?<a href={plan.url} target="_blank" rel="noopener noreferrer" className={styles.pdfCard} aria-label={`Open ${caption} PDF`}><FileText size={28} strokeWidth={1.4} aria-hidden="true"/><span>Open PDF floor plan</span></a>:
     <button type="button" className={styles.planThumbBtn} aria-label={`Zoom ${caption}`} onClick={()=>openViewer(plan.url,caption)}><ProjectImage src={plan.url} alt={`${caption} floor plan`} className={styles.floorPlanImage}/></button>}
     <figcaption>
      <strong>{caption}</strong>
      {(unit?.unitType&&plan.title||phaseName)&&<span>{[plan.title?unit?.unitType:'',phaseName].filter(Boolean).join(' · ')}</span>}
      {plan.exactCarpetArea!==undefined&&<span className={styles.planArea}>{plan.exactCarpetArea.toLocaleString('en-IN',{maximumFractionDigits:2})} sq. ft.</span>}
      {plan.description&&<p className={styles.planDesc}>{plan.description}</p>}
     </figcaption>
    </figure>;
   })}</div>
  </section>}

  {architecturalPlans.length>0&&<section className={styles.detailSection} aria-labelledby="project-architecture"><div className={styles.sectionTitle}><h2 id="project-architecture">Master Plan &amp; Architecture</h2></div>
   <div className={styles.floorPlans}>{architecturalPlans.map(plan=>{
    const pdf=isProjectPdfMedia(plan);
    const kindLabel=PROJECT_MEDIA_LABELS[plan.kind];
    const title=plan.title||kindLabel;
    const phaseName=project.phases.length>1&&plan.phaseId?project.phases.find(p=>p.id===plan.phaseId)?.name:'';
    return <figure key={plan.url} className={styles.planFigure}>
     {pdf?<a href={plan.url} target="_blank" rel="noopener noreferrer" className={styles.pdfCard} aria-label={`Open ${title} PDF`}><FileText size={28} strokeWidth={1.4} aria-hidden="true"/><span>Open PDF plan</span></a>:
     <button type="button" className={styles.planThumbBtn} aria-label={`View ${title} full size`} onClick={()=>openViewer(plan.url,title)}><ProjectImage src={plan.url} alt={title} className={styles.floorPlanImage}/></button>}
     <figcaption>
      <strong>{title}</strong>
      <span>{[plan.title?kindLabel:'',phaseName].filter(Boolean).join(' · ')}</span>
      {plan.description&&<p className={styles.planDesc}>{plan.description}</p>}
     </figcaption>
    </figure>;
   })}</div>
  </section>}

  {project.amenities.some(a=>a.trim())&&<section className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Amenities</h2></div><ul className={styles.amenityChips}>{project.amenities.filter(a=>a.trim()).map((a,i)=><li key={`${a}-${i}`}>{a}</li>)}</ul></section>}

  {project.constructionProgress&&project.constructionProgress.some(t=>t.status==='published')&&<ProjectConstructionProgress towers={project.constructionProgress} onOpenImage={openViewer}/>}

  {location&&<section className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Location</h2></div><p className={styles.locationCopy}>{location}</p></section>}

  {project.phases.length>0&&<section id="project-registration" className={`${styles.detailSection} ${styles.compactSection}`}><div className={styles.sectionTitle}><h2>Possession & registration</h2></div><div className={styles.registrationRows}>{project.phases.map(phase=><article key={phase.id}><div><h3>{phase.name}</h3>{phase.possessionDate&&<p>Possession: {projectDate(phase.possessionDate)}</p>}</div><div>{phase.registrationType==='registered'?<><span className={styles.factLabel}>RERA registration</span><p>{phase.registrationNumber}</p></>:phase.registrationType==='exempt'?<><span className={styles.factLabel}>Claimed exemption</span><p>{phase.exemptionReason}</p></>:<p>Registration not recorded</p>}</div></article>)}</div><p className={styles.legalNote}>Registration or exemption is not independently verified by PropBank.</p></section>}

  {brochures.length>0&&<section className={styles.detailSection}><div className={styles.sectionTitle}><h2>Project brochure</h2></div><div className={styles.brochureLinks}>{brochures.map((brochure,index)=><a className={styles.secondary} href={brochure.url} key={brochure.url}>{brochure.title||`Download brochure${brochures.length>1?` ${index+1}`:''}`}</a>)}</div></section>}

  {publicDocs.length>0&&<section className={styles.detailSection} aria-labelledby="project-approvals"><div className={styles.sectionTitle}><h2 id="project-approvals">Approvals &amp; Documents</h2></div>
   <div className={styles.docGrid}>{publicDocs.map(doc=>{
    const phaseName=project.phases.length>1&&doc.phaseId?project.phases.find(p=>p.id===doc.phaseId)?.name:'';
    const meta=[doc.issuingAuthority,doc.referenceNumber?`Ref: ${doc.referenceNumber}`:'',doc.issueDate?projectDate(doc.issueDate):'',phaseName].filter(Boolean).join(' · ');
    return <article key={doc.url} className={styles.docCard}>
     <div>
      <span className={styles.factLabel}>{PROJECT_MEDIA_LABELS[doc.kind]}</span>
      <h3>{doc.title||PROJECT_MEDIA_LABELS[doc.kind]}</h3>
      {meta&&<p>{meta}</p>}
      {doc.approvalScope&&<p>{doc.approvalScope}</p>}
     </div>
     <a className={styles.secondary} href={doc.url} target="_blank" rel="noopener noreferrer">View document</a>
    </article>;
   })}</div>
   <p className={styles.legalNote}>Builder-provided documents are not independently verified by PropBank.</p>
  </section>}

  {viewer&&<div className={styles.lightbox} role="dialog" aria-modal="true" aria-label={viewer.title} onKeyDown={event=>{if(event.key==='Escape')setViewer(null);}}>
   <div className={styles.lightboxHeader}>
    <strong>{viewer.title}</strong>
    <div className={styles.lightboxControls}>
     <button type="button" aria-label="Zoom out" onClick={()=>setViewer(v=>v?{...v,zoom:Math.max(1,Number((v.zoom-0.5).toFixed(1)))}:null)}><ZoomOut size={18}/></button>
     <span>{Math.round(viewer.zoom*100)}%</span>
     <button type="button" aria-label="Zoom in" onClick={()=>setViewer(v=>v?{...v,zoom:Math.min(3,Number((v.zoom+0.5).toFixed(1)))}:null)}><ZoomIn size={18}/></button>
     <button type="button" aria-label="Reset zoom" onClick={()=>setViewer(v=>v?{...v,zoom:1}:null)}><RotateCcw size={18}/></button>
     <button type="button" aria-label="Close viewer" onClick={()=>setViewer(null)}><X size={18}/></button>
    </div>
   </div>
   <div className={styles.lightboxBody} onClick={event=>{if(event.target===event.currentTarget)setViewer(null);}}>
    <img src={viewer.url} alt={viewer.title} style={{transform:`scale(${viewer.zoom})`}}/>
   </div>
  </div>}
 </div>;
}
