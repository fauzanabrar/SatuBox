# Object Storage API

Programmatic, API-key-authenticated object storage over a flat keyspace.
Implemented in `app/api/v2/objects/[[...key]]/route.ts` on top of a pluggable
storage driver (`lib/storage/*`) + an object index (`objects` table).

> **Status:** Phase 1. Backend = Google Drive (the current storage driver).
> The API is backend-agnostic — swapping in an S3/R2 driver later does **not**
> change any of the requests below.

---

## Authentication

Create an API key from the dashboard or via the API (session-authenticated),
then send it on every object request as either header:

```
Authorization: Bearer <api-key>
# or
X-API-Key: <api-key>
```

### Create a key with granular scopes

```bash
curl -X POST https://your-domain/api/v2/api-keys \
  -H "Content-Type: application/json" \
  --cookie "next-auth.session-token=<session>" \
  -d '{"name":"my-app","scope":"read,write,delete"}'
# → 201 { "data": { "id", "key": "<shown once>", "name", "scope" } }
```

**Scopes:** `read`, `write`, `delete` (space- or comma-separated). The
namespaced form `objects:read` also works. Keys created without a `scope`
default to `upload:all`, which grants everything (backward compatible).

---

## Endpoints

| Method   | Path                                      | Scope    | Purpose                                 |
| -------- | ----------------------------------------- | -------- | --------------------------------------- |
| `PUT`    | `/api/v2/objects/<key>`                   | `write`  | Upload or overwrite an object           |
| `PUT`    | `/api/v2/objects/<key>` + `X-Copy-Source` | `write`  | Server-side copy (no body)              |
| `GET`    | `/api/v2/objects/<key>`                   | `read`   | Download an object                      |
| `HEAD`   | `/api/v2/objects/<key>`                   | `read`   | Metadata only (size/type/etag), no body |
| `DELETE` | `/api/v2/objects/<key>`                   | `delete` | Delete an object                        |
| `GET`    | `/api/v2/objects?prefix=&limit=&offset=`  | `read`   | List objects                            |

`<key>` is a flat path, e.g. `photos/2026/sunset.jpg` (slashes are just part of
the key — there are no real folders).

### Upload / overwrite

```bash
curl -X PUT "https://your-domain/api/v2/objects/photos/2026/sunset.jpg" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: image/jpeg" \
  --data-binary @sunset.jpg
```

```json
{
  "status": 201,
  "message": "Object stored",
  "data": {
    "key": "photos/2026/sunset.jpg",
    "bucket": "default",
    "size": 384219,
    "etag": "9f86d081884c7d659a2feaa0c55ad015",
    "contentType": "image/jpeg",
    "updatedAt": "2026-07-07T10:12:00.000Z"
  }
}
```

Re-`PUT`ting the same key overwrites it (the old blob is deleted and storage
usage is adjusted by the delta).

### Download

```bash
curl "https://your-domain/api/v2/objects/photos/2026/sunset.jpg" \
  -H "Authorization: Bearer $API_KEY" -o sunset.jpg
```

Returns the raw bytes with `Content-Type`, `Content-Length`, and `ETag` headers.

### Copy (server-side)

```bash
curl -X PUT "https://your-domain/api/v2/objects/photos/2026/copy.jpg" \
  -H "Authorization: Bearer $API_KEY" \
  -H "X-Copy-Source: photos/2026/sunset.jpg"
# → 201 { "data": { "key": "...", "copiedFrom": "photos/2026/sunset.jpg", "size", "etag" } }
```

No request body — the source object (owned by the same key holder) is copied
server-side (native Drive `files.copy`; falls back to stream-through for other
backends). `X-Amz-Copy-Source` is also accepted.

### Metadata (HEAD)

```bash
curl -I "https://your-domain/api/v2/objects/photos/2026/sunset.jpg" \
  -H "Authorization: Bearer $API_KEY"
# → 200 with Content-Type, Content-Length, ETag, Last-Modified (no body); 404 if absent
```

### Delete

```bash
curl -X DELETE "https://your-domain/api/v2/objects/photos/2026/sunset.jpg" \
  -H "Authorization: Bearer $API_KEY"
# → 200 { "data": { "key": "photos/2026/sunset.jpg" } }
```

### List (by prefix)

```bash
curl "https://your-domain/api/v2/objects?prefix=photos/2026/&limit=100" \
  -H "Authorization: Bearer $API_KEY"
```

```json
{
  "status": 200,
  "message": "Objects listed",
  "data": {
    "bucket": "default",
    "prefix": "photos/2026/",
    "limit": 100,
    "offset": 0,
    "hasMore": false,
    "nextOffset": null,
    "objects": [
      {
        "key": "photos/2026/sunset.jpg",
        "size": 384219,
        "contentType": "image/jpeg",
        "etag": "9f86…",
        "updatedAt": "…"
      }
    ]
  }
}
```

Paginate with `offset` (use the returned `nextOffset` when `hasMore` is true).

---

## Status codes

| Code  | Meaning                                                                   |
| ----- | ------------------------------------------------------------------------- |
| `201` | Object stored                                                             |
| `200` | Downloaded / listed / deleted                                             |
| `400` | Missing key or body                                                       |
| `401` | Missing/invalid API key                                                   |
| `403` | API key lacks the required scope                                          |
| `402` | Plan expired (storage exceeds free limit)                                 |
| `404` | Object not found                                                          |
| `413` | Storage limit exceeded                                                    |
| `429` | Per-key rate limit exceeded (see `Retry-After` + `X-RateLimit-*` headers) |

---

## Semantics & limits (read before relying on it)

- **One object per key** per user (`unique (owner_username, bucket, object_key)`).
  Objects are tenant-isolated by the authenticated key's user.
- **Single bucket** (`default`) in Phase 1. The column exists for future
  multi-bucket support.
- **Quota:** objects share the user's plan storage quota (same counter as the
  file browser). Overflow → `413`, and the just-uploaded blob is rolled back.
- **Shared space:** because Phase 1 stores object bytes in the user's Drive
  root folder, objects also appear in the file-browser UI. (A dedicated
  `.objects` container is a easy future refinement.)
- **Rate limits:** every API key is rate-limited independently of the per-IP
  proxy limiter — default 120 requests / 60s, tunable via
  `API_KEY_RATE_LIMIT_MAX` / `API_KEY_RATE_LIMIT_WINDOW_MS`. `429` responses
  carry `Retry-After` and `X-RateLimit-*` headers.
- **Backend limits (Google Drive):** subject to Drive's quotas — notably
  ~750 GB/day upload per account and API rate limits. For high-throughput
  object-storage workloads, switch the driver to S3/R2 (see below).
- **Multipart / resumable uploads** are not yet exposed on this API (single
  `PUT` up to the function's limits). Multipart is backend-specific and is best
  added with the S3/R2 driver, where it's native.

---

## Swapping the storage backend

The API and object index are backend-agnostic. To move the heavy path off
Drive:

1. Add a driver in `lib/storage/` implementing `StorageDriver`
   (`put` / `get` / `delete`) — e.g. `s3-driver.ts` for R2 / Supabase Storage /
   MinIO / S3.
2. Register it in `lib/storage/index.ts` (`getStorageDriver`), keyed by the
   `STORAGE_BACKEND` env var and/or the per-object `backend` column.
3. Existing objects keep working — each row records its own `backend`, so reads
   route to the driver that stored them. Migrate lazily or in bulk.

No changes to `app/api/v2/objects/*` or the `objects` table are required.
