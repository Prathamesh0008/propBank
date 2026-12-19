"use client";
import {useEffect,useState} from 'react';
import {useParams} from 'next/navigation';
import Link from 'next/link';
import styles from './Projects.module.css';
import ProjectEnquiry from './ProjectEnquiry';
import ProjectPresentation,{type ProjectPresentationData} from './ProjectPresentation';
export default function ProjectDetails(){
 const {projectId}=useParams<{projectId:string}>(),[project,setProject]=useState<ProjectPresentationData|null>(null),[error,setError]=useState('');
 useEffect(()=>{const controller=new AbortController();setProject(null);setError('');fetch('/api/projects/'+encodeURIComponent(projectId),{cache:'no-store',signal:controller.signal}).then(async response=>{const data=await response.json();if(!response.ok)throw Error(data.message||'Project unavailable');if(!controller.signal.aborted)setProject(data.project);}).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Project unavailable');});return()=>controller.abort();},[projectId]);
 return <main className={styles.main}><Link className={styles.backLink} href="/projects">All Projects</Link>{error?<p role="alert">{error}</p>:!project?<p role="status">Loading project...</p>:<><ProjectPresentation project={project}/><ProjectEnquiry key={projectId} id={projectId} configurations={project.configurations} phases={project.phases}/></>}</main>;
}
