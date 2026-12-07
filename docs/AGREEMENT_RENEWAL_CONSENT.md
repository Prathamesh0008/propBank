# Agreement renewal consent audit and implementation

## Before

Manage Properties opens the protected `/renew-agreement/[propertyId]` route. AgreementWorkflow previously rendered editable terms immediately. Tenant proposals use `/api/agreements/request-renewal`; Owner/Admin proposals and final approval use `/api/agreements/renew`. Proposals do not immediately change active contractual terms: existing Owner/Admin approval installs them, snapshots prior agreements/rent schedules and synchronizes canonical tenancy records. Inventory proposals retain separate tenant acknowledgement. Termination has independent existing request, notice and finalization behavior.

There was no preliminary counterpart-consent gate. Payment due day was classified as a date control because `paymentDueDate` contains `Date`, despite its canonical schema being a string day number from 1 to 31. Rent schedules were already correctly nested inside `terms` and retain that contract.

## After

The same property `agreementRequest` and `agreementHistory` carry additive consent metadata. No new collection, route, index, migration or automatic account/relationship change is introduced.

| Existing request status | Phase / consent | Allowed action |
| --- | --- | --- |
| No live renewal request | None | Confirm and request renewal |
| pending | consent / pending | Exact counterpart accepts or rejects |
| pending | preparation / accepted | Authorized Owner/Tenant prepares existing renewal terms |
| pending | proposal / accepted | Existing separate Owner/Admin final approval or rejection |
| completed | proposal / accepted | Updated agreement and retained history |
| rejected / cancelled | Terminal | No reuse as authorization; new consent requires an explicit new request |

Consent is permission to prepare terms, never approval of the final rent or contract. Proposed terms remain immutable during final approval. Existing Owner/Admin final-approval permissions remain; this change does not invent an additional final tenant-signature workflow. Inventory acknowledgement and agreement snapshots remain separate.

The request binds property, canonical tenancy ID, Owner UID, Tenant UID, initiator, exact counterpart, current rent/tenancy revisions and a server-side fingerprint of current property/canonical agreement terms. Creation and decisions use Firestore transactions. Each consent expires after 14 days; malformed/expired expiry fails closed. Current agreement expiry alone does not prohibit renewal under the existing eligibility policy. Termination, party changes or contractual/version changes invalidate prior consent. Duplicate requests/decisions return the existing result without staging duplicate notices. Conflicting decisions cannot both win.

Legacy pending terms are preserved under their original request ID. An explicit consent request adds the missing gate, retaining prior request/proposer details in history. Accepted legacy terms still require existing final approval. Historical records without a confirmed canonical tenancy are not automatically linked or migrated.

## Multiple tenants and safety boundary

The existing finalizer changes property-wide rental terms and all active embedded/canonical tenant contracts. It cannot safely apply independent contracts or obtain joint-party consent through a single counterpart. This implementation requires an exact canonical tenancy and fails closed for multiple active tenant parties, instead of selecting the first tenant or silently changing other contracts. The page exposes tenancy context and an administrative-review explanation. Tenancy-specific/multi-party finalization requires separately designed support; existing records are never combined or rewritten to bypass this boundary.

## Notifications and UI

Existing stageUserEvent, stageAdminLifecycle, durable email_deliveries, branded renderer, verified Firebase recipient resolution and retry machinery are reused. Request creation targets the counterpart; consent acceptance/rejection targets the initiator. Admin receives distinct request/accept/reject, proposal and finalization events. Renewal links use `/renew-agreement/P?request=opaque-request-id`; these are navigation identifiers, never authentication or approval tokens. Opening a stale URL cannot approve another request. No sensitive terms are placed in URLs. Renewal participant mail requires the actual verified Firebase email, not an arbitrary profile alias.

Before consent the page shows agreement context, Request Renewal or recipient decisions; editable terms and inventory preparation are hidden. Accepted preparation reuses the existing fields/schedule editor. Due day is a number input with min 1, max 31 and step 1; numeric legacy zero deposit is retained during prefill. Background refresh does not reset draft fields for an unchanged request/phase. Existing termination and Documents routes remain available.

## Verification boundary

Use isolated in-memory Firebase, Auth, storage and email fixtures only. Tests exercise both initiation directions, decisions, direct API bypass, canonical/stale binding, concurrency, immutable proposals, snapshots, payment preservation, inventory, notices, expiry, legacy adoption, rollback, provider failure, deep links and due-day UI. Actual browser/mobile rendering, live Firebase persistence and real delivery remain unverified. No production requests, writes, emails, migrations, commit, push or deployment are part of this task.

## Runtime projection correction

A route-to-route fixture reproduced HTTP 409 before any request/outbox write when the stored tenancy revision was nonzero: the authorized property response omitted `tenancyRevision`, so the client submitted zero. Authorized responses now retain that revision; public responses still exclude it. Genuine mismatches retain transaction-time rejection with `AGREEMENT_REVISION_CONFLICT`. On a consent conflict, the page refreshes its snapshot for deliberate review/retry without repeating the write or resetting unchanged-phase drafts. Live property state and inbox delivery were not inspected or mutated.
