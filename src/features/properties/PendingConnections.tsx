"use client";
import {emailConnectionTarget} from '@/lib/email-links';
import {formatDisplayDate} from '@/lib/date-format';


import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type {User} from 'firebase/auth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCircle2, ChevronDown, Clock3, RefreshCw, ShieldCheck, MailCheck, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch } from '@/lib/api-client';
import { runRelationshipDiscovery } from '@/lib/relationship-discovery';
import { Link } from '@/lib/navigation';
import { CONNECTION_LABELS, connectionPending, type ConnectionState } from '@/lib/relationship-link-state';
import styles from './PendingConnections.module.css';

type Connection = {
  id: string; reference: string; relationship: 'owner' | 'tenant'; status: ConnectionState;
  viewer: 'owner' | 'candidate'; version: number; expiresAt?: string;
  acceptanceReady?:boolean;reviewNotice?:string;propertyId?: string; propertyLabel?: string; canAuthorizeInvitation?: boolean;adminIntake?:boolean;accepted?:boolean;review?:Record<string,string|number>;
};
type ConnectionsResponse = {connections: Connection[]; emailVerified: boolean; phoneVerified?: boolean; truncated: boolean};

async function connectionRequest(action: string, connection?: Connection) {
  const response = await apiFetch('/api/relationship-links', {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({action, ...(connection ? {claimId: connection.id, expectedVersion: connection.version,...(connection.adminIntake?{expectedTenancyRevision:Number(connection.review?.tenancyRevision||0),expectedRentTermsVersion:Number(connection.review?.rentTermsVersion||0)}:{})} : {})}),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || 'The connection could not be updated.'), {code:data.code, status:response.status});
  return data;
}

function RecentSignInPrompt({user,connection,onVerified,onCancel,signOut}:{user:User;connection:Connection;onVerified:()=>Promise<void>;onCancel:()=>void;signOut:()=>Promise<void>}) {
  const [password,setPassword]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const google=user.providerData.some(provider=>provider.providerId==='google.com');
  const passwordAvailable=!!user.email&&(!google||user.providerData.some(provider=>provider.providerId==='password'));
  async function verify(method:'google'|'password') {
    if(busy)return;
    setBusy(true);setError('');
    try {
      const {auth,provider}=await import('@/firebase');
      const current=auth.currentUser;
      if(!current||current.uid!==user.uid)throw new Error('Your account changed. Sign in again before accepting.');
      const {EmailAuthProvider,reauthenticateWithCredential,reauthenticateWithPopup}=await import('firebase/auth');
      if(method==='google')await reauthenticateWithPopup(current,provider);
      else if(current.email)await reauthenticateWithCredential(current,EmailAuthProvider.credential(current.email,password));
      else throw new Error('This account has no email address for password verification.');
      if(auth.currentUser?.uid!==user.uid)throw new Error('Your account changed. Sign in again before accepting.');
      await current.getIdToken(true);
      setPassword('');
      await onVerified();
    } catch (caught) {
      const code=(caught as {code?:string})?.code;
      setError(code==='auth/popup-closed-by-user'?'Account verification was cancelled.':code==='auth/popup-blocked'?'Allow the Google sign-in popup and try again.':code==='auth/wrong-password'||code==='auth/invalid-credential'?'The password is incorrect.':caught instanceof Error&&caught.message.startsWith('Your account changed')?caught.message:'Account verification failed. Try again or sign in again.');
    } finally {setBusy(false);}
  }
  async function signInAgain(){if(busy)return;setBusy(true);setError('');try{await signOut();window.location.assign('/auth?next='+encodeURIComponent('/manage-property?connection='+connection.id.slice(0,16)+'#pending-connections'));}catch{setError('Could not sign out. Try again.');setBusy(false);}}
  return <div className={styles.reauthPrompt} role="group" aria-label="Verify your account to accept Owner connection">
    <p>Verify your account again to accept this Owner connection.</p>
    {google&&<button type="button" disabled={busy} onClick={()=>void verify('google')}>Verify with Google</button>}
    {passwordAvailable&&<form onSubmit={(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();void verify('password');}}><label htmlFor={`connection-password-${connection.id}`}>Password</label><input id={`connection-password-${connection.id}`} type="password" autoComplete="current-password" value={password} onChange={event=>setPassword(event.target.value)} required disabled={busy}/><button type="submit" disabled={busy||!password}>Verify and accept</button></form>}
    <div className={styles.reauthActions}><button type="button" disabled={busy} onClick={()=>void signInAgain()}>Sign in again instead</button><button type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
    {error&&<p role="alert">{error}</p>}
  </div>;
}

