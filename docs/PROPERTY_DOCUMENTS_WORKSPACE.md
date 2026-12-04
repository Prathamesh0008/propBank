# Property Documents workspace audit and compatibility notes

Audit date: 4 December 2026. Source inspection and isolated fixtures only; no production records or files accessed.

## Existing feature inventory

| Feature / frontend | Routes and endpoints | Records / storage | Permissions and workflow decision |
|---|---|---|---|
| AttachDocuments; PropertyHub; property action menus | `/attach-documents/[propertyId]`; POST `/api/documents`; GET `/api/documents/property/[propertyId]`; GET/PATCH/DELETE `/api/documents/[id]` | `documents`: id, propertyId, userId/userName, documentName/documentType, fileUrl, description, createdAt/updatedAt; admin status/comment/history and report fields | Existing property membership; pre-leased evidence restricted to Owner/Admin. Reused as the central workspace, keeping all existing URLs. |
| Tenant/Add/Edit/Admin intake supporting evidence | Existing property forms and `AdminIntakeDocuments`; POST `/api/upload/document` then POST `/api/documents` | Same documents collection: rental_agreement, rent_receipt, property_supporting_document | Existing upload-after-create retry, property ID, idempotency and separate ownership verification retained. Supporting limit: 5 files, 5 MiB each, 20 MiB total; PDF/JPEG/PNG/WebP. Optional sharing arguments added only for the workspace caller. |
| TDS and payment receipt records | Same workspace with `?type=tds_report` or `?type=payment_receipt` | documents plus financialYear, period, amount, receiptDate, submitted/verified/rejected, adminComment/statusHistory | Preserved optional report metadata and admin review. These are recorded amounts, not tax calculations or payment verification. |
| InspectionReport / InspectionReportList | `/inspection-report/[propertyId]`; GET `/api/inspection-reports/property/[propertyId]`; POST `/api/inspection-reports` | `inspection_reports`: reportType, report, keysDetails, otherDetails, uploader, property; possession/handover letter, condition image(s), electricity/MGL/internet meter and receipt fields | Reporting and idempotent submission remain standalone. Authorized files are read-only workspace entries linked to the original workflow. Individual 5 MiB / total 25 MiB; 8 condition images / 15 files under existing policy. |
| ServiceRequestWorkflow; LegalServices; OtherServices | `/request-services/[propertyId]`, `/legal-services/[propertyId]`, `/other-services/[propertyId]`; `/api/service-requests`, `/api/service-requests/[id]`, `/api/upload/service-request-image` | `service_requests.image/adminImage`; historical `admin_notifications.serviceImage/adminImage` | Owner/Admin or original requester access. Read-only attachment adapters; service decisions, legal processing, status changes and replies remain in their existing workflows. |
| Property ownership verification | OwnerVerification and PropertyHub supporting evidence; existing ownership verification APIs | Property ownership verification/audit fields and `relationship_links` reference existing document IDs | Ownership evidence review is not replaced with general file management. Admin review and approval remain separate. |
| Agreement renewal/termination | AgreementWorkflow; existing `/api/agreements/request-renewal`, `/request-termination`, `/renew`, `/terminate` | Property/tenant agreement snapshots and audit history; associated uploaded agreements stay in documents | Contractual state transitions, proposals, consent, dates and notifications unchanged. No invented agreement PDF or automatic conversion/migration. |
| Furnishing/agreement inventory export | AgreementInventoryPanel; `/api/tenants/[id]/inventory?format=html` and optional version | Existing tenant inventory/version records, generated HTML | Generated export remains in the authorized agreement workflow; not duplicated as a stored file. |
| Property tax, society maintenance and utility evidence | Existing general document/report types and service attachment flows; inspection utility receipt fields | Same documents/services/inspection records above | No separate tax-computation or dedicated property-tax/society-receipt schema was found. Existing evidence remains available; no guessed new record types. |
| Property/gallery media | Existing Add/Edit/Details gallery and image upload APIs | Property images/internalImages, `storage_objects` | Not relabeled as documents. Gallery interactions, public-cover rules and private media authorization retained. |

## Storage and delivery

Existing R2 integration is reused: private `managed/{mediaId}` objects, `storage_objects` metadata, property bindings, sanitized filenames and `/api/media/[id]` delivery. No R2 credentials or permanent private URLs are returned to browsers. File viewing/downloading checks authorization every request; responses remain private/no-store. Existing HttpOnly media sessions last 20 minutes and are checked for revocation/account changes. Historical references continue through `/api/media/legacy` without rewriting their stored URLs, keys or IDs.

The workspace preserves the previous browser upload limit of 5 MiB for images/PDF. Generic GIF uploads remain supported; supporting evidence retains its narrower formats. New scoped uploads additionally validate actual PDF signatures or decoded image format/dimensions before finalization. This is format validation, not an antivirus guarantee. Existing private upload intents and cleanup/reconciliation remain responsible for failed or abandoned objects. No cleanup jobs were invoked.

