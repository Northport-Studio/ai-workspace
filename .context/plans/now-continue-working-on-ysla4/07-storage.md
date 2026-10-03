# Subplan: storage buckets (main plan steps 33–39, todo 132)

## Decisions

- `storage_bucket` (id `bkt`): scope `instance|org`, orgId, name (a display location, e.g. "EU (Frankfurt)"),
  provider `r2|s3|gcs|s3c`, endpoint, region, bucket, accessKeyId, isDefault, acceptsNew, `source`
  (`env` | `legacy` | `added`). The secret is sealed as `bucket:<id>` (`instance` owner `storage`, or the org).
  An `env` row keeps reading its keys from `S3_*` (nothing sealed), so rotating env keys still works.
- `workspace.storage_bucket_id` (nullable). Null means "the org's legacy/default resolution", kept so
  existing tests and instances with no registry keep working.
- Boot import (`Storage.importLegacy`, idempotent): the env bucket → one instance row (`source: env`,
  default); each `org_storage` row that is not `managed` → an org row (`source: legacy`, default for the
  org, secret re-sealed in code); then every workspace with a null pin gets the bucket that resolves for
  its org today.
- Resolution: `bucketForWorkspace(wsId)` = its pinned bucket; `bucketForNew(orgId)` = org default →
  instance default → legacy. `sign/list/deletePrefix` take `{ orgId, workspaceId? }`.
- Migration (`StorageMigrations`, table `storage_migration`): copy (list + GET/PUT through signed URLs
  in the API) → catch-up (PUT signs for the workspace refused with 409 `storage_migrating`, new GET
  signs limited to 2 minutes, wait `drainMs`, copy again) → switch the pin in one statement → `sync.now`.
  Failure leaves the pin. Restart resumes rows in `copying`/`catchup`. Old copy kept.
- Routes: `GET/POST /v1/admin/storage/buckets`, `PATCH/DELETE /v1/admin/storage/buckets/{id}`,
  `POST /v1/admin/storage/buckets/{id}/test`; `GET/POST /v1/orgs/{org}/storage/buckets`,
  `PATCH/DELETE /v1/orgs/{org}/storage/buckets/{id}`, `POST …/{id}/test`;
  `POST /v1/workspaces/{ws}/storage/migrate { bucketId }`, `GET /v1/workspaces/{ws}/storage`.
  Create workspace takes `storageBucketId`.

## Web
/admin → Storage; Settings → Storage lists the org's buckets (the old single-bucket form stays for
the legacy row until the org adds one); New workspace dialog: a bucket picker when there is a choice;
Workspace settings → General: bucket + Move.

## Tests
`apps/runner/src/storage-migration.test.ts` with two `startFakeS3` doubles: files written during the
copy end up in the new bucket, a failed copy leaves the pin, the boot import pins existing workspaces.
