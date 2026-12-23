# Property image direct uploads

Add/Edit Property send metadata to `POST /api/upload/property-image`, PUT the
File directly to private R2, then verify via `PATCH /api/upload/property-image`.
Neither request to the app contains image bytes. Legacy upload endpoints remain
available to their other callers; Add/Edit no longer fall back to base64 on failure.

## Configuration before release

Existing R2 credentials must support PutObject, HeadObject, GetObject and
DeleteObject on the configured separate private bucket. Keep public bucket
access disabled. Bucket-administration permission is not required at runtime;
the server validates the application origin, and R2/browser preflight enforces
the configured bucket CORS policy.

### Release check - 21 December 2026

The Cloudflare Admin confirmed the policy was saved for `propbank-private`.
A non-writing OPTIONS request returned HTTP 204 with the exact production
origin, PUT method and all three required headers. Existing-object list, HEAD
and one-byte GET requests also succeeded. No upload or delete was performed.
The configured credentials still return HTTP 403 AccessDenied for
GetBucketCors. This is a deployment-inspection limitation, not an upload
runtime dependency: the unnecessary per-upload bucket-settings read was
removed. Credentials were not replaced or rotated, and CORS was not changed
by this release. Actual image uploads remain for the user to test manually.

Set these CORS rules on that private bucket (configuration only; not applied by
this implementation). Preserve required existing rules without introducing
wildcard origins:

```json
[
  {
    "AllowedOrigins": ["https://prop-bank.vercel.app"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "Cache-Control", "If-None-Match"],
    "MaxAgeSeconds": 300
  }
]
```

For additional application origins, configure the comma-separated server variable
`PROPERTY_IMAGE_UPLOAD_ORIGINS` and the matching explicit bucket origins. Only
add `http://localhost:8080` to CORS when intentionally allowing local uploads;
the code permits it only outside production. The server rejects unapproved
request origins; missing or incompatible bucket CORS prevents browser uploads.
Verify CORS non-destructively during deployment rather than granting bucket
administration permissions to the application.
Content-Length is set by the browser for the File and is signed, not supplied
by JavaScript. Firebase credentials are never forwarded to R2.

## Safety and cleanup

- Five-minute URLs bind a random server key, exact size/type, and create-only PUT.
  Replaying the URL cannot overwrite a verified object while it exists.
- Completion rechecks uploader/property access, storage length/type and actual
  image decoding (maximum 40 megapixels) before marking media pending/attachable.
- Before property creation, uploads are uploader-scoped. Existing transactional
  media binding assigns the first property and prevents sharing across properties.
- Direct uploads cannot be first-attached by a different uploader, including Admin.
  Existing binding-based access and legacy media behavior remain unchanged.
- Per-user limits: 30 intents/hour, 100/day, maximum 20 MiB/image. Limits are
  transactional in `property_image_upload_limits`; no composite index is needed.
- Durable `storage_objects` records exist before URLs are returned. Unfinished
  uploads remain private/unattachable and eligible for existing bounded Admin
  storage reconciliation after its grace period. No automatic cleanup job is added.
  Deletion is blocked while a signed upload is still in its completion window.

No production uploads or configuration writes are needed for isolated tests.
After authorized configuration/deployment, manually verify a >4.5 MB image,
normal property save, private internal images and CORS in the browser.
