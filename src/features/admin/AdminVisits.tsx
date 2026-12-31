"use client";
import {useEmailTarget} from '@/hooks/useEmailTarget';
import {formatDisplayDateTime} from '@/lib/date-format';

import {DateRangePicker} from "@/ui/date-picker";
import {useAuth} from '@/contexts/AuthContext';
import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {workflowRequest} from '@/lib/client-workflows';
import {Button} from '@/ui/button';
import {Input} from '@/ui/input';
import {Card,CardHeader,CardTitle,CardContent} from '@/ui/card';
import {Link} from '@/lib/navigation';
import styles from './AdminVisits.module.css';
import type {AdminNotification} from './AdminTypes';
import type {ManagedEnquiry} from '@/lib/enquiry';

interface VisitRow {
 id:string;title:string;description:string;userId:string;propertyId?:string;visitDate:string;status:string;managementVersion:number;
 requester:{uid:string;name:string;email:string;phone:string};property:{id:string;title:string;address:string}|null;
 project?:{id:string;title:string;configuration:string};enquiryId?:string;
 visitAdminHistory:Array<{actorUID:string;at:string;previousStatus:string;status:string;version:number}>;
}
function VisitCard({visit,onSave}:{visit:VisitRow;onSave:(status:string)=>Promise<void>}) {
 const [status,setStatus]=useState(visit.status),[busy,setBusy]=useState(false);
 return <Card id={`visit-${visit.id}`} className={styles.visit}><CardHeader><CardTitle className="text-lg">{visit.title}</CardTitle></CardHeader><CardContent className="space-y-3">
  <p className="text-sm break-words">Requester: {visit.requester.name||visit.userId} / {visit.requester.email||'Email unavailable'} / {visit.requester.phone||'Phone unavailable'}</p>
  <p className="text-sm">Scheduled: {formatDisplayDateTime(visit.visitDate, {timeZone:'Asia/Kolkata'})} (IST)</p>
  {visit.project?<p className="text-sm">Project: {visit.project.title} · {visit.project.id}{visit.project.configuration?` · ${visit.project.configuration}`:''}</p>:visit.property?<Link className="underline" to={`/manage-property/${visit.property.id}`}>{visit.property.title||visit.property.id}</Link>:<p className="text-sm">{visit.propertyId?'Linked property unavailable':'No linked property'}</p>}
  <p className="text-sm whitespace-pre-wrap break-words">{visit.description}</p><p className="text-sm">Status: {visit.status}</p>
  <div className="flex flex-wrap gap-2"><label>Visit status<select className="border rounded h-10 w-full" aria-label="Visit status" value={status} onChange={e=>setStatus(e.target.value)} disabled={busy}>{['scheduled','completed','cancelled'].map(value=><option key={value} value={value}>{value}</option>)}</select></label><Button disabled={busy||status===visit.status} onClick={async()=>{setBusy(true);try{await onSave(status);}finally{setBusy(false);}}}>Save visit status</Button></div>
  <details><summary>Administrative visit history</summary>{visit.visitAdminHistory.length?<ul>{visit.visitAdminHistory.map((event,index)=><li key={index} className="text-sm">{event.actorUID} / {formatDisplayDateTime(event.at)} / {event.previousStatus} to {event.status}</li>)}</ul>:<p className="text-sm">No administrative changes recorded.</p>}</details>
 </CardContent></Card>;
}
function ProjectVisitRequest({enquiry,onScheduled}:{enquiry:ManagedEnquiry;onScheduled:()=>Promise<unknown>}){
 const [date,setDate]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 async function schedule(){if(!date)return;const parsed=new Date(date+':00+05:30');if(!Number.isFinite(parsed.getTime())||parsed.getTime()<=Date.now()){setMessage('Choose a future date and time.');return;}setBusy(true);setMessage('');try{await workflowRequest('admin/project-visits',{enquiryId:enquiry.id,visitDate:parsed.toISOString()});setMessage('Visit scheduled.');await onScheduled();}catch(e){setMessage(e instanceof Error?e.message:'Could not schedule visit');}finally{setBusy(false);}}
 return <li><strong>{enquiry.propertyTitle}</strong> · Project {enquiry.propertyId}<p className="whitespace-pre-wrap break-words">{enquiry.message}</p><a href={'/admin?tab=enquiries&enquiry='+encodeURIComponent(enquiry.id)}>Open enquiry</a>{enquiry.scheduledVisit?<p role="status">Visit {enquiry.scheduledVisit.status}: {formatDisplayDateTime(enquiry.scheduledVisit.visitDate,{timeZone:'Asia/Kolkata'})} (IST)</p>:<div className="flex flex-wrap gap-2"><label>Visit date and time (IST)<input type="datetime-local" value={date} onChange={e=>setDate(e.target.value)}/></label><Button type="button" disabled={busy||!date} onClick={()=>void schedule()}>Schedule visit</Button></div>}{message&&<p role="status">{message}</p>}</li>;
}
export default function AdminVisits({notifications,onMarkRead}:{notifications:AdminNotification[];onMarkRead:(id:string,read:boolean)=>Promise<void>}){
 const [filters,setFilters]=useState({status:'',dateFrom:'',dateTo:'',propertyId:''}),[error,setError]=useState('');
 const [enquiryCursor,setEnquiryCursor]=useState('');
 const {user,loading}=useAuth();
 const query=useQuery({queryKey:['adminVisits',user?.uid,filters],enabled:!!user&&!loading,queryFn:()=>workflowRequest<{visits:VisitRow[]}>(`admin/visits?status=${filters.status}&dateFrom=${filters.dateFrom}&dateTo=${filters.dateTo}&propertyId=${encodeURIComponent(filters.propertyId)}`),staleTime:60_000});
 const requests=useQuery({queryKey:['projectVisitRequests',user?.uid,enquiryCursor],enabled:!!user&&!loading,queryFn:()=>workflowRequest<{enquiries:ManagedEnquiry[];nextCursor:string|null}>(`enquiries?limit=25&cursor=${encodeURIComponent(enquiryCursor)}`),staleTime:60_000});
 async function save(visit:VisitRow,status:string){setError('');try{await workflowRequest(`visits/${visit.id}`,{status,expectedVersion:visit.managementVersion},'PUT');}catch(e){setError(e instanceof Error?e.message:'Could not update visit');}finally{await query.refetch();}}
 const emailTargetNotice=useEmailTarget('visit','visit-',(query.data?.visits||[]).map(visit=>visit.id),!!query.data);
 const propertyOptions=Array.from(new Map((query.data?.visits||[]).filter(row=>row.property).map(row=>[row.property!.id,row.property!])).values());
 return <section className={styles.visits} aria-label="Admin visits"><header className={styles.heading}><span className={styles.kicker}>SCHEDULE & FOLLOW-UP</span><h2>Visit requests</h2>{emailTargetNotice&&<p role="status">{emailTargetNotice}</p>}<p>Review appointments, filter the authorized result set and update visit progress.</p></header>
 <section aria-label="Project visit enquiries"><h3>Project visit requests</h3><p>Requests are not scheduled visits. Open the enquiry to manage follow-up.</p>{requests.isLoading?<p role="status">Loading requests…</p>:requests.error?<p role="alert">Could not load project requests.</p>:<>{!(requests.data?.enquiries||[]).some(e=>e.source==='project_enquiry'&&e.inquiryType==='visit')&&<p>No project visit requests on this enquiry page.</p>}<ul>{(requests.data?.enquiries||[]).filter(e=>e.source==='project_enquiry'&&e.inquiryType==='visit').map(e=><ProjectVisitRequest key={e.id} enquiry={e} onScheduled={()=>Promise.all([query.refetch(),requests.refetch()])}/>)}</ul><div className="flex flex-wrap gap-2">{enquiryCursor&&<Button variant="outline" onClick={()=>setEnquiryCursor('')}>First enquiry page</Button>}{requests.data?.nextCursor&&<Button variant="outline" onClick={()=>setEnquiryCursor(requests.data!.nextCursor!)}>Next enquiry page</Button>}</div></>}</section>
 {notifications.length>0&&<details className={styles.notifications} open><summary>{notifications.length} unread visit {notifications.length===1?'notification':'notifications'}</summary><ul>{notifications.map(notification=><li key={notification.id}><div><strong>{notification.title}</strong><p>{notification.message}</p>{notification.userName&&<small>Requester: {notification.userName}{notification.userEmail?` (${notification.userEmail})`:''}</small>}</div><Button variant="outline" onClick={()=>onMarkRead(notification.id,true)}>Mark read</Button></li>)}</ul></details>}
 <form className={styles.filters} onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget),dateFrom=String(data.get('dateFrom')||''),dateTo=String(data.get('dateTo')||'');if(dateFrom&&dateTo&&dateFrom>dateTo){setError('The From date must be on or before the To date.');return;}setError('');setFilters({status:String(data.get('status')||''),dateFrom,dateTo,propertyId:String(data.get('propertyId')||'').trim()});}}>
 <label>Status<select className="border rounded h-10 w-full" aria-label="Filter visit status" name="status"><option value="">All statuses</option>{['scheduled','completed','cancelled'].map(value=><option key={value} value={value}>{value}</option>)}</select></label>
 <div className={styles.dateRange}><DateRangePicker fromName="dateFrom" toName="dateTo" fromLabel="From date (IST)" toLabel="To date (IST)"/></div><label>Property<select aria-label="Filter visit property" name="propertyId" className="border rounded h-10 w-full"><option value="">All properties</option>{propertyOptions.map(property=><option key={property.id} value={property.id}>{property.title||property.id}</option>)}</select></label>
 <div className={styles.filterActions}><Button type="submit">Apply filters</Button><Button type="button" className={styles.refresh} variant="outline" disabled={query.isFetching} onClick={()=>query.refetch()}>Refresh visits</Button></div>
 </form>
 {error&&<p role="alert" className="text-destructive">{error}</p>}
 {query.isLoading?<p role="status">Loading visits...</p>:query.error?<p role="alert">{query.error.message}</p>:!query.data?.visits.length?<p>No visits match these filters.</p>:query.data.visits.map(visit=><VisitCard key={`${visit.id}:${visit.managementVersion}`} visit={visit} onSave={status=>save(visit,status)}/>)}
 </section>;
}
