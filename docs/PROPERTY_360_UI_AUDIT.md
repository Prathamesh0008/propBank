# Property 360 presentation and data-scope audit

## Existing sections and retained behavior

| Section | Source and useful information | Actions retained | Presentation |
| --- | --- | --- | --- |
| Header / Overview | Authorized `property-hub` property projection, agreement context, resolved contractual rent | Property Details, Edit Property, attention items, activity-page links | Building/unit/address once; occupancy separated from listing; concise summaries |
| Pending Connections | Existing verified-recipient/owner `relationship-links` lanes | Existing accordion, authorization, Accept/Reject, refresh and expiry handling | Additive `contextPropertyId` server filter and isolated client cache key |
| Owner / Tenant | Existing property relationships; canonical current tenancy for rent resolution | Existing Manage Tenancy route and owner-verification information | Own tenancy only for Tenant viewers; Owner/Admin retain their permitted relationships; distinct tenancy rents retained |
| Rent | Existing ledger rows, recorded amounts/status, canonical rent suggestion, receipt binding | Existing versioned PATCH, month/amount/due date/status/receipt/notes | Mounted native disclosure; recorded payments remain separate from scheduled rent and receipts |
| Agreement / Move-in / Move-out | Existing agreement fields, inspection/document/milestone predicates | Existing renewal consent and termination routes, all milestone links | Summary plus expandable milestones; no inferred completion |
| Documents | Existing authorized document metadata and library completeness | Unified Documents, supporting evidence, TDS and receipt filters | One main Manage Documents action; page-scoped counts, truthful limited-library message |
| Maintenance | Existing property-scoped service history and pagination | Request service and existing service history/actions | Open-count summary with expandable history |
| Inspections | Existing authorized report page | Structured inspection creation and report history | Compact count and existing workflow link |
| TDS / Receipts | Existing supported document types | Filtered unified workspace links | No duplicate upload implementation |
| Visits | Existing scoped visits and recorded outcomes | Planner and unchanged permitted Completed/Cancelled actions | Scheduled items first; records in disclosure; participant IDs under Record Details |
| Negotiations | Existing property-bound NegotiationPanel | Existing offers and responses | Native disclosure; business component unchanged |
| Activity | Existing sorted timestamps and audit histories | Full loaded history and existing continuation links | Recent five events, older-event disclosure, human labels, actor references under Audit Details |
| Admin notes | Existing admin-only notes | Existing note submission | Actor references remain available in Audit Details |

## Confirmed source-level discrepancies

The property page mounted the account-wide Pending Connections component without a property filter. A valid invitation for another property could therefore appear below the selected property's header. The new server filter narrows the same authorized recipient lanes before preview construction; it does not grant access using a supplied property ID. The administrator-only `propertyId` lookup is unchanged. Existing bounded-query truncation messaging remains, including when a property-scoped result is empty but the account query is incomplete; no new index or unbounded scan is introduced.

The hub previously mapped every embedded tenancy into Tenant responses. It now retains only the viewer's existing authorized relationship in both the hub tenant list and property projection. Pending relationships and explicitly ended/mismatched canonical records cannot authorize this hub. Existing legacy permission fallback is retained when no canonical record is found; no records are linked or migrated.

A bounded canonical tenancy read on the selected-property page runs alongside the existing activity reads to distinguish occupied properties from listing availability. Missing/inconsistent evidence is labeled for review rather than rewritten. Existing rent-resolution functions remain unchanged.

## Navigation and verification boundary

All twelve section IDs remain. A single IntersectionObserver updates the active shortcut; ResizeObserver measures the existing sticky header and shortcut rail. Hash navigation, focus, reduced-motion preferences and mobile horizontal rail scrolling are preserved without continuous scroll polling. The rent disclosure does not unmount its form.

Verification uses isolated Firebase/Auth/storage/email fixtures, lightweight component trees and DOM stand-ins. CSS review covers narrow single-column forms and horizontally contained navigation; it is not a real-device visual pass. No production records, notifications or email deliveries are created. The unrelated landing-page Property360Showcase edit is preserved.
