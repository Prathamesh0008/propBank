"use client";
import {useEffect,useState} from 'react';
import {useParams} from 'next/navigation';
import Link from 'next/link';
import styles from './Projects.module.css';
import ProjectEnquiry from './ProjectEnquiry';
import type {ProjectPresentationData} from './ProjectPresentation';
import ProjectShowcase,{focusProjectEnquiry} from './ProjectShowcase';
export default function ProjectDetails(){
 const {projectId}=useParams<{projectId:string}>(),[project,setProject]=useState<ProjectPresentationData|null>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController();setProject(null);setError('');fetch('/api/projects/'+encodeURIComponent(projectId),{cache:'no-store',signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.message||'Project unavailable');if(!controller.signal.aborted)setProject(data.project);}).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Project unavailable');});return()=>controller.abort();},[projectId]);
 useEffect(()=>{if(!project)return;let frame=0;const focus=()=>{if(window.location.hash!=='#project-enquiry')return;cancelAnimationFrame(frame);frame=requestAnimationFrame(focusProjectEnquiry);};focus();window.addEventListener('hashchange',focus);return()=>{window.removeEventListener('hashchange',focus);cancelAnimationFrame(frame);};},[project,projectId]);
 return <main className={`${styles.main} ${styles.detailsPage}`}><nav className={styles.breadcrumbs} aria-label="Breadcrumb"><Link href="/projects">All Projects</Link><span aria-hidden="true">/</span><span aria-current="page">{project?.name||'Project details'}</span></nav>{error?<div className={styles.resultState} role="alert"><h1>Project unavailable</h1><p>{error}</p></div>:!project?<div className={styles.loadingState} role="status"><span className={styles.loadingIndicator} aria-hidden="true"/>Loading project...</div>:<><ProjectShowcase key={`showcase-${projectId}`} project={project}/><ProjectEnquiry key={`enquiry-${projectId}`} id={projectId} configurations={project.configurations} phases={project.phases}/></>}</main>;
}
