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

interface VisitRow {
 id:string;title:string;description:string;userId:string;propertyId?:string;visitDate:string;status:string;managementVersion:number;
 requester:{uid:string;name:string;email:string;phone:string};property:{id:string;title:string;address:string}|null;
 visitAdminHistory:Array<{actorUID:string;at:string;previousStatus:string;status:string;version:number}>;
}
function VisitCard({visit,onSave}:{visit:VisitRow;onSave:(status:string)=>Promise<void>}) {
 const [status,setStatus]=useState(visit.status),[busy,setBusy]=useState(false);
 return <Card id={`visit-${visit.id}`} className={styles.visit}><CardHeader><CardTitle className="text-lg">{visit.title}</CardTitle></CardHeader><CardContent className="space-y-3">
  <p className="text-sm break-words">Requester: {visit.requester.name||visit.userId} / {visit.requester.email||'Email unavailable'} / {visit.requester.phone||'Phone unavailable'}</p>
  <p className="text-sm">Scheduled: {formatDisplayDateTime(visit.visitDate, {timeZone:'Asia/Kolkata'})} (IST)</p>
  {visit.property?<Link className="underline" to={`/manage-property/${visit.property.id}`}>{visit.property.title||visit.property.id}</Link>:<p className="text-sm">{visit.propertyId?'Linked property unavailable':'No linked property'}</p>}
  <p className="text-sm whitespace-pre-wrap break-words">{visit.description}</p><p className="text-sm">Status: {visit.status}</p>
  <div className="flex flex-wrap gap-2"><label>Visit status<select className="border rounded h-10 w-full" aria-label="Visit status" value={status} onChange={e=>setStatus(e.target.value)} disabled={busy}>{['scheduled','completed','cancelled'].map(value=><option key={value} value={value}>{value}</option>)}</select></label><Button disabled={busy||status===visit.status} onClick={async()=>{setBusy(true);try{await onSave(status);}finally{setBusy(false);}}}>Save visit status</Button></div>
  <details><summary>Administrative visit history</summary>{visit.visitAdminHistory.length?<ul>{visit.visitAdminHistory.map((event,index)=><li key={index} className="text-sm">{event.actorUID} / {formatDisplayDateTime(event.at)} / {event.previousStatus} to {event.status}</li>)}</ul>:<p className="text-sm">No administrative changes recorded.</p>}</details>
 </CardContent></Card>;
}
export default function AdminVisits({notifications,onMarkRead}:{notifications:AdminNotification[];onMarkRead:(id:string,read:boolean)=>Promise<void>}){
 const [filters,setFilters]=useState({status:'',dateFrom:'',dateTo:'',propertyId:''}),[error,setError]=useState('');
 const {user,loading}=useAuth();
 const query=useQuery({queryKey:['adminVisits',user?.uid,filters],enabled:!!user&&!loading,queryFn:()=>workflowRequest<{visits:VisitRow[]}>(`admin/visits?status=${filters.status}&dateFrom=${filters.dateFrom}&dateTo=${filters.dateTo}&propertyId=${encodeURIComponent(filters.propertyId)}`),staleTime:60_000});
 async function save(visit:VisitRow,status:string){setError('');try{await workflowRequest(`visits/${visit.id}`,{status,expectedVersion:visit.managementVersion},'PUT');}catch(e){setError(e instanceof Error?e.message:'Could not update visit');}finally{await query.refetch();}}
 const emailTargetNotice=useEmailTarget('visit','visit-',(query.data?.visits||[]).map(visit=>visit.id),!!query.data);
 const propertyOptions=Array.from(new Map((query.data?.visits||[]).filter(row=>row.property).map(row=>[row.property!.id,row.property!])).values());
 return <section className={styles.visits} aria-label="Admin visits"><header className={styles.heading}><span className={styles.kicker}>SCHEDULE & FOLLOW-UP</span><h2>Visit requests</h2>{emailTargetNotice&&<p role="status">{emailTargetNotice}</p>}<p>Review appointments, filter the authorized result set and update visit progress.</p></header>
 {notifications.length>0&&<details className={styles.notifications} open><summary>{notifications.length} unread visit {notifications.length===1?'notification':'notifications'}</summary><ul>{notifications.map(notification=><li key={notification.id}><div><strong>{notification.title}</strong><p>{notification.message}</p>{notification.userName&&<small>Requester: {notification.userName}{notification.userEmail?` (${notification.userEmail})`:''}</small>}</div><Button variant="outline" onClick={()=>onMarkRead(notification.id,true)}>Mark read</Button></li>)}</ul></details>}
 <form className={styles.filters} onSubmit={event=>{event.preventDefault();const data=new FormData(event.currentTarget),dateFrom=String(data.get('dateFrom')||''),dateTo=String(data.get('dateTo')||'');if(dateFrom&&dateTo&&dateFrom>dateTo){setError('The From date must be on or before the To date.');return;}setError('');setFilters({status:String(data.get('status')||''),dateFrom,dateTo,propertyId:String(data.get('propertyId')||'').trim()});}}>
 <label>Status<select className="border rounded h-10 w-full" aria-label="Filter visit status" name="status"><option value="">All statuses</option>{['scheduled','completed','cancelled'].map(value=><option key={value} value={value}>{value}</option>)}</select></label>
 <div className={styles.dateRange}><DateRangePicker fromName="dateFrom" toName="dateTo" fromLabel="From date (IST)" toLabel="To date (IST)"/></div><label>Property<select aria-label="Filter visit property" name="propertyId" className="border rounded h-10 w-full"><option value="">All properties</option>{propertyOptions.map(property=><option key={property.id} value={property.id}>{property.title||property.id}</option>)}</select></label><Button>Apply filters</Button>
 </form><Button className={styles.refresh} variant="outline" disabled={query.isFetching} onClick={()=>query.refetch()}>Refresh visits</Button>
 {error&&<p role="alert" className="text-destructive">{error}</p>}
 {query.isLoading?<p role="status">Loading visits...</p>:query.error?<p role="alert">{query.error.message}</p>:!query.data?.visits.length?<p>No visits match these filters.</p>:query.data.visits.map(visit=><VisitCard key={`${visit.id}:${visit.managementVersion}`} visit={visit} onSave={status=>save(visit,status)}/>)}
 </section>;
}
