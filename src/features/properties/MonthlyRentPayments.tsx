"use client";
import {useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {workflowRequest} from '@/lib/client-workflows';
import {formatDisplayDate,formatDisplayMonth} from '@/lib/date-format';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from '@/ui/dialog';
import {Button} from '@/ui/button';

type Period={month:string;amount?:string|number|null;contractualAmount?:string|null;status:string;canReport:boolean;reason?:string;version?:string;markedAt?:string|null;termsChanged?:boolean;recordedAmountPaid?:number|null;ledgerStatus?:string|null;claims?:{id:string;status:string;amountPaise:number|null;reason:string}[]};
type Result={eligible:boolean;canReport?:boolean;role?:string;reason?:string;propertyName?:string;tenancyId?:string;selectTenancy?:boolean;tenancies?:{id:string;name:string}[];current?:Period;history?:Period[];nextCursor?:string|null;historyNeedsReview?:boolean};
const money=(v:string|number)=>Number(v).toLocaleString('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const label=(status:string)=>({reported_paid:'Reported Paid',settled:'Previously Approved / Settled',partial:'Partially recorded',outstanding:'No payment recorded / Outstanding',review_required:'Review Required',not_open:'Not yet available',overdue:'Overdue',due:'Outstanding'}[status]||'Review Required');
function useMonthlyRent(propertyId:string,userId:string,tenancyId:string,availability=false,before=''){
 return useQuery({queryKey:['monthly-rent',userId,propertyId,tenancyId,availability,before],queryFn:()=>workflowRequest<Result>(`rent-payments?propertyId=${encodeURIComponent(propertyId)}${tenancyId?'&tenancyId='+encodeURIComponent(tenancyId):''}${availability?'&availability=1':''}${before?'&before='+encodeURIComponent(before):''}`),enabled:!!userId&&!!propertyId,retry:false,staleTime:0});
}
function RentConfirmation({propertyId,userId,tenancyId,name,period,onClose,onSaved}:{propertyId:string;userId:string;tenancyId:string;name:string;period:Period|null;onClose:()=>void;onSaved:()=>void}){
 const cache=useQueryClient(),lock=useRef(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function confirm(){if(lock.current||!period?.version)return;lock.current=true;setBusy(true);setError('');try{await workflowRequest('rent-payments',{action:'report_paid',propertyId,tenancyId,month:period.month,expectedVersion:period.version});await cache.invalidateQueries({queryKey:['monthly-rent',userId,propertyId]});onSaved();}catch(e){setError(e instanceof Error?e.message:'Could not record the declaration.');await cache.invalidateQueries({queryKey:['monthly-rent',userId,propertyId]});}finally{lock.current=false;setBusy(false);}}
 return <Dialog open={!!period} onOpenChange={open=>{if(!open&&!busy)onClose();}}><DialogContent><DialogHeader><DialogTitle>Mark as Paid</DialogTitle><DialogDescription>Confirm that you have paid the rent for this month. This records your declaration only; PropBank does not transfer or independently verify payment.</DialogDescription></DialogHeader>{period&&<div className="space-y-2 break-words"><p className="font-semibold">{name}</p><p>{formatDisplayMonth(period.month)}</p>{period.amount!=null&&<p>Monthly contractual rent: {money(period.amount)}</p>}</div>}{error&&<p role="alert" className="text-sm text-red-700">{error}</p>}<DialogFooter className="gap-2"><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy||!period?.version} onClick={()=>void confirm()}>{busy?'Saving…':'Confirm Mark as Paid'}</Button></DialogFooter></DialogContent></Dialog>;
}
export function TenantMonthlyRentButton({propertyId,userId}:{propertyId:string;userId:string}){
 const [tenancy,setTenancy]=useState(''),[selected,setSelected]=useState<Period|null>(null),[success,setSuccess]=useState(''),query=useMonthlyRent(propertyId,userId,tenancy,true),data=query.data,current=data?.current;
 return <div className="col-span-full mt-2 w-full min-w-0 space-y-2">{data?.selectTenancy&&<label className="block text-sm">Tenancy<select aria-label="Select tenancy for rent" className="block min-h-11 w-full rounded border bg-white px-2" value={tenancy} onChange={e=>setTenancy(e.target.value)}><option value="">Select tenancy</option>{data.tenancies?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}<Button
  className={`min-h-11 w-full ${
    current?.status === 'reported_paid' ||
    current?.status === 'settled'
      ? 'bg-green-600 text-white hover:bg-green-600 disabled:opacity-100'
      : current?.status === 'overdue' && current?.canReport
        ? 'bg-red-600 text-white hover:bg-red-700'
        : ''
  }`}
  disabled={
    query.isFetching ||
    !current?.canReport ||
    data?.role !== 'tenant'
  }
  onClick={() => {
    setSuccess('');
    setSelected(current!);
  }}
>
  {query.isFetching
    ? 'Checking rent…'
    : current?.status === 'reported_paid' ||
        current?.status === 'settled'
      ? 'Paid'
      : current?.status === 'overdue' && current?.canReport
        ? 'Overdue'
        : 'Mark as Paid'}
</Button><p className="text-xs leading-relaxed text-slate-600" role="status">{success||query.error?.message||data?.reason||current?.reason||(data?.selectTenancy?'Select your tenancy.':'')}{!success&&current?.month?` ${formatDisplayMonth(current.month)}`:''}</p><RentConfirmation propertyId={propertyId} userId={userId} tenancyId={data?.tenancyId||''} name={data?.propertyName||'Property'} period={selected} onClose={()=>setSelected(null)} onSaved={()=>{setSelected(null);setSuccess('Reported Paid. Your declaration has been saved.');}}/></div>;
}
export function PaymentHistoryModal({propertyId,userId,initialTenancy='',onClose}:{propertyId:string;userId:string;initialTenancy?:string;onClose:()=>void}){
 const [tenancy,setTenancy]=useState(initialTenancy),[before,setBefore]=useState(''),[pages,setPages]=useState<string[]>([]),[selectedMonth,setSelectedMonth]=useState(''),[confirm,setConfirm]=useState<Period|null>(null),[success,setSuccess]=useState(''),query=useMonthlyRent(propertyId,userId,tenancy,false,before),data=query.data;
 const selected=data?.history?.find(p=>p.month===selectedMonth&&p.canReport);
 return <><Dialog open onOpenChange={open=>{if(!open)onClose();}}><DialogContent className="max-w-xl"><DialogHeader><DialogTitle>Payment History</DialogTitle><DialogDescription>{data?.propertyName||'Monthly rent declarations and existing records.'}</DialogDescription></DialogHeader>{query.isFetching&&<p role="status">Loading history…</p>}{query.error&&<p role="alert">{query.error.message}</p>}{data?.selectTenancy&&<label>Tenancy<select aria-label="History tenancy" className="block min-h-11 w-full rounded border bg-white px-2" value={tenancy} onChange={e=>{setTenancy(e.target.value);setBefore('');setPages([]);setSelectedMonth('');}}><option value="">Select tenancy</option>{data.tenancies?.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}{data?.reason&&<p className="text-sm text-slate-600">{data.reason}</p>}{!query.isFetching&&!data?.selectTenancy&&data?.history&&<div className="divide-y">{!data.history.length&&<p>No payments recorded yet.</p>}{data.history.map(row=><article className="break-words py-3 text-sm" key={row.month}><div className="flex flex-wrap justify-between gap-2"><strong>{formatDisplayMonth(row.month)}</strong><span>{label(row.status)}</span></div>{row.amount!=null&&Number.isFinite(Number(row.amount))&&<p>{money(row.amount)}</p>}{row.status==='reported_paid'&&row.recordedAmountPaid!=null&&<p>Previously recorded: {money(row.recordedAmountPaid)}{row.ledgerStatus==='partial'?' (partial)':''}</p>}{row.markedAt&&<p>Marked {formatDisplayDate(row.markedAt)}</p>}{row.termsChanged&&<p>Terms changed; this historical declaration requires review.</p>}{row.claims?.map(c=><p className="mt-1 text-slate-600" key={c.id}>{({pending:'Pending (legacy)',rejected:'Rejected (legacy)',approved:'Previously Approved (legacy)',reconciled:'Previously recorded (legacy)'} as Record<string,string>)[c.status]||'Review Required (legacy)'}{c.amountPaise!=null?` · ${money(c.amountPaise/100)}`:''}{c.reason?` · ${c.reason}`:''}</p>)}</article>)}</div>}{data?.historyNeedsReview&&<p className="text-sm text-slate-600">Shared historical records require review and are not attributed to this tenancy.</p>}{success&&<p role="status">{success}</p>}{data?.role==='tenant'&&data.history?.some(p=>p.canReport)&&<div className="space-y-2"><label className="text-sm">Outstanding rent month<select className="block min-h-11 w-full rounded border bg-white px-2" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)}><option value="">Select month</option>{data.history.filter(p=>p.canReport).map(p=><option key={p.month} value={p.month}>{formatDisplayMonth(p.month)}</option>)}</select></label><Button disabled={!selected||query.isFetching} onClick={()=>selected&&setConfirm({...selected,amount:selected.contractualAmount})}>Mark selected month as Paid</Button></div>}{(!!pages.length||data?.nextCursor)&&<nav aria-label="Payment history pages" className="flex flex-wrap items-center justify-between gap-2"><Button variant="outline" disabled={!pages.length||query.isFetching} onClick={()=>{setBefore(pages.at(-1)||'');setPages(v=>v.slice(0,-1));setSelectedMonth('');}}>Newer</Button><Button variant="outline" disabled={!data?.nextCursor||query.isFetching} onClick={()=>{setPages(v=>[...v,before]);setBefore(data!.nextCursor!);setSelectedMonth('');}}>Older</Button></nav>}<DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter></DialogContent></Dialog><RentConfirmation propertyId={propertyId} userId={userId} tenancyId={data?.tenancyId||''} name={data?.propertyName||'Property'} period={confirm} onClose={()=>setConfirm(null)} onSaved={()=>{setConfirm(null);setSelectedMonth('');setSuccess('Reported Paid. Your declaration has been saved.');}}/></>;
}