export default function PendingConnections({propertyId}:{propertyId?:string}={}) {
  const {user,signOut} = useAuth(), cache = useQueryClient(), id = useId();
  const observedLinked = useRef(new Set<string>());
  const discoveredIdentity = useRef('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(''), [failure, setFailure] = useState('');
  const [expanded,setExpanded]=useState<Record<string,boolean>>({});
  const [reauthConnection,setReauthConnection]=useState<Connection|null>(null);
  const identityKey=`${user?.uid||''}:${user?.email||''}:${user?.emailVerified===true}`;
  async function discover(force = false) {await runRelationshipDiscovery(identityKey,{force,maxPages:5});discoveredIdentity.current=identityKey;}
  const query = useQuery<ConnectionsResponse>({
    queryKey: ['relationshipLinks', user?.uid, user?.email, user?.emailVerified, propertyId||'portfolio'], enabled: !!user,
    staleTime: 30_000, retry: false, refetchOnWindowFocus: false, refetchIntervalInBackground: false,
    // Each refresh queries canonical and legacy status groups. Keep
    // mutation/manual refresh, with a slower foreground fallback for other devices.
    refetchInterval: query => query.state.data?.connections.some(item => connectionPending(item.status)) ? 300_000 : false,
    queryFn: async () => {
      if(discoveredIdentity.current!==identityKey)await discover();
      const response = await apiFetch('/api/relationship-links'+(propertyId?'?contextPropertyId='+encodeURIComponent(propertyId):''));
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Pending connections could not be loaded.');
      return data;
    },
  });
  const data = query.data;
  const [targetNotice,setTargetNotice]=useState(''),[targetHistory,setTargetHistory]=useState(false);
  useEffect(()=>{if(!data||!data.emailVerified||query.isError)return;const target=emailConnectionTarget(window.location.search);if(!target)return;const matches=data.connections.filter(item=>item.id.startsWith(target));if(matches.length!==1){setTargetNotice('This invitation is unavailable, no longer pending, or is not associated with your verified account. No relationship has been changed.');return;}const item=matches[0];if(connectionPending(item.status)){setExpanded(current=>({...current,[item.id]:true}));}else {setTargetHistory(true);setTargetNotice('This invitation is '+CONNECTION_LABELS[item.status]+'. Opening this link does not change its status.');}const frame=requestAnimationFrame(()=>{const row=document.querySelector<HTMLElement>('[data-connection-target="'+target+'"]');if(row){row.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});row.focus({preventScroll:true});}});return()=>cancelAnimationFrame(frame);},[data,query.isError]);
  useEffect(() => {
    const newlyLinked = (data?.connections || []).filter(item => item.status === 'linked' && !observedLinked.current.has(item.id));
    if (!newlyLinked.length) return;
    newlyLinked.forEach(item => observedLinked.current.add(item.id));
    void Promise.all(['userProperties', 'productHub', 'property'].map(key => cache.invalidateQueries({queryKey: [key]})));
  }, [data, cache]);
  const pending = (data?.connections || []).filter(item => connectionPending(item.status) && !(item.relationship==='owner'&&item.viewer==='candidate'&&item.accepted&&item.status==='pending_admin_verification'));
  const history = (data?.connections || []).filter(item => ['rejected', 'expired'].includes(item.status));
  const disabled = busy || query.isFetching || query.isError;

  if (data?.emailVerified && !query.isError && !pending.length && !history.length && !targetNotice && !feedback && (!propertyId||!data.truncated)) return null;

  async function refresh() {
    try{await discover(true);}catch(error){setFailure(error instanceof Error?error.message:'Pending connections could not be refreshed.');return;}
    const result = await query.refetch();
    if (!result.isError) await Promise.all(['userProperties', 'productHub'].map(key => cache.invalidateQueries({queryKey: [key]})));
  }

  async function act(action: string, connection: Connection, afterReauth=false) {
    if (busy || (!afterReauth && (query.isFetching || query.isError))) return;
    setBusy(true); setFailure(''); setFeedback('');
    try {
      const result = await connectionRequest(action, connection);
      setFeedback(action==='accept_admin_invitation'?(result.status==='linked'?'Relationship accepted. Your authorized property is available.':'Acceptance recorded. Waiting for owner acceptance.'):action === 'accept_owner_connection' ? 'Owner connection accepted. Documentary ownership review remains separate.' : action === 'reject' ? 'Connection rejected.' : action === 'request_owner_verification' ? 'Ownership verification requested. An administrator must review the evidence.' : action === 'authorize_tenancy_invitation' ? 'Owner authorization recorded. The invitation is queued once delivery checks pass; the tenant must still accept.' : result.status === 'linked' ? 'Your tenancy has been connected successfully.' : 'Your acceptance has been recorded. Waiting for the property owner\u2019s approval.');
      await Promise.all(['relationshipLinks', 'userProperties', 'productHub', 'allProperties', 'property'].map(key => cache.invalidateQueries({queryKey: [key]})));
    } catch (error) {
      if(action==='accept_owner_connection'&&(error as {code?:string}).code==='RECENT_SIGN_IN_REQUIRED') {setReauthConnection(connection);return;}
      setFailure(error instanceof Error ? error.message : 'The connection could not be updated.');
      await query.refetch();
    } finally {setBusy(false);}
  }

  return <section id={propertyId?undefined:"pending-connections"} className={styles.connections} aria-labelledby={`${id}-heading`}>
    <div className={styles.connectionsHeading}>
      <h2 id={`${id}-heading`}>Pending Connections <span aria-label={`${pending.length} pending connections`}>{pending.length}</span></h2>
      <button type="button" className={styles.connectionRefresh} disabled={busy || query.isFetching} onClick={() => void refresh()}><RefreshCw size={15} aria-hidden="true"/> Refresh</button>
    </div>
    {query.isLoading && <p className={styles.connectionFeedback} role="status"><Clock3 size={17} aria-hidden="true"/> Loading pending connections…</p>}
    {query.error && <div className={styles.connectionError} role="alert"><p>{query.error.message}</p><button type="button" disabled={query.isFetching} onClick={() => void refresh()}>Retry</button></div>}
    {data && !data.emailVerified && <div className={styles.phoneRequired}>
      <MailCheck size={21} strokeWidth={1.5} aria-hidden="true"/>
      <div><h3>Verification Required</h3><p id={`${id}-email-help`}>Use the Firebase account with the verified email that received your invitation. Profile contact details cannot unlock a connection.</p><Link to="/auth?next=%2Fmanage-property%23pending-connections" aria-describedby={`${id}-email-help`}>Verify Email</Link><Link to="/support">Contact support</Link></div>
    </div>}
    {data?.emailVerified && !query.isError && !pending.length && !!history.length && <p className={styles.connectionEmpty}><CheckCircle2 size={20} strokeWidth={1.5} aria-hidden="true"/> No pending connections</p>}
    {data?.truncated && <p className={styles.connectionHint}>Showing a limited set. Review these requests, then refresh for more.</p>}
    <div className={styles.connectionList}>
      {pending.map(item => {
        const detailsOpen=expanded[item.id]===true;
        const ownership = item.relationship === 'owner';
        const canRequest = !item.adminIntake && ownership && item.viewer === 'candidate' && data?.emailVerified && item.status==='pending_admin_verification';
        const canAcceptOwner = !item.adminIntake && ownership && item.viewer==='candidate' && ['verification_required','pending_owner_acceptance','pending_owner_authorization'].includes(item.status);
        const canAccept = !item.adminIntake && !ownership && item.viewer === 'candidate' && item.status === 'pending_tenant_acceptance';
        const canApprove = !item.adminIntake && item.viewer === 'owner' && item.status === 'pending_owner_authorization';
        return <article key={item.id} data-connection-target={item.id.slice(0,16)} tabIndex={-1} className={styles.connectionRow}>
          <div className={styles.connectionBody}>
            <div className={styles.connectionTitle}><h3 id={`${id}-${item.id}-title`}>{(item.viewer === 'owner'||data?.emailVerified&&item.review?item.propertyLabel:undefined) || (item.viewer === 'owner' ? `Property ${item.propertyId}` : ownership ? 'Ownership verification' : 'Tenant connection request')}</h3>
              <button type="button" className={styles.connectionExpandToggle} aria-expanded={detailsOpen} aria-controls={`${id}-${item.id}-details`} onClick={()=>setExpanded(current=>({...current,[item.id]:!current[item.id]}))}>{detailsOpen?'Hide Details':'View Details'} <ChevronDown size={15} aria-hidden="true"/></button>
            </div>
            <div id={`${id}-${item.id}-details`} className={styles.connectionExpanded} role="region" aria-labelledby={`${id}-${item.id}-title`} hidden={!detailsOpen}>
              <span className={styles.connectionStatus} data-state={item.status}>{ownership && item.viewer === 'candidate' && item.status === 'pending_owner_authorization' ? 'Awaiting your acceptance' : !ownership && item.viewer === 'candidate' && item.status === 'pending_tenant_acceptance' ? 'Awaiting your confirmation' : CONNECTION_LABELS[item.status]}</span>
            {data?.emailVerified&&item.review&&<dl className={styles.connectionDetails}>{Object.entries(item.review).filter(([key,value])=>!['tenancyRevision','rentTermsVersion','propertyName','unitNumber'].includes(key)&&value!==undefined&&value!==null&&value!=='').map(([key,value])=>{
              const label=({buildingName:'Building / society',category:'Property category',structure:'Property type',propertyType:'Property type',configuration:'Configuration',locality:'Locality',city:'City',district:'District',tenantName:'Tenant',requestDate:'Requested',requestStatus:'Request status',address:'Property address',monthlyRent:'Contractual monthly rent',securityDeposit:'Security deposit',paymentDueDate:'Rent due day',agreementStartDate:'Agreement starts',agreementEndDate:'Agreement ends'} as Record<string,string>)[key];
              if(!label||key==='buildingName'&&value===item.review?.propertyName)return null;
              const display=['monthlyRent','securityDeposit'].includes(key)?new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(value)):['agreementStartDate','agreementEndDate'].includes(key)?formatDisplayDate(value,{},''):String(value);
              return display?<div key={key}><dt>{label}</dt><dd>{display}</dd></div>:null;
            })}</dl>}
            {item.acceptanceReady!==true&&(item.reviewNotice||item.status==='pending_admin_verification')&&<p className={styles.connectionNotice} role="status">{ownership&&item.status==='pending_admin_verification'?'Ownership evidence is awaiting administrator review.':item.reviewNotice} <Link to="/support">Contact support</Link></p>}
            {!ownership && item.viewer === 'candidate' && item.status==='pending_owner_authorization' && <p>Your acceptance is recorded. Waiting for owner approval.</p>}
            {item.viewer === 'owner' && item.canAuthorizeInvitation && <p>This request needs your authorization before an invitation email can be sent.</p>}
            <div className={styles.connectionActions}>
              <button type="button" className={styles.connectionReject} disabled={disabled} onClick={() => void act('reject', item)}><X size={14} aria-hidden="true"/> Reject</button>
              {item.adminIntake&&item.viewer==='candidate'&&!item.accepted&&<button type="button" className={ownership?styles.connectionSecondary:styles.connectionPrimary} disabled={disabled||!detailsOpen||!data?.emailVerified||item.acceptanceReady!==true} onClick={()=>void act('accept_admin_invitation',item)}>Accept {ownership?'Ownership':'Tenancy'}</button>}{canAcceptOwner&&<button type="button" className={styles.connectionPrimary} disabled={disabled||!!reauthConnection||!detailsOpen||!data?.emailVerified||item.acceptanceReady!==true} title={!detailsOpen?'View the connection details before accepting':!data?.emailVerified?'Verify your account email before accepting':item.acceptanceReady!==true?item.reviewNotice:undefined} onClick={()=>void act('accept_owner_connection',item)}><Check size={15} aria-hidden="true"/> Accept Owner Connection</button>}{canRequest && <button type="button" className={styles.connectionSecondary} disabled={disabled} onClick={() => void act('request_owner_verification', item)}><ShieldCheck size={15} aria-hidden="true"/> Request Ownership Verification</button>}
              {canAccept && <button type="button" className={styles.connectionPrimary} disabled={disabled || !detailsOpen || !data?.emailVerified || item.acceptanceReady!==true} title={!detailsOpen ? 'Review the invitation before accepting' : undefined} onClick={() => void act('confirm_tenancy', item)}><Check size={15} aria-hidden="true"/> Accept Tenancy</button>}
              {item.viewer === 'owner' && item.canAuthorizeInvitation && <button type="button" className={styles.connectionSecondary} disabled={disabled || !detailsOpen} onClick={() => void act('authorize_tenancy_invitation', item)}><MailCheck size={15} aria-hidden="true"/> Authorize &amp; Send Invitation</button>}
              {canApprove && <button type="button" className={styles.connectionSecondary} disabled={disabled || !detailsOpen || item.acceptanceReady!==true} onClick={() => void act('approve_tenancy', item)}><Check size={15} aria-hidden="true"/> Approve Tenant Connection</button>}

            </div>
            {reauthConnection?.id===item.id&&user&&<RecentSignInPrompt user={user} connection={item} signOut={signOut} onCancel={()=>setReauthConnection(null)} onVerified={async()=>{setReauthConnection(null);await act('accept_owner_connection',item,true);}}/>}
            {item.expiresAt && <p className={styles.connectionExpiry}><Clock3 size={14} aria-hidden="true"/> Expires <time dateTime={item.expiresAt}>{formatDisplayDate(item.expiresAt)}</time></p>}
            </div>
          </div>
        </article>;
      })}
    </div>
    {!!history.length && <details className={styles.connectionHistory} open={targetHistory||undefined}><summary>Rejected / Expired <span>{history.length}</span></summary>{history.map(item => <div key={item.id} data-connection-target={item.id.slice(0,16)} tabIndex={-1}><span>{item.relationship === 'owner' ? 'Ownership request' : 'Tenant connection request'} - {item.reference}</span><span>{CONNECTION_LABELS[item.status]}</span></div>)}</details>}
    {targetNotice&&<p className={styles.connectionFeedback} role="status">{targetNotice}</p>}
    {failure && <p className={styles.connectionError} role="alert">{failure}</p>}
    {feedback && <p className={styles.connectionFeedback} role="status">{feedback}</p>}
  </section>;
}
