# Project sort index rollout

Scalable name and price sorts require the four `new_projects` composite indexes in `firestore.indexes.json` and a backfill of existing published projects. Reference-order search remains available while the index is not ready. Before readiness, name and price sorting remains limited to 500 published records and returns an explicit error above that limit.

Deploy the index definitions and the code that maintains `projectSortName` and `projectSortPrice` together. Wait for all older project-writing deployments to drain before starting a backfill: older writers do not maintain these keys. Confirm the Firestore indexes are ready in the target environment. Never run this procedure against production without separate authorization.

The Admin-only `POST /api/admin/projects/sort-index/backfill` accepts JSON. `{}` is a read-only dry run of at most 25 project documents; use the returned `nextCursor` as `cursor` in subsequent dry-run requests. It reports counts, not customer data. No dry-run operation writes or enables the index.

After separately authorized review, send `{"apply":true}` repeatedly. Each call processes at most 25 records, re-reads each record transactionally, and resumes from a server-owned checkpoint. Interrupted or concurrent attempts are safe to retry. The last batch sets the readiness marker; thereafter public indexed queries use bounded cursors. Do not manually set the marker or use an older writer during or after this operation. Draft and archived records are skipped. Invalid published records are reported by ID and stop the apply operation until they have been reviewed; no project data is inferred or migrated automatically.

Sort keys use normalized case-folded names or a sortable positive IEEE-754 price representation, followed by the project ID as a deterministic tie-breaker. Price is the lowest configuration starting price in the published snapshot. Draft edits do not alter it. Unpublish and archive clear it. The ordering is deterministic Unicode key order, not locale-aware linguistic collation.
