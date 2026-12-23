# Monthly tenant rent declarations

Manage Property has one Tenant **Mark as Paid** action and a **Payment History**
menu dialog. The protected old `/property/[id]/payments` URL redirects to that
dialog; it no longer exposes submission, approval, rejection or advance forms.

`GET /api/rent-payments` returns authorized tenancy-scoped state. An availability
request returns the current billing action; history uses a date-only `before`
cursor and bounded 12-month pages. Multiple authorized tenancies require explicit
selection. Owner/Admin history is read-only; current and former tenants can read
only their own canonical tenancy history. Pending relationships disable writes.

`POST /api/rent-payments` accepts only `action: report_paid`, property, canonical
tenancy, month and the opaque `expectedVersion` returned by GET. Transaction-time
checks reuse persisted Owner/Tenant acceptance, active accounts, canonical
agreement coverage and the authoritative ledger balance. The due date is the
contractual resolver's date. Its first reminder date is exactly seven date-only
days earlier. There is no dependency on an email being sent successfully.

For example, a 1 January bill opens on 25 December, provided the tenancy has
already commenced and approved agreement coverage is known. This is the regular
reminder window, not an unrestricted advance-payment facility. Future bills
outside that window are rejected. Older eligible outstanding bills are selectable
inside Payment History; new months remain independent.

Declarations are immutable documents at:

`tenants/{canonicalTenancyId}/rent_payment_reports/{YYYY-MM}`

They contain property/tenancy/actor/Owner references, reporting time, contractual
amount and then-outstanding amount in paise, due date and the applicable terms
snapshot. Deterministic month IDs plus Firestore transactions make repeated or
concurrent reports idempotent. No migration, new index or client Firestore write
permission is required. No ledger amount, payment claim or historical document
is rewritten. A report is a Tenant declaration, never verified bank settlement.

Old claim POST actions and all approval/rejection PATCH actions return HTTP 410
after authentication. Unsent legacy approval-request intents/emails are cancelled through the existing
outbox states; already delivered notices remain. Old claims stay unchanged in history, with Pending,
Rejected and Previously Approved labels. Explicitly scoped ledger records remain
authoritative; ambiguous shared legacy amounts are not attributed or declared.
Previously recorded partial amounts remain visible and receive no extra credit.

The declaration and deterministic informational Owner/Admin notification intents
commit together. Owner notification requires no approval action. Existing verified
email and durable outbox rules remain; in-app visibility does not require email.

Canonical reminder generation reads the exact tenancy/month declaration inside
its transaction. Queued canonical and legacy rent emails recheck it before
provider handoff. The -7, -1, 0, +1, +3, +7 milestones, retries, leases and delivery
keys are unchanged. Pending/rejected old claims do not suppress reminders; unrelated
months and agreement-expiry notices remain independent. Sent notifications are
retained. A provider-accepted email cannot be recalled, and a small unavoidable
check-to-send race remains; no transaction is held across a provider call.

If rent terms, balances or relationship identities change, an old declaration is
not rewritten or blindly reused. The changed bill requires authorized review;
matching no longer suppresses reminders. Existing authorized ledger correction
procedures remain available. No new administrative financial action is granted.

Manual acceptance still needs Tenant card/dialog interaction on desktop/mobile,
historical and multi-tenancy selection, and approved notification delivery. Tests
must use isolated fixtures; do not perform live financial writes, uploads, email
sends, Cron runs or database migrations for verification.

Deployed Firestore rules were inspected read-only on 22 December 2026 in
`propbank-production-new1`: ruleset `ff608f0b-fb34-4344-854b-f797bba940c0`
denies all client reads and writes through `match /{document=**}`. This covers
the declaration subcollection. Application creation uses the authorized server
transaction/Admin SDK only. No security rules were changed or deployed.
