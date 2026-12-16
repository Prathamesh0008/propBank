"use client";
import {usePropertySections,propertySections} from '@/hooks/usePropertySections';
import {hubMoney,hubLabel,hubEventLabel} from '@/lib/property-hub-presentation';
import {hasEligibleAgreement} from '@/lib/agreement-eligibility';
import {useEmailTarget} from '@/hooks/useEmailTarget';
import {formatPropertyAddress} from '@/lib/property-address';
import {formatDisplayDate, formatDisplayMonth, formatDisplayDateTime} from '@/lib/date-format';

import PendingConnections from "./PendingConnections";
import hubStyles from "./PropertyHub.module.css";
import { OwnerVerificationStatus } from "@/features/admin/OwnerVerification";
import { useState,type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useParams,useSearchParams, Link } from "@/lib/navigation";
import { workflowRequest } from "@/lib/client-workflows";
import {
  todayIST,
  dueDate,
  maintenanceLabel,
  type ProductRecord,
} from "@/lib/property-product";
import { Button } from "@/ui/button";
import { Input } from "@/ui/input";
import { Badge } from "@/ui/badge";
import { ServiceRequestHistory } from "@/features/services/ServiceRequestWorkflow";
import NegotiationPanel from "@/features/negotiations/NegotiationPanel";
import AmountInWords from "@/components/AmountInWords";
import { SUPPORTING_DOCUMENT_TYPES } from "@/lib/supporting-documents";

export interface HubResponse {
  hubs: ProductRecord[];
  actions: ProductRecord[];
  metrics: Record<string, number>;
  pipeline: ProductRecord[];
  truncated: boolean;nextCursor?:string|null;activityPages?:Record<string,string|null>;activityPageActive?:boolean;negotiationPages?:Record<string,string|null>;
}
export function AdminCreatePropertyAction({children,className}:{children:ReactNode;className?:string}){const {profileRole}=useAuth();return profileRole==='admin'?<Button asChild className={className}><Link to="/admin/add-property">Add Property</Link></Button>:<>{children}</>;}

