"use client";
import {formatDisplayDateTime} from '@/lib/date-format';

import {useEmailTarget} from '@/hooks/useEmailTarget';
import styles from './EnquiryInbox.module.css';
import {useEffect,useState} from 'react';
import {useQuery,useInfiniteQuery} from '@tanstack/react-query';
import {useAuth} from '@/contexts/AuthContext';
import {workflowRequest} from '@/lib/client-workflows';
import {enquiryStatuses, type ManagedEnquiry, type EnquiryStatus} from '@/lib/enquiry';
import {Button} from '@/ui/button';
import {Textarea} from '@/ui/textarea';
import {Card,CardHeader,CardTitle,CardContent} from '@/ui/card';
import {Badge} from '@/ui/badge';
import {emailRecordTarget} from '@/lib/email-links';

interface Agent {uid:string;name:string;role?:string;isActive?:boolean}
type AdminStatus='new'|'contacted'|'closed';
const adminStatus=(status:EnquiryStatus):AdminStatus=>status==='closed'||status==='closed_won'||status==='closed_lost'?'closed':status==='new'?'new':'contacted';
const adminStatuses:Record<AdminStatus,string>={new:'New',contacted:'Contacted',closed:'Closed'};
function AdminEnquiryRow({enquiry,targeted,onSave}:{enquiry:ManagedEnquiry;targeted:boolean;onSave:(body:Record<string,unknown>)=>Promise<void>}){
 const [status,setStatus]=useState<AdminStatus>(adminStatus(enquiry.status)),[busy,setBusy]=useState(false);
 async function save(){setBusy(true);try{await onSave({action:'status',expectedVersion:enquiry.version,status});}finally{setBusy(false);}}
 return <article id={`enquiry-${enquiry.id}`} className={`${styles.adminEnquiry} ${targeted?styles.targeted:''}`}>
  <div className={styles.adminTop}><div><h3>{enquiry.propertyTitle||enquiry.title||'Property enquiry'}</h3><p className={styles.adminCustomer}>{enquiry.userName||'Customer'}</p></div><span className={styles.adminStatus}>{adminStatuses[adminStatus(enquiry.status)]}</span></div>
  <div className={styles.adminContact}>{enquiry.userPhone&&<a href={`tel:${enquiry.userPhone}`}>{enquiry.userPhone}</a>}{enquiry.userEmail&&<a href={`mailto:${enquiry.userEmail}`}>{enquiry.userEmail}</a>}</div>
  {enquiry.message&&<p className={styles.adminMessage}>{enquiry.message}</p>}
  <time className={styles.adminTime} dateTime={enquiry.timestamp}>Submitted {formatDisplayDateTime(enquiry.timestamp,{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})} IST</time>
  <div className={styles.adminActions}><label>Status <select aria-label={`Status for ${enquiry.propertyTitle||'enquiry'}`} value={status} onChange={event=>setStatus(event.target.value as AdminStatus)} disabled={busy}>{Object.entries(adminStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><Button disabled={busy||status===adminStatus(enquiry.status)} onClick={()=>void save()}>Save</Button></div>
  {(!!enquiry.propertyAddress||!!enquiry.history.length||!!enquiry.scheduledVisit)&&<details className={styles.adminDetails} open={targeted||undefined}><summary>More details</summary>{enquiry.propertyAddress&&<p>{enquiry.propertyAddress}</p>}{enquiry.scheduledVisit&&<p>Site visit: {enquiry.scheduledVisit.status}</p>}{!!enquiry.history.length&&<ul>{enquiry.history.map((event,index)=><li key={index}>{formatDisplayDateTime(event.at,{timeZone:'Asia/Kolkata'})} · {event.action.replaceAll('_',' ')}{event.notes?` · ${event.notes}`:''}</li>)}</ul>}</details>}
 </article>;
}
function EnquiryRow({enquiry,admin,agents,onSave}:{enquiry:ManagedEnquiry;admin:boolean;agents:Agent[];onSave:(body:Record<string,unknown>)=>Promise<void>}) {
 const [broker,setBroker]=useState(enquiry.brokerUID),[status,setStatus]=useState<EnquiryStatus>(enquiry.status),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false);
 async function save(action:'assign'|'status') {setBusy(true);try{await onSave({action,expectedVersion:enquiry.version,notes,...(action==='assign'?{brokerUID:broker}:{status})});}finally{setBusy(false);}}
 return <Card id={`enquiry-${enquiry.id}`} className={styles.enquiry}><CardHeader className={styles.enquiryHeader}><CardTitle className={styles.enquiryTitle}>{enquiry.propertyTitle||enquiry.title||'Property enquiry'}</CardTitle></CardHeader><CardContent className={styles.enquiryBody}>
  <p className={styles.address}>{enquiry.propertyAddress}</p>
  <p className={styles.customer}>Customer: {enquiry.userName} / {enquiry.userEmail} / {enquiry.userPhone}</p>
  <p className={styles.message}>{enquiry.message}</p>
  <Badge variant="outline">{enquiryStatuses[enquiry.status]}</Badge>
  {admin&&<p className="text-sm">Admin email: {enquiry.emailDeliveryStatus==='sent'?'Accepted by email provider':enquiry.emailDeliveryStatus==='failed'?'Delivery failed — retry from Email deliveries':enquiry.emailDeliveryStatus==='pending'||enquiry.emailDeliveryStatus==='sending'?'Queued for delivery':'Not queued'}{enquiry.emailDeliveryFailure&&<span> · {enquiry.emailDeliveryFailure}</span>}</p>}
  <p className="text-sm">Assigned broker: {enquiry.brokerName||enquiry.brokerUID||'Unassigned'}</p>
  <Textarea aria-label="Private enquiry notes" placeholder="Optional private notes for admin and the assigned broker" value={notes} onChange={e=>setNotes(e.target.value)} maxLength={2000} disabled={busy}/>
  {admin&&<div className="flex flex-wrap gap-2"><label>Broker<select aria-label="Assigned broker" className="border rounded h-10 w-full" value={broker} onChange={e=>setBroker(e.target.value)} disabled={busy}>
    <option value="">Unassigned</option>{enquiry.brokerUID&&!agents.some(a=>a.uid===enquiry.brokerUID)&&<option value={enquiry.brokerUID}>{enquiry.brokerName||enquiry.brokerUID} (current)</option>}
    {agents.map(a=><option key={a.uid} value={a.uid}>{a.name||a.uid}</option>)}
  </select></label><Button variant="outline" disabled={busy||broker===enquiry.brokerUID} onClick={()=>save('assign')}>Save assignment</Button></div>}
  <div className="flex flex-wrap gap-2"><label>Enquiry status<select aria-label="Enquiry status" className="border rounded h-10 w-full" value={status} onChange={e=>setStatus(e.target.value as EnquiryStatus)} disabled={busy}>
    {Object.entries(enquiryStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
  </select></label><Button disabled={busy||(status===enquiry.status&&!notes.trim())} onClick={()=>save('status')}>Save progress</Button></div>
  <p className="text-xs text-muted-foreground">Submitted {formatDisplayDateTime(enquiry.timestamp, {timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})} IST · Enquiry {enquiry.id} · {enquiry.source==='project_enquiry'?'Project':'Property'} {enquiry.propertyId}</p>
  <details className={styles.history}><summary>Assignment and status history</summary>{enquiry.history.length?<ul className="space-y-2 mt-2">{enquiry.history.map((event,index)=><li key={index} className="text-sm break-words">{event.action.replaceAll('_',' ')} / {event.actorUID} / {formatDisplayDateTime(event.at, {timeZone:'Asia/Kolkata'})} / {event.previousBrokerUID||'Unassigned'} to {event.brokerUID||'Unassigned'} / {enquiryStatuses[event.previousStatus]} to {enquiryStatuses[event.status]}{event.notes&&<p className="whitespace-pre-wrap">{event.notes}</p>}</li>)}</ul>:<p className="text-sm">No assignment or progress recorded.</p>}</details>
 </CardContent></Card>;
}
export default function EnquiryInbox({admin=false,agents=[]}:{admin?:boolean;agents?:Agent[]}) {
 const {user,loading}=useAuth(),[error,setError]=useState(''),[targetId,setTargetId]=useState('');
 useEffect(()=>{setTargetId(emailRecordTarget(window.location.search,'enquiry'));},[]);
 const query=useInfiniteQuery({queryKey:['enquiries',user?.uid,'paged-v1'],initialPageParam:'',queryFn:({pageParam})=>workflowRequest<{enquiries:ManagedEnquiry[];hasMore:boolean;nextCursor:string|null}>(`enquiries?cursor=${encodeURIComponent(pageParam)}`),getNextPageParam:page=>page.hasMore?page.nextCursor||undefined:undefined,enabled:!!user&&!loading,staleTime:60_000});
 const enquiries=[...new Map((query.data?.pages.flatMap(page=>page.enquiries)||[]).map(row=>[row.id,row])).values()];
 const inPage=enquiries.some(row=>row.id===targetId);
 const targetQuery=useQuery({queryKey:['enquiryTarget',user?.uid,targetId],enabled:admin&&!!user&&!loading&&!!targetId&&!inPage,queryFn:()=>workflowRequest<{enquiry:ManagedEnquiry}>(`enquiries/${encodeURIComponent(targetId)}`),retry:false,staleTime:60_000});
 if(admin&&targetId&&!inPage&&targetQuery.data?.enquiry&&!enquiries.some(row=>row.id===targetQuery.data.enquiry.id))enquiries.unshift(targetQuery.data.enquiry);
 const targetNotice=useEmailTarget('enquiry','enquiry-',enquiries.map(row=>row.id),!!query.data&&(!admin||!targetId||inPage||targetQuery.isSuccess));
 async function save(enquiry:ManagedEnquiry,body:Record<string,unknown>){setError('');try{await workflowRequest(`enquiries/${enquiry.id}`,body,'PATCH');}catch(e){setError(e instanceof Error?e.message:'Could not update enquiry');}finally{await query.refetch();if(targetId===enquiry.id&&!inPage)await targetQuery.refetch();}}
 return <section id="assigned-enquiries" className={styles.inbox} aria-label={admin?'Property enquiry inbox':'Assigned property enquiries'}>
  <h2 className={styles.heading}>{admin?'Property enquiry inbox':'Your assigned property enquiries'}</h2>
  {!admin&&<p className="text-sm">Notes and history are private to administrators and the currently assigned broker. Progress records do not schedule visits or finalize negotiations.</p>}
  <Button variant="outline" onClick={()=>query.refetch()} disabled={query.isFetching}>Refresh enquiries</Button>
  {targetId&&targetQuery.isError&&!inPage?<p role="alert">This enquiry is unavailable or you do not have access to it.</p>:targetNotice&&<p role="status">{targetNotice}</p>}
  {error&&<p role="alert" className="text-destructive">{error}</p>}
  {query.isLoading&&!targetQuery.data?<p role="status">Loading enquiries...</p>:query.error&&!targetQuery.data?<p role="alert">Could not load enquiries. Refresh to retry.</p>:!enquiries.length&&targetQuery.isFetching?<p role="status">Opening enquiry...</p>:!enquiries.length?<p>{query.hasNextPage?'No available enquiries on this page. Load more to continue.':'No enquiries in your permitted scope.'}</p>:enquiries.map(enquiry=>admin?<AdminEnquiryRow key={`${enquiry.id}:${enquiry.version}`} enquiry={enquiry} targeted={enquiry.id===targetId} onSave={body=>save(enquiry,body)}/>:<EnquiryRow key={`${enquiry.id}:${enquiry.version}`} enquiry={enquiry} admin={admin} agents={agents.filter(a=>a.role==='agent'&&a.isActive!==false)} onSave={body=>save(enquiry,body)}/>)}
  {query.hasNextPage&&<Button variant="outline" disabled={query.isFetching} onClick={()=>void query.fetchNextPage()}>{query.isFetchingNextPage?'Loading...':'Load more enquiries'}</Button>}
  <p className="text-xs text-muted-foreground">Showing loaded enquiries in record order. Load more to view further records.</p>
 </section>;
}
export function BrokerEnquiries(){
 const {user,loading}=useAuth();
 const profile=useQuery({queryKey:['enquiryInboxRole',user?.uid],queryFn:()=>workflowRequest<{user?:{role:string}}>(`users/${user!.uid}?summary=true`),enabled:!!user&&!loading,staleTime:60_000});
 return profile.data?.user?.role==='agent'?<EnquiryInbox/>:null;
}