## Additive sharing metadata

New workspace uploads explicitly supply `sharingScope` (property, tenancy, private, admin) and, for tenancy sharing, a canonical `tenancyId`. These are optional metadata fields on existing documents, alongside server-derived uploaderRole. No new collection, index, migration or record rewrite is required. Legacy callers/records without these fields retain their established property membership/pre-leased-evidence rules; their prior intended sharing cannot safely be inferred or reclassified automatically.

| Scope | Owner | Tenant | Admin |
|---|---|---|---|
| Property | Current owner | Current confirmed member; canonical records checked when present | Yes |
| Tenancy | Current owner | Exact active, confirmed canonical tenancy and matching property projection only | Yes |
| Private | Only if uploader | Only if uploader and still an authorized current member | Yes |
| Admin | No | No | Yes |
| Legacy/unclassified | Existing policy | Existing active-membership policy | Existing policy |

No new historical access grant: ended/unlinked tenants lose new scoped document access. Legacy historical access follows the old membership policy. Pending relationships do not become active through documents. A different tenancy, wrong property, missing verification, inactive canonical record or alternate less-restricted file binding cannot unlock scoped files.

## Central workspace behavior

All Documents combines bounded pages of documents, inspection report entries (including reports without attachments), and authorized inspection/service attachments, with loaded-record search/category filters and continuation. Each source continues independently beyond its first 25 records. Cursors are property/account-bound. No total-completeness claim is made while more pages remain. The workspace offers existing previews, authenticated downloads, optional names (filename fallback), sharing controls, explicit upload state and error feedback. Workflow attachments are read-only; existing workflow routes remain functional. `?type=`, `?supporting=1` and legacy document URLs are retained. `?document=` opens the specific authorized document, including when not on the first page.

Rename/archive are uploader/Admin-only, recorded transactionally, with optional optimistic updatedAt checks. The central workspace archives rather than deleting original bytes, including legacy uploads. It does not overwrite signed agreements, reports, tax records or payment state. No replacement/version-storage workflow previously existed: upload a new document and retain/archive the predecessor rather than overwriting its object. Existing lower-level deletion/reconciliation remains compatible for authorized uploaders/Admin; owners cannot delete another uploader's record merely by owning the property.

## Notifications

Existing property-activity transactions stage `document.uploaded` / `admin.document.uploaded` only after valid file staging and atomically with final metadata/bindings. Scope determines eligible participant recipients: property scope targets authorized active members; tenancy scope targets Owner and that tenancy; private/Admin scope excludes other participants. Actor exclusion, current membership checks, verified recipients, admin eligibility, email_deliveries idempotency and retries remain in the existing infrastructure. Notifications carry name/category, property context and uploader context; no file bytes, permanent storage URLs or documents are embedded. Direct authenticated document links use the existing workspace. Reads/downloads do not stage notifications. Provider failure does not remove a saved document.

## Verification limits

All mutations, R2 operations and email delivery checks use isolated fixtures. Real browser/mobile rendering, real uploads, production file sessions and actual inbox delivery remain unverified. No production data/configuration changes, emails, Firebase deployment or file migrations were performed. Legacy unclassified sharing was not retroactively changed; reclassification would require a separate reviewed policy and authorization.


## Completed action-menu consolidation

Owned and rented property action menus each expose exactly one general **Documents** entry. Inspection Report, TDS Updation Report and the duplicate Upload Supporting Documents shortcut are removed from those menus only. Their existing routes, APIs, storage references and business workflows remain available.

The property workspace offers All Documents, Agreements, Inspection Reports, TDS Reports, Bills & Receipts and Other Documents; Property Documents and Service & Maintenance appear when relevant records exist. The sole header action is **Upload Document**. Selecting **Inspection report** renders the existing authorized inspection form inside the same Add Document modal. The shared useInspectionReportForm hook owns native fields, conditional attachment rules, validation, API submission lock and idempotency key for both the workspace and lightweight standalone compatibility page. The workspace owns one HTML form and one footer; the hook contains no page shell, navigation, card, demo controls or nested form. Embedded success closes the modal and refreshes the property-scoped workspace without navigation; failed saves retain entered values. Direct inspection links retain their previous navigation and history. The workspace keeps inspection draft state in the shared hook while switching types, caches financial metadata by document type, guards busy closure and confirms before discarding an unsaved inspection. Selecting **TDS report** in that same selector uses the existing document upload dialog, preserving financial-year/period/amount/receipt-date validation and Admin review. No new reporting API is introduced.

One stored asset or identical legacy file reference is displayed once across loaded pages. Related records retain their separate IDs, types, financial metadata, statuses and workflow links. Selecting a related record exposes that record's existing authorized management actions; grouping never merges stored records. Separate storage objects are not content-hashed or assumed to be identical. Report findings, keys and other details remain visible even without files. Legacy `?type=tds_report` and supporting-document links initially select the relevant category; All Documents can clear that selection.