export function useProductHub(propertyId?: string, billingMonth?: string,cursor='',tenancyId='') {
  const [params]=useSearchParams(),activityCollection=params.get('activityCollection')||'',activityCursor=params.get('activityCursor')||'',negotiationRole=params.get('negotiationRole')||'',negotiationCursor=params.get('negotiationCursor')||'';
  const { user, loading } = useAuth();
  return useQuery({
    queryKey: ["productHub", user?.uid, propertyId || "portfolio", billingMonth||"",cursor,tenancyId,activityCollection,activityCursor,negotiationRole,negotiationCursor],
    queryFn: () =>
      workflowRequest<HubResponse>(
        `property-hub${propertyId ? "?propertyId=" + encodeURIComponent(propertyId)+(billingMonth?"&billingMonth="+encodeURIComponent(billingMonth):"")+(tenancyId?"&tenancyId="+encodeURIComponent(tenancyId):"") : "?cursor="+encodeURIComponent(cursor)+"&negotiationRole="+encodeURIComponent(negotiationRole)+"&negotiationCursor="+encodeURIComponent(negotiationCursor)}${propertyId?"&activityCollection="+encodeURIComponent(activityCollection)+"&activityCursor="+encodeURIComponent(activityCursor):""}`,
      ),
    enabled: !!user && !loading,
    staleTime: 60_000,
    retry: false,
  });
}
function CompactActions({
  actions,
  propertyTitles = false,
}: {
  actions: ProductRecord[];
  propertyTitles?: boolean;
}) {
  if (!actions.length) return null;
  return (
    <details className={hubStyles.compactDisclosure}>
      <summary>
        <span>
          <strong>Actions required</strong>
          <span className={hubStyles.summaryText}>
            {actions.length} pending
          </span>
        </span>
        <span className={hubStyles.expandLabel}>View details</span>
      </summary>
      <div className={hubStyles.actionList}>
        {actions.map((action, index) => (
          <Link
            className="break-words"
            key={`${action.path}-${index}`}
            to={action.path}
          >
            {propertyTitles && action.propertyTitle ? (
              <strong>{action.propertyTitle}: </strong>
            ) : null}
            {action.label}
          </Link>
        ))}
      </div>
    </details>
  );
}
export function ProductDashboard({ admin = false }: { admin?: boolean }) {
  const [cursor,setCursor]=useState(''),[pages,setPages]=useState<string[]>([]);const query = useProductHub(undefined,undefined,cursor);
  useEmailTarget('','',['assigned-offers'],!!query.data);
  const pending = !admin ? <PendingConnections /> : null;
  if (query.isLoading)
    return (
      <>
        {pending}
        <p className={hubStyles.feedbackBar} role="status">
          Loading property actions…
        </p>
      </>
    );
  if (query.error)
    return (
      <>
        {pending}
        <div
          className={`${hubStyles.feedbackBar} ${hubStyles.errorBar}`}
          role="alert"
        >
          <span>Could not load property actions.</span>
          <Button size="sm" variant="outline" onClick={() => query.refetch()}>
            Retry
          </Button>
        </div>
      </>
    );
  const data = query.data;
  if (!data) return <>{pending}</>;
  if (!admin) return (
    <div className={hubStyles.actionStrip} aria-label="Portfolio actions">{Object.entries(data.negotiationPages||{}).filter(([,next])=>next).map(([role,next])=><Link key={role} to={`/manage-property?negotiationRole=${role}&negotiationCursor=${encodeURIComponent(next!)}`}>Next {role==='brokerUID'?'assigned offer':'customer offer'} page </Link>)}
      {!!data.actions.length && <section className={hubStyles.compactAttention} aria-label="Actions required">
        <CompactActions actions={data.actions} propertyTitles />
        {data.actions.some((a) => ["broker", "customer"].includes(a.role)) && (
          <details className={hubStyles.compactDisclosure} id="assigned-offers">
            <summary><span><strong>Assigned negotiations</strong><span className={hubStyles.summaryText}>Review offers and customer activity</span></span><span className={hubStyles.expandLabel}>View details</span></summary>
            <NegotiationPanel />
          </details>
        )}
      </section>}
      {(data.nextCursor||pages.length>0)&&<p>Portfolio page <Button variant="outline" disabled={!pages.length} onClick={()=>{setCursor(pages.at(-1)||'');setPages(old=>old.slice(0,-1));}}>Previous</Button><Button variant="outline" disabled={!data.nextCursor} onClick={()=>{setPages(old=>[...old,cursor]);setCursor(data.nextCursor!);}}>Next property page</Button></p>}{pending}
    </div>
  );
  return (
    <>
      {pending}
      {(data.nextCursor||pages.length>0)&&<p>Portfolio page <Button variant="outline" disabled={!pages.length} onClick={()=>{setCursor(pages.at(-1)||'');setPages(old=>old.slice(0,-1));}}>Previous</Button><Button variant="outline" disabled={!data.nextCursor} onClick={()=>{setPages(old=>[...old,cursor]);setCursor(data.nextCursor!);}}>Next property page</Button></p>}<section className={hubStyles.dashboard}>
        <div className={hubStyles.dashboardHeading}>
          <h2>{admin ? "Portfolio operations" : "Property activity"}</h2>
          <span>
            {data.hubs.length}{" "}
            {data.hubs.length === 1 ? "property" : "properties"}
          </span>
        </div>
        {data.truncated && (
          <p className={hubStyles.notice}>
            Showing the first 250 authorized properties; totals cover this
            subset.
          </p>
        )}
        {admin && (
          <details className={hubStyles.compactDisclosure}>
            <summary>
              <span>
                <strong>Portfolio status</strong>
                <span className={hubStyles.summaryText}>
                  {Object.values(data.metrics).reduce(
                    (total, value) => total + value,
                    0,
                  )}{" "}
                  tracked states
                </span>
              </span>
              <span className={hubStyles.expandLabel}>View metrics</span>
            </summary>
            <div className={hubStyles.metrics}>
              {Object.entries(data.metrics).map(([key, value]) => (
                <div className={hubStyles.metric} key={key}>
                  <span>{key.replace(/([A-Z])/g, " $1")}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          </details>
        )}
        <CompactActions actions={data.actions} propertyTitles />
        <details className={hubStyles.compactDisclosure}>
          <summary>
            <span>
              <strong>Property hubs and current states</strong>
              <span className={hubStyles.summaryText}>
                {data.hubs.length} available
              </span>
            </span>
            <span className={hubStyles.expandLabel}>View details</span>
          </summary>
          <ul className={hubStyles.hubList}>
            {data.hubs.map((h) => (
              <li key={h.property.id}>
                <Link to={`/manage-property/${h.property.id}`}>
                  {h.property.title} · {h.property.id}
                </Link>
                <span>{h.statuses.join(" · ")}</span>
              </li>
            ))}
          </ul>
        </details>
        {!admin &&
          data.actions.some((a) => ["broker", "customer"].includes(a.role)) && (
            <section id="assigned-offers">
              <h3 className="font-semibold">
                Your assigned / customer negotiations
              </h3>
              <NegotiationPanel />
            </section>
          )}
        {admin && data.pipeline.length > 0 && (
          <details className={hubStyles.compactDisclosure}>
            <summary>
              <span>
                <strong>Inquiry / customer progression</strong>
                <span className={hubStyles.summaryText}>
                  {data.pipeline.length} tracked
                </span>
              </span>
              <span className={hubStyles.expandLabel}>View details</span>
            </summary>
            <div className={hubStyles.pipeline}>
              <p>
                Stages use recorded responses and visits/offers linked by
                property and user UID. Unlinked inquiries remain separate.
              </p>
              {data.pipeline.map((item) => (
                <p className="break-words" key={item.id}>
                  {item.name || item.title || "Inquiry"} · {item.stage}{" "}
                  {item.propertyId && (
                    <Link to={`/manage-property/${item.propertyId}`}>
                      Property
                    </Link>
                  )}
                </p>
              ))}
            </div>
          </details>
        )}
      </section>
    </>
  );
}
function Checklist({ items }: { items: Array<[string, boolean|null, string]> }) {
  return (
    <ul className="space-y-2">
      {items.map(([label, done, path]) => (
        <li key={label}>
          <Link className="underline" to={path}>
            {done===null?"Unknown (more activity pages)":done ? "✓ Recorded" : "○ Not recorded"} — {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
export default function PropertyHub() {
  const { propertyId } = useParams<{ propertyId: string }>(),
    { user } = useAuth();
  const [billingMonth,setBillingMonth]=useState("");
  const [ledgerTenancy, setLedgerTenancy] = useState('');
  const query = useProductHub(propertyId,billingMonth||undefined,'',ledgerTenancy);
  const sections=usePropertySections(propertyId,!!query.data);
  const [failure, setFailure] = useState(""),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false),
    [ledgerAmount, setLedgerAmount] = useState<string | null>(null),
    [ledgerPaymentStatus, setLedgerPaymentStatus] = useState<string | null>(null);
  if (query.isLoading)
    return (
      <main className="p-6" role="status">
        Loading Property 360…
      </main>
    );
  if (query.error || !query.data?.hubs.some(item=>item.property.id===propertyId))
    return (
      <main className="p-6">
        <p role="alert">Property unavailable or access not permitted.</p>
        <Link to="/manage-property">Back to properties</Link>
      </main>
    );
  const h = query.data.hubs.find(item=>item.property.id===propertyId)!,
    p = h.property;
  const currentTenants=h.tenants.filter((tenant:ProductRecord)=>tenant.isActive===true);
  const rentContext=currentTenants.length===1?currentTenants[0]:undefined;
  const agreementEligible=hasEligibleAgreement(p);
  const supportingDocuments = h.documents.filter((document: ProductRecord) =>
    Object.hasOwn(SUPPORTING_DOCUMENT_TYPES, String(document.documentType)),
  );
  async function save(event: React.FormEvent<HTMLFormElement>, action: string) {
    event.preventDefault();
    setFailure("");
    setFeedback("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    try {
      await workflowRequest(
        "property-hub",
        action === "internal_note"
          ? { propertyId, action, note: form.get("note") }
          : {
              propertyId,
              action,
              version: h.ledgerVersion,
              month: form.get("month"),
              expectedRent: Number(form.get("expectedRent")),
              dueDate: form.get("dueDate"),
              status: form.get("status"),
              ...(ledgerTenancy?{tenancyId:ledgerTenancy}:{}),
              ...(form.get("status")==='partial'?{amountPaid:Number(form.get("amountPaid"))}:{}),
              receiptId: form.get("receiptId") || "",
              notes: form.get("notes") || "",
            },
        "PATCH",
      );
      setFeedback("Tracking saved.");
      await query.refetch();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Could not save.");
      await query.refetch();
    } finally {
      setBusy(false);
    }
  }
  const month = billingMonth || h.rentMonth,
    current = h.ledger.find((r: ProductRecord) => r.month === month && (ledgerTenancy?r.tenancyId===ledgerTenancy:!r.tenancyId)) || {};
  const paymentStatus=ledgerPaymentStatus??current.status??'due';
  const ledgerTenancies:ProductRecord[]=h.ledgerTenancies||[];
  const displayedLedgerAmount =
    ledgerAmount === null
      ? String(current.expectedRent ?? h.rentSuggestion?.amount ?? "")
      : ledgerAmount;
  return (
    <main ref={sections.root} className={`${hubStyles.hub} mx-auto max-w-6xl px-4 py-8 space-y-7`}>
      <Link className="underline" to="/manage-property">
        Back to properties
      </Link>
      <header className={hubStyles.propertyHeader}>
        <p className={hubStyles.eyebrow}>PROPERTY 360</p>
        <div className={hubStyles.headerLine}><h1>{p.buildingName||p.title||'Property'}{p.unitNumber?<span> / {p.unitNumber}</span>:null}</h1><Button asChild variant="outline"><Link to={`/property/${p.id}`}>View Property</Link></Button></div>
        <p className={hubStyles.address}>{formatPropertyAddress(p)||'Address not recorded'}</p>
        <div className={hubStyles.badges}><Badge>{h.occupancyStatus||hubLabel(p.rentalStatus)}</Badge>{p.listingType&&<span>Listing: {(p.isSold?'Sold':p.isActive===false||p.status==='inactive'?'Archived':({rent:'For rent',sell:'For sale',pre_leased:'Pre-leased sale',manage:'To manage',sell_rent:'Sale or rent'} as Record<string,string>)[p.listingType]||hubLabel(p.listingType))}</span>}{h.statuses.filter((status:string)=>!['Available','Rented','Vacant','For Sale','To Manage','Pre-Leased','Sold','Archived','Activity history incomplete'].includes(status)).map((status:string)=><span key={status}>{hubLabel(status)}</span>)}</div>
        {p.createdAs === "tenant" && (
          <OwnerVerificationStatus
            status={p.ownershipVerification}
            reason={p.ownershipVerificationReason}
          />
        )}
        {p.createdAs === "tenant" && (!p.ownershipVerification || p.ownershipVerification === "pending") && (
          <div className="space-y-2">
            <p>Tenant-supplied owner details await verification; owner permissions are unchanged.</p>
            {supportingDocuments.length ? <p role="status">Documents submitted — Awaiting review</p> : h.role === "tenant" ? <Button asChild variant="outline" size="sm"><Link to={`/attach-documents/${p.id}?supporting=1`}>Upload Supporting Documents</Link></Button> : null}
          </div>
        )}
      </header>
      <nav ref={sections.nav} aria-label="Property sections" className={hubStyles.sectionNav}>
        {propertySections.map(section=><a key={section} href={`#${section}`} aria-current={sections.active===section?'location':undefined} onClick={event=>{if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;event.preventDefault();sections.navigate(section);}}>{({relationships:'Owner & Tenant',rent:'Rent Ledger',agreement:'Agreement',reports:'TDS & Receipts'} as Record<string,string>)[section]||hubLabel(section.replaceAll('-',' '))}</a>)}
      </nav>
      {failure && (
        <p role="alert" className="text-destructive">
          {failure}
        </p>
      )}
      {feedback && <p role="status">{feedback}</p>}
      <section
        data-hub-section tabIndex={-1} id="overview"
        className={`${hubStyles.hubSection} p-4 space-y-2`}
      >
        <h2 className="text-xl font-semibold">Overview</h2>
        <dl className={hubStyles.summaryGrid}><div><dt>Your relationship</dt><dd>{h.role==='admin'?'Administrator':hubLabel(h.role)}</dd></div>{rentContext?.effectiveMonthlyRent!==null&&rentContext?.effectiveMonthlyRent!==undefined&&<div><dt>Current contractual rent</dt><dd>{hubMoney(rentContext.effectiveMonthlyRent)} / month</dd></div>}{p.agreementEndDate&&<div><dt>Agreement ends</dt><dd>{formatDisplayDate(p.agreementEndDate)}</dd></div>}<div><dt>Agreement</dt><dd>{hubLabel(p.agreementStatus)}</dd></div></dl>
        {(h.role==='owner'||h.role==='admin')&&<Link to={`/edit-property/${p.id}`}>Edit Property</Link>}
        {query.data.truncated&&<p role="status">Some history is on other pages. Use the links below to see more.</p>}
        {h.documentsRestricted&&<p>Private lease evidence is available only to the owner and authorized administrators.</p>}

        {query.data.activityPageActive&&<Link to={`/manage-property/${propertyId}`}>First activity pages </Link>}
        {Object.entries(query.data.activityPages||{}).filter(([,next])=>next).map(([collection,next])=><Link key={collection} to={`/manage-property/${propertyId}?activityCollection=${encodeURIComponent(collection)}&activityCursor=${encodeURIComponent(next!)}`}>Next {collection.replaceAll('_',' ')} page </Link>)}
        <CompactActions actions={query.data.actions} />
      </section>
      <div id="pending-connections" data-hub-section tabIndex={-1}><PendingConnections propertyId={p.id}/></div>
      <section
        data-hub-section tabIndex={-1} id="relationships"
        className={`${hubStyles.hubSection} p-4 space-y-2`}
      >
        <h2 className="text-xl font-semibold">Owner / Tenant</h2>
        <p>Owner: {p.ownerName || "Ownership confirmation pending"}</p>
        {p.reportedOwner && (
          <details>
            <summary>Tenant-supplied owner details</summary>
            {Object.entries(p.reportedOwner).map(([key, value]) => (
              <p className="break-words" key={key}>
                {hubLabel(key.replace(/([A-Z])/g,' $1'))}: {String(value)}
              </p>
            ))}
          </details>
        )}
        {h.tenants.map((t: ProductRecord, index: number) => (
          <div key={t.id || index}><p>
            {t.firstName} {t.lastName} · {hubLabel(t.lifecycle)} ·{" "}
            {t.linked ? "Linked account" : "Account not linked"}
          </p>{(h.tenants.length>1||!t.isActive)&&<p className={hubStyles.muted}>Contractual rent for this billing period: {hubMoney(t.effectiveMonthlyRent)}</p>}</div>
        ))}
        {(h.role === "owner" || h.role === "admin") && (
          <Link className="underline" to={`/add-tenant/${p.id}`}>
            Manage Tenancy
          </Link>
        )}
      </section>
      <section data-hub-section tabIndex={-1} id="rent" className={`${hubStyles.hubSection} p-4 space-y-4`}>
        <h2 className="text-xl font-semibold">Rent ledger</h2>
        <p className={hubStyles.muted}>Payment status is recorded by the Owner or Admin. A receipt alone does not confirm payment.</p>
        {h.ledger.length ? (
          h.ledger.map((r: ProductRecord) => (
            <article className="border rounded p-3 break-words" key={`${r.tenancyId||'shared'}:${r.month}`}>
              <strong>
                {formatDisplayMonth(r.month)} · {hubLabel(r.displayStatus)}
              </strong>
              {r.tenancyId&&<p>{ledgerTenancies.find(t=>t.id===r.tenancyId)?.name||'Your tenancy'}</p>}
              {r.ledgerSource==='shared'&&ledgerTenancies.length>1&&<p>Shared legacy record — tenancy not assigned.</p>}
              <p>
                Expected rent: {hubMoney(r.expectedRent)} · Due: {formatDisplayDate(r.dueDate)}
              </p>
              {typeof r.amountPaid==='number'&&<p>Recorded payment: {hubMoney(r.amountPaid)}{typeof r.outstandingBalance==='number'&&<> · Outstanding: {hubMoney(r.outstandingBalance)}</>}</p>}
              {r.derived&&<p className={hubStyles.muted}>Scheduled rent; no payment recorded.</p>}
              {r.notes&&!r.derived&&<p>{r.notes}</p>}
              {r.receiptId &&
                h.documents.find(
                  (d: ProductRecord) => d.id === r.receiptId,
                ) && (
                  <a
                    className="underline"
                    href={
                      h.documents.find(
                        (d: ProductRecord) => d.id === r.receiptId,
                      ).fileUrl
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open receipt
                  </a>
                )}
            </article>
          ))
        ) : (
          <p>{h.role==='tenant'?'No tenancy-specific rent records are available.':'No rent months recorded. Add supplied terms to track a month.'}</p>
        )}
        {(h.role === "owner" || h.role === "admin") && (
          <details className={hubStyles.ledgerForm}><summary>Add or Edit Rent Record</summary><form
            key={`${h.ledgerVersion}:${month}:${ledgerTenancy}`}
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => save(e, "rent_ledger")}
          >
            {ledgerTenancies.length>1&&<label>Tenancy<select required aria-label="Tenancy" className="border rounded h-10 w-full" value={ledgerTenancy} onChange={event=>{setLedgerTenancy(event.target.value);setLedgerAmount(null);setLedgerPaymentStatus(null);}}><option value="">Select tenancy</option>{ledgerTenancies.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
            {ledgerTenancies.length===1&&<label>Ledger<select aria-label="Ledger" className="border rounded h-10 w-full" value={ledgerTenancy} onChange={event=>{setLedgerTenancy(event.target.value);setLedgerAmount(null);setLedgerPaymentStatus(null);}}><option value="">Property ledger</option><option value={ledgerTenancies[0].id}>{ledgerTenancies[0].name}</option></select></label>}
            {h.ledgerTenanciesIncomplete&&<p role="alert">Tenancy list is incomplete. Contact an administrator before editing rent.</p>}
            <label>
              Rent month
              <Input
                required
                type="month"
                name="month"
                defaultValue={month}
                onChange={(event) => {setBillingMonth(event.target.value);setLedgerAmount(null);setLedgerPaymentStatus(null);}}
              />
            </label>
            <label>
              Expected rent
              <Input
                required
                type="number"
                min="0"
                step="0.01"
                name="expectedRent"
                value={displayedLedgerAmount}
                onChange={(event) => setLedgerAmount(event.target.value)}
              />
              <AmountInWords amount={displayedLedgerAmount} />
            </label>
            <label>
              Rent due date
              <Input
                required
                type="date"
                name="dueDate"
                defaultValue={
                  current.dueDate ||
                  h.rentSuggestion?.dueDate || ""
                }
              />
            </label>
            <label>
              Recorded payment status
              <select
                aria-label="Recorded payment status"
                className="border rounded h-10 w-full"
                name="status"
                value={paymentStatus}
                onChange={event=>setLedgerPaymentStatus(event.target.value)}
              >
                <option value="due">Due / Not recorded paid</option>
                <option value="partial">Partially Paid</option>
                <option value="paid">Paid — recorded by owner/admin</option>
              </select>
            </label>
            {paymentStatus==='partial'&&<label>Amount paid<Input required type="number" min="0.01" step="0.01" name="amountPaid" defaultValue={current.amountPaid??''} /></label>}
            <label>
              Receipt document
              <select
                aria-label="Receipt document"
                className="border rounded h-10 w-full"
                name="receiptId"
                defaultValue={current.receiptId || ""}
              >
                <option value="">No receipt attached</option>
                {h.documents
                  .filter(
                    (d: ProductRecord) => d.documentType === "payment_receipt",
                  )
                  .map((d: ProductRecord) => (
                    <option value={d.id} key={d.id}>
                      {d.documentName}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Rent notes
              <Input
                maxLength={1000}
                name="notes"
                defaultValue={current.derived ? "" : current.notes || ""}
              />
            </label>
            <Button disabled={busy||h.ledgerTenanciesIncomplete||(ledgerTenancies.length>1&&!ledgerTenancy)}>Save Rent Record</Button>
          </form></details>
        )}
      </section>
      <section
        data-hub-section tabIndex={-1} id="agreement"
        className={`${hubStyles.hubSection} p-4 space-y-3`}
      >
        <h2 className="text-xl font-semibold">
          Agreement
        </h2>
        <p>
          {formatDisplayDate(p.agreementStartDate, {}, "Start not recorded")} →{" "}
          {formatDisplayDate(p.agreementEndDate, {}, "End not recorded")} ·{" "}
          {hubLabel(p.agreementStatus)}
        </p>
        {agreementEligible?<div className={hubStyles.inlineActions}><Link to={`/renew-agreement/${p.id}`}>Renew Agreement</Link><Link to={`/terminate-agreement/${p.id}`}>Notice / Termination</Link></div>:<p className={hubStyles.muted}>No eligible active agreement. Contact Admin if an agreement needs review.</p>}
        <details className={hubStyles.disclosure}><summary>Move-in & Move-out Details</summary><div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h3 className="font-semibold">Move-in progress</h3>
            <Checklist
              items={[
                ["Tenant assigned", h.moveIn.tenantAssigned, `#relationships`],
                [
                  "Agreement recorded",
                  h.moveIn.agreementRecorded,
                  `#agreement`,
                ],
                [
                  "Initial inspection",
                  h.moveIn.initialInspection,
                  `/inspection-report/${p.id}`,
                ],
                [
                  "Documents attached",
                  h.moveIn.documentsAttached,
                  `/attach-documents/${p.id}`,
                ],
                ["Active tenancy", h.moveIn.activeTenancy, "#relationships"],
              ]}
            />
          </div>
          <div>
            <h3 className="font-semibold">Move-out progress</h3>
            <Checklist
              items={[
                [
                  "Notice / Termination",
                  h.moveOut.notice,
                  `/terminate-agreement/${p.id}`,
                ],
                [
                  "Final inspection / Handover report",
                  h.moveOut.finalInspection,
                  `/inspection-report/${p.id}`,
                ],
                ["Tenancy closed", h.moveOut.closed, `#activity`],
              ]}
            />
            <p>
              Unresolved requests: {h.moveOut.pendingTasks??"Unknown (more activity pages)"}. Handover/legal or
              financial settlement is not inferred from a report.
            </p>
          </div>
        </div></details>
      </section>
      <section data-hub-section tabIndex={-1} id="documents" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">Documents</h2>
        <Link className="underline" to={`/attach-documents/${p.id}`}>
          Manage Documents
        </Link>
<p>{h.documentLibraryRequired?"Open Documents to see files shared with your tenancy.":`${h.documents.length} document(s) on this page`}</p>
        {supportingDocuments.length>0&&<p>{supportingDocuments.length} supporting document(s) available for verification review.</p>}
      </section>
      <section data-hub-section tabIndex={-1} id="maintenance" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">Maintenance</h2>
        <Link className="underline" to={`/request-services/${p.id}`}>
          Raise request
        </Link>
        <p className={hubStyles.muted}>{h.requests.filter((r:ProductRecord)=>!r.isArchived&&['pending','in_progress'].includes(r.status)).length} open request(s) on this page</p>
        <details className={hubStyles.disclosure}><summary>Request History</summary>
        <ServiceRequestHistory propertyId={p.id} admin={h.role === "admin"} /></details>
      </section>
      <section data-hub-section tabIndex={-1} id="inspection" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">Inspection</h2>
        <Link className="underline" to={`/inspection-report/${p.id}`}>
          Create or Review Inspection
        </Link>
        <p>{h.inspections.length} inspection(s) on this page</p>
      </section>
      <section data-hub-section tabIndex={-1} id="reports" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">TDS / Receipts</h2>

        <div className="flex flex-wrap gap-4">
          <Link
            className="underline"
            to={`/attach-documents/${p.id}?type=tds_report`}
          >
            TDS reports
          </Link>
          <Link
            className="underline"
            to={`/attach-documents/${p.id}?type=payment_receipt`}
          >
            Payment receipts
          </Link>
        </div>
      </section>
      <section data-hub-section tabIndex={-1} id="visits" className={`${hubStyles.hubSection} p-4 space-y-2`}>
        <h2 className="text-xl font-semibold">Visit history</h2>
        <Link className="underline" to={`/visit-planner?propertyId=${p.id}`}>
          Manage Visits
        </Link>
        {h.visits.length ? (
          <details className={hubStyles.disclosure} open={h.visits.some((v:ProductRecord)=>v.status==='scheduled'&&!v.isCompleted)}><summary>Visit Records ({h.visits.length})</summary>{[...h.visits].sort((a:ProductRecord,b:ProductRecord)=>Number(b.status==='scheduled'&&!b.isCompleted)-Number(a.status==='scheduled'&&!a.isCompleted)).map((v: ProductRecord) => (
            <article className="border rounded p-3" key={v.id}>
              <p className="break-words">
                {v.title} · {hubLabel(v.status)} · {formatDisplayDateTime(v.visitDate)}
              </p>
              {v.userId&&<details><summary>Record Details</summary><p>Participant reference: {v.userId}</p></details>}
              {v.status === "scheduled" &&
                (v.userId === user?.uid || h.role === "admin") && (
                  <div className="flex flex-wrap gap-2">
                    {["completed", "cancelled"].map((status) => (
                      <Button
                        disabled={busy}
                        key={status}
                        variant="outline"
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await workflowRequest(
                              `visits/${v.id}`,
                              { status },
                              "PUT",
                            );
                            await query.refetch();
                          } catch (error) {
                            setFailure(
                              error instanceof Error
                                ? error.message
                                : "Could not update visit",
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Mark {status}
                      </Button>
                    ))}
                  </div>
                )}
            </article>
          ))}</details>
        ) : (
          <p>No visits recorded for your permitted scope.</p>
        )}
      </section>
      <section data-hub-section tabIndex={-1} id="negotiation" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">Negotiation</h2>
        <details className={hubStyles.disclosure}><summary>Offers & Responses</summary><NegotiationPanel propertyId={p.id} admin={h.role === "admin"} /></details>
      </section>
      <section data-hub-section tabIndex={-1} id="activity" className={`${hubStyles.hubSection} p-4`}>
        <h2 className="text-xl font-semibold">Activity History</h2>

        {!h.history.length&&<p className={hubStyles.muted}>No activity recorded.</p>}
        <ol className={hubStyles.timeline}>
          {h.history.slice(0,5).map((e: ProductRecord, index: number) => (
            <li key={index} className="border-l-2 pl-3 break-words">
              <time>{formatDisplayDateTime(e.at)}</time>
              <p>{hubEventLabel(e.label)}</p>
              <small>
                {hubLabel(e.source)}
              </small>{e.actorUID&&<details><summary>Audit Details</summary><p>Actor reference: {e.actorUID}</p></details>}
            </li>
          ))}
        </ol>
        {h.history.length>5&&<details className={hubStyles.disclosure}><summary>Older Activity ({h.history.length-5})</summary><ol className={hubStyles.timeline}>{h.history.slice(5).map((event:ProductRecord,index:number)=><li key={index}><time>{formatDisplayDateTime(event.at)}</time><p>{hubEventLabel(event.label)}</p><small>{hubLabel(event.source)}</small>{event.actorUID&&<details><summary>Audit Details</summary><p>Actor reference: {event.actorUID}</p></details>}</li>)}</ol></details>}
      </section>
      {h.role === "admin" && (
        <section className="border rounded-lg p-4 space-y-3">
          <h2 className="text-xl font-semibold">Internal admin notes</h2>
          <p>
            Visible to administrators only. Service resolution comments remain
            shared with request participants.
          </p>
          {h.internalNotes.map((n: ProductRecord) => (
            <article className="break-words" key={n.id}>
              <p>{n.text} · {formatDisplayDateTime(n.at)}</p>
              {n.actorUID&&<details><summary>Audit Details</summary><p>Actor reference: {n.actorUID}</p></details>}
            </article>
          ))}
          <form onSubmit={(e) => save(e, "internal_note")}>
            <label>
              Internal note
              <Input name="note" required maxLength={2000} />
            </label>
            <Button disabled={busy}>Save internal note</Button>
          </form>
        </section>
      )}
    </main>
  );
}
