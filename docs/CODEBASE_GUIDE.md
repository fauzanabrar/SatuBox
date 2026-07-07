# SatuBox — Codebase Guide (AI Context)

> Single-file, high-signal reference for an AI/dev to understand this repo without reading every file.
> **This supersedes `docs/CODEBASE_CONTEXT.md`**, which is partly stale/aspirational (it marks shipped
> features — API keys, upload endpoints — as "To Implement" and lists wrong dependency versions).
> Verified against source on 2026-07-06.
> **2026-07-06 refactor:** the drive god-route was split into co-located `_*.ts` handler modules;
> resumable-upload sessions are now persisted in Supabase; payment debug logs removed; root `CLAUDE.md`
> guardrails added.
> **2026-07-07:** added a pluggable storage-driver layer (`lib/storage/*`) + an API-key **object-storage
> API** (`/api/v2/objects/*`, `objects` table); `withApiKey` now does an indexed `getUserById` lookup and
> enforces per-key `scope`. Later that day: object API gained `HEAD`, server-side `COPY` (`X-Copy-Source`)
> and per-key rate limiting; a NextAuth→Supabase JWT bridge (`/api/v2/realtime-token`) + RLS on
> `upload_progress`/`objects` make Realtime tenant-safe (the upload dialog + a new `/objects` live object
> browser update in real time — the browser reads `objects` directly via the JWT, RLS-scoped). See
> `docs/REALTIME_AND_RLS.md`. This guide reflects those changes.

---

## 1. What it is

**SatuBox** is a monetizable file-storage & sharing SaaS built on **Google Drive as the storage backend**.
Users get a private Drive folder, upload files (direct / resumable / from-URL), share them publicly, sell
paid downloads, and pay for storage plans via **Midtrans** (Indonesian gateway, currency IDR). An admin
role manages users and system settings. Long-running URL uploads (incl. **M3U8→MP4** conversion) run on a
separate **BullMQ worker** on a VPS.

It is structured as a **reusable template** (brand/marketing/plans/legal copy are extracted into config).

---

## 2. Tech stack (exact, from `package.json`)

| Concern      | Choice                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------ |
| Framework    | **Next.js** (`latest`, App Router) + **React** latest, TypeScript                                |
| Auth         | **next-auth ^4.24.5** (Credentials provider, JWT session) — _v4, not v5_                         |
| DB           | **Supabase** (`@supabase/supabase-js ^2.90`, `@supabase/ssr`) — plain Postgres, no RLS in schema |
| Storage      | **Google Drive API** via `@googleapis/drive ^8.3`, `google-auth-library ^10.5`                   |
| Queue        | **BullMQ ^5.21** over Redis (Upstash-style `REDIS_URL`)                                          |
| Cache        | `node-cache` (in-process, per-instance)                                                          |
| Payments     | **Midtrans** Snap (REST, no SDK)                                                                 |
| Uploads      | `busboy` (multipart streaming), Drive resumable sessions                                         |
| Video        | `fluent-ffmpeg` + `ffmpeg-static`/`@ffmpeg-installer` for M3U8→MP4                               |
| UI           | **shadcn/ui** (Radix primitives) + Tailwind, `lucide-react`, `million` (compiler)                |
| Client state | **jotai** (atoms) + **SWR** (data fetching) + react-hook-form + zod                              |
| Password     | `bcryptjs`                                                                                       |
| Tests        | Jest + ts-jest + supertest (`__tests__/`, ~19 suites)                                            |
| Tooling      | ESLint, Prettier, Husky + lint-staged, GitHub Actions CI/CD                                      |

> ⚠️ Both `package-lock.json` **and** `pnpm-lock.yaml` exist; scripts/deploy assume **pnpm** + `tsx`.

---

## 3. Runtime topology

```
                     ┌───────────────────────────┐
  Browser / API ───► │  Next.js app (Vercel)     │
  client             │  - App Router pages + UI   │
                     │  - /api/** route handlers  │
                     │  - proxy.ts (root mw):     │
                     │      auth-gate pages +      │
                     │      rate-limit /api        │
                     └──────┬──────────┬──────────┘
                            │          │ enqueue url-upload job
             Google Drive ◄─┘          ▼
             (files)             Redis  ──►  ┌────────────────────────┐
             Supabase ◄──────────────────────│ BullMQ worker (VPS)    │
             (metadata,progress) ◄───────────│ scripts/url-upload-    │
             Midtrans (payments)             │ worker.ts: fetch URL,  │
                                             │ M3U8→MP4, stream→Drive │
                                             └────────────────────────┘
```

- **Web app**: serverless on Vercel. `runtime = "nodejs"`, `maxDuration = 300` on upload routes.
- **Worker**: `pnpm worker:url-uploads` (`tsx scripts/url-upload-worker.ts`) as a **systemd** service
  (`deploy/satubox-worker.service`). Loads `.env.local`, concurrency 1, Redis limiter 5/sec.
- **Progress** is tracked in **Supabase `upload_progress`** (not Redis) to save Redis quota.

---

## 4. Directory map

```
app/
  (auth)/            login, register, forgot-password  (+ *Form.tsx client comps)
  (dashboard)/       authenticated app shell + pages:
      list/[[...id]] file browser (the product's main screen)
      billing/ earnings/ settings/ users/ config/ cache/ hidden-files/ objects/ (live object browser)
  api/               ← see §7 endpoint reference
  share/[id]/        public share/paid-download landing page
  page.tsx           marketing landing; terms/privacy/refund/faq/contact; robots/sitemap
components/
  ui/                shadcn primitives (button, dialog, table, …) — generated, don't hand-edit
  list/              file browser: grid-item, list-data, dialog-item/* (rename/delete/restrict/paid)
  share/             public download UI, previews, paid-download settings
  sidebar/ marketing/ jotai/ auth-provider.tsx  theme-toggle  upload-progress-dialog
lib/                 ← infrastructure & domain helpers (the reusable core)
  gdrive/index.ts    Google Drive client + low-level ops (auth auto-switch, cache-wrapped)
  api/               middleware.ts, response-helpers.ts, validation.ts, types.ts, client-request.ts
  next-auth/         auth.ts (NextAuth config), user-session.ts (getUserSession)
  queue/             url-upload.ts (Queue + job types), redis.ts (connection opts)
  supabase/          client.ts, server.ts, auth.ts, db/*  (one module per table)
  storage/           driver.ts (StorageDriver iface) + drive-driver.ts + index.ts (getStorageDriver)
  m3u8/parser.ts     M3U8 parse + ffmpeg merge
  billing/plans.ts   PLANS (free/starter/pro), storage limits, prices
  config/            site.ts (brand), marketing.ts (copy), environment.ts (env detect)
  node-cache/index.ts  drive metadata cache + cacheKey builders
  rate-limit.ts      in-memory fixed-window limiter
  constants/drive.ts mime→fileType map
  formatters/        bytes, currency, date
services/            ← domain logic (compose lib/*). driveServices, userServices, restrictServices
hooks/               useSWRList, useSWRUser, useUploadRealtime, useObjects (Supabase Realtime)
scripts/             url-upload-worker.ts (BullMQ worker), migrate-root-folder.ts
types/               api/{auth,file,restrict}.d.ts, userTypes.d.ts
supabase_schema.sql  full DB schema (source of truth for tables)
proxy.ts             root Next.js middleware (named proxy, wired via next-auth withAuth)
```

**Layering intent:** `app/api` (HTTP) → `services/*` (domain) → `lib/*` (infra: gdrive, supabase/db, queue).
Follow this direction when adding code.

---

## 5. Data model (`supabase_schema.sql`)

Postgres, `uuid-ossp`. Keys reference `users` sometimes by `id` (UUID), sometimes by `username` (varchar) —
**inconsistent join keys**, watch out.

| Table               | Purpose / key columns                                                                                                                                                                                                                                          |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`             | account + plan + storage. `username` UNIQUE, `password` (bcrypt), `role` (`user`/`admin`), `plan_id`, `billing_cycle`, `storage_limit_bytes`, `storage_used_bytes`, `next_billing_at`, `root_folder_id`, `shared_root_folder_ids[]`, `shared_with_usernames[]` |
| `upload_progress`   | URL-upload job status. PK `upload_id`, `state` (`queued`/`uploading`/`completed`/`error`), `uploaded_bytes`,`total_bytes`, `uploader_username`, `storage_owner_username`, `target_folder_id`, `file_name`, `file_id`, `error`                                  |
| `resumable_uploads` | in-progress resumable upload sessions (persistent; replaced an in-memory Map). PK `upload_id`, `upload_url`, `target_folder_id`, `uploader_username`, `mime_type`, `file_name`, `total_bytes`, `created_at` (6h TTL)                                           |
| `objects`           | object-storage index (flat keyspace). `unique(owner_username,bucket,object_key)`, `backend`+`backend_id` (blob location), `size_bytes`, `content_type`, `etag`, `metadata`. Bytes live in the storage driver, not here                                         |
| `api_keys`          | programmatic access. `key_hash` (sha256, UNIQUE), `user_id`, `name`, `scope` (default `upload:all`), `last_used_at`, `revoked_at`                                                                                                                              |
| `restrictions`      | per-file access allowlist. `file_id`, `user_id`, `is_restricted`                                                                                                                                                                                               |
| `hidden_files`      | soft-delete when Drive delete is forbidden. PK `(file_id, username)`                                                                                                                                                                                           |
| `paid_downloads`    | monetized files. `file_id`, `owner_username`, `price`, `currency` (IDR), `enabled`, `preview_enabled`, `download_count` (+ SQL fn `increment_download_count`)                                                                                                  |
| `download_orders`   | Midtrans order for a paid file. `order_id` UNIQUE, `file_id`, `owner_username`, `status`, `token`                                                                                                                                                              |
| `download_tokens`   | grants download after payment. `token` UNIQUE, `file_id`, `is_valid`, `expires_at`                                                                                                                                                                             |
| `download_earnings` | seller earnings per sale. `username`, `file_id`, `gross/net_amount`, `status`                                                                                                                                                                                  |
| `withdraw_requests` | payout requests. `username`, `amount`, `method` (bank/ewallet), account details, `status`                                                                                                                                                                      |
| `earnings`          | generic earnings ledger (`user_id`, `amount`, `currency`)                                                                                                                                                                                                      |
| `system_settings`   | runtime config KV (e.g. `google_oauth_*`) editable via admin, no redeploy                                                                                                                                                                                      |

---

## 6. Auth & access control

### 6.1 Two auth mechanisms

1. **Session (browser)** — NextAuth Credentials provider (`lib/next-auth/auth.ts`): username+password →
   bcrypt compare → **JWT** session. Token carries `{id, username, role}`. Retrieve anywhere server-side
   with `getUserSession()` → `UserSession {id,name,username,image,role}`.
2. **API key (programmatic)** — `Authorization: Bearer <key>` or `X-API-Key: <key>`. Key is sha256-hashed,
   looked up in `api_keys`, resolved to a user, injected as `context.session`.

### 6.2 Middleware system (`lib/api/middleware.ts`) — the intended pattern for new routes

Composable wrappers producing Next.js route handlers:

```ts
withAuth(handler); // require session, sets context.session
withAdminRole(handler); // require session + role==='admin'
withApiKey(handler); // require valid API key, sets context.session
withErrorHandler(handler); // try/catch → errorResponse
composeMiddleware(...mw); // right-to-left compose

// Ready-made exports (await params, then run the chain):
export const GET = protectedRoute(handler); // withErrorHandler + withAuth
export const POST = adminRoute(handler); // withErrorHandler + withAdminRole
export const POST = apiRoute(handler); // withErrorHandler + withApiKey
```

Handler signature: `(request: NextRequest, context: {params?, session?}) => Promise<NextResponse>`.

> ⚠️ Only **5 of 29** route files use these wrappers (the `v2/upload/*` + `v2/api-keys`). Most legacy
> routes — including the 1464-line `v2/drive/[[...id]]` — call `getUserSession()` inline and hand-roll
> responses. **New code should use the wrappers.**

### 6.3 Folder-based authorization model

- Each user has a Drive **root folder** `user-<username>` under `SHARED_FOLDER_ID_DRIVE`
  (`userServices.ensureRootFolder`).
- A user may access folders under their own root **or** any folder in `shared_root_folder_ids[]`.
- Access check = `driveServices.isDescendantOf(fileId, rootId)` — **recursively walks Drive parents**
  (cached). Called on nearly every drive op. Admins bypass (`role==='admin'`).
- **Storage owner** for a shared folder is parsed from the root folder name (`user-<owner>` → `<owner>`),
  so uploads into a shared folder bill the _owner's_ quota, not the uploader's.

### 6.4 Root middleware (`proxy.ts`)

Wired through `next-auth/middleware`. Two jobs:

- **Page gate**: redirects unauthenticated users away from `/users /list /settings /billing`.
- **Rate limit**: all `/api/*` (except upload routes and OPTIONS) via in-memory limiter, keyed by client IP
  (`x-forwarded-for`). Default 300 req / 60s (`API_RATE_LIMIT_*`). Adds `X-RateLimit-*` / `Retry-After`.
  Upload routes (`/api/v2/drive/{file,resumable,chunk}`) are **exempt**. API-key routes also get a
  per-key limit inside `withApiKey` (`API_KEY_RATE_LIMIT_*`, default 120/60s).

### 6.5 Supabase identity bridge (Realtime + RLS)

Users authenticate with NextAuth, so the browser has no Supabase identity. For tenant-safe Realtime/RLS,
`GET /api/v2/realtime-token` mints a short-lived Supabase JWT (`lib/supabase/realtime-jwt.ts`, signed with
`SUPABASE_JWT_SECRET`, `username` claim). RLS policies on `upload_progress`/`objects` scope rows by
`auth.jwt()->>'username'`; server code uses the service-role key (bypasses RLS). The upload dialog subscribes
via `hooks/useUploadRealtime.ts`. Full details + deploy checklist: `docs/REALTIME_AND_RLS.md`.

---

## 7. API endpoint reference

Response envelope (loosely): `{ status, message, data?, error?, ...adhoc }`. See §11 for the two styles.

### Files & folders — `app/api/v2/drive/[[...id]]/` (thin `route.ts` dispatcher + co-located `_*.ts` handlers)

`route.ts` (~230 lines, was 1464) validates auth/access then dispatches by `type` to handler modules:
`_get.ts`, `_upload.ts` (file + url), `_resumable.ts` (resumable + chunk), `_folder.ts`; shared helpers +
access context in `_shared.ts`. Path segments are overloaded as `[type, id]`. Auth = inline
`getUserAccessContext()` (from `_shared.ts`). Handlers still hand-roll responses (see §11), not middleware.
| Method | Shape | Purpose |
|---|---|---|
| `GET` | `/api/v2/drive/<folderId?>` | list folder (filters restricted + hidden files, folders first) |
| `GET` | `?parents=true` | breadcrumb chain up to accessible root |
| `GET` | `/api/v2/drive/url/status/<uploadId>` | poll URL-upload job (BullMQ state + Supabase progress) |
| `POST`| `/api/v2/drive/folder/<parentId>` body `{folderName}` | create folder |
| `POST`| `/api/v2/drive/file/<folderId>` (multipart) | direct multipart upload (busboy stream → Drive) |
| `POST`| `/api/v2/drive/resumable/<folderId>` body `{name,mimeType,size}` | open Drive resumable session → `{uploadId}` |
| `POST`| `/api/v2/drive/chunk/<uploadId>` (binary + `x-upload-*` headers) | proxy one byte-range chunk to Drive |
| `POST`| `/api/v2/drive/url/<folderId>` body `{url,fileName}` `?progress=1` | queue URL upload (async) or download-now (sync) |
| `PUT` | `/api/v2/drive/<id>` body `{newName}` | rename |
| `DELETE`| `/api/v2/drive/<id>` | delete (Drive delete → trash → remove-parent → soft-hide fallback) |

### Programmatic upload API (API-key auth, clean pattern) — `app/api/v2/upload/*`

| Method            | Route                                               | Notes                                                                                    |
| ----------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `POST`            | `/api/v2/upload/file?folderId=&resumable=`          | multipart upload; enforces storage limit; `resumable=true` is a **TODO/not implemented** |
| `POST`            | `/api/v2/upload/url` body `{url,fileName,folderId}` | queues BullMQ job (3 attempts, exp backoff) → `202 {uploadId}`                           |
| `GET`             | `/api/v2/upload/progress/[id]`                      | returns `{state, percentage, fileId, error, …}`                                          |
| `GET/POST/DELETE` | `/api/v2/api-keys`                                  | manage keys (session-auth). POST returns the raw key **once**; accepts optional `scope`  |

### Object storage API (API-key auth) — `app/api/v2/objects/[[...key]]/route.ts`

Flat-keyspace object storage over a pluggable driver (`lib/storage/*`) + the `objects` index table.
Backend-agnostic (Drive today). Full usage: `docs/OBJECT_STORAGE_API.md`.
| Method | Route | Scope | Purpose |
|---|---|---|---|
| `PUT` | `/api/v2/objects/<key>` (raw body) | `write` | upload / overwrite an object |
| `PUT` | `/api/v2/objects/<key>` + `X-Copy-Source` | `write` | server-side copy (no body) |
| `GET` | `/api/v2/objects/<key>` | `read` | download (streams bytes) |
| `HEAD` | `/api/v2/objects/<key>` | `read` | metadata only (no body) |
| `DELETE` | `/api/v2/objects/<key>` | `delete` | delete an object |
| `GET` | `/api/v2/objects?prefix=&limit=&offset=` | `read` | list objects by prefix |

### Downloads & sharing

| Route                                                                             | Purpose                                                                                         |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /api/v2/drive/download/[id]`                                                 | authed streaming download (Google-native files exported to PDF); enforces restriction + billing |
| `GET /api/v2/share/download/[id]` · `share/media/[id]` · `share/check-owner/[id]` | public share/preview/paid-download surface for `/share/[id]` page                               |
| `GET/POST/DELETE /api/v2/paid-download`                                           | owner enables/reads/disables paid download (min price 1000 IDR)                                 |
| `POST/GET /api/v2/folder-share`, `/api/v2/shared-folders`                         | share a root folder with another user (`shared_*` arrays)                                       |
| `POST/GET/DELETE /api/v2/restrict`                                                | per-file access allowlist (`restrictions` table)                                                |

### Payments (Midtrans Snap, REST)

| Route                                | Purpose                                                                |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `POST /api/payments/midtrans/create` | create Snap token for **plan** purchase/upgrade (prorated starter→pro) |
| `POST /api/payments/midtrans/verify` | verify plan payment → `userServices.updatePlan`                        |
| `POST /api/payments/download/create` | create Snap token for a **paid file**, insert `download_orders`        |
| `POST /api/payments/download/verify` | verify → issue `download_tokens`, record `download_earnings`           |

### Account, billing, admin

| Route                                                                    | Purpose                                                             |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| `/api/auth/[...nextauth]`                                                | NextAuth handler                                                    |
| `GET/POST /api/users`, `users/email`, `users/password`                   | user CRUD / change email / change password                          |
| `GET /api/v2/billing`                                                    | current plan/quota/billing status                                   |
| `GET /api/v2/earnings`, `POST /api/v2/withdrawals`                       | seller earnings + payout requests                                   |
| `GET /api/v2/uploads`                                                    | list user's uploads (from `upload_progress`)                        |
| `GET /api/v2/realtime-token`                                             | mint a short-lived Supabase JWT for the session user (Realtime/RLS) |
| `GET/POST /api/settings`, `GET/POST /api/admin/*`, `/api/v2/cache-drive` | system settings + admin cache/hidden-files                          |

---

## 8. Upload subsystem (the heart of the app)

There are **four** upload paths. All ultimately call `driveServices.addFile()` → `gdrive.uploadFile()`
(Drive `files.create`, resumable by default) and then `userServices.incrementStorageUsage(owner, bytes)`.

1. **Direct multipart** (`type=file`): `busboy` parses the request stream; each file is piped through a
   `Transform` byte-counter straight into Drive (no full buffering). After upload, storage limit is checked;
   on overflow the file is deleted and `413` returned. Used by browser (session) and `/upload/file` (API key).

2. **Resumable / chunked** (`type=resumable` then `type=chunk`): server opens a Drive resumable session
   (`createResumableSession`, returns a Drive `location` URL), persists it in the Supabase
   `resumable_uploads` table (6h TTL, `lib/supabase/db/resumable-uploads.ts`), then proxies each client
   chunk via `PUT` with `Content-Range`. Drive `308` = keep going; `200` = done → bill storage.

   > ✅ The session store is now Supabase-backed (was an in-memory `Map`), so it survives Vercel serverless
   > fan-out. Logic lives in `_resumable.ts`.

3. **URL upload — sync** (`type=url` without `?progress=1`): fetch the URL in-request, stream to Drive.
   Has a **TLS fallback** (retries `https→http` on `ERR_SSL_*`). Bounded by `maxDuration=300s`.

4. **URL upload — async** (`type=url&progress=1`, and `/api/v2/upload/url`): enqueue a **BullMQ** job;
   the **VPS worker** does the heavy lifting and writes progress to `upload_progress`. Client polls
   `/api/v2/drive/url/status/<id>` or `/api/v2/upload/progress/<id>`.

### 8.1 Worker + M3U8 (`scripts/url-upload-worker.ts`, `lib/m3u8/parser.ts`)

- Detects M3U8 by extension/content-type. Parses playlist (regex, VOD only), resolves segment URLs
  (absolute, or **relative segments looked up as sibling files in the same Drive folder**), then uses
  **ffmpeg concat demuxer + `-c copy`** to merge `.ts` segments into an MP4 (no re-encode), streams result
  to Drive. Estimates size from a 3-segment sample. Progress throttled to every 10s.
- ffmpeg binary resolution order: `FFMPEG_PATH` → `ffmpeg-static` → `@ffmpeg-installer/ffmpeg` → system PATH.
- Also special-cases internal `…/api/v2/drive/download/<id>` URLs (pulls straight from Drive API).
- Storage limit re-checked before **and** after upload; overflow → delete + throw.

---

## 9. Billing, storage & monetization

- **Plans** (`lib/billing/plans.ts`): `free` 5 GB (IDR 0), `starter` 1 TB (50k/mo, 500k/yr), `pro` 10 TB
  (100k/mo, 1M/yr). `DEFAULT_PLAN_ID='free'`.
- **Quota**: `storage_used_bytes` incremented/decremented on every upload/delete. Uploads blocked at limit
  (`413`). `ensureProfile()` self-heals missing plan/limit/arrays.
- **Expiry** (`resolveBillingStatus`): paid plan past `next_billing_at` → if usage ≤ free limit, silently
  downgrade to free; else `blocked=true` → uploads/downloads return `402`.
- **Plan purchase**: `midtrans/create` builds a Snap transaction (prorated starter→pro upgrade), client pays
  via Snap, `midtrans/verify` confirms and calls `updatePlan`.
- **Paid downloads**: owner sets a price (`paid-download` POST). Buyer pays → `download/verify` issues a
  `download_tokens` row + records `download_earnings`. Sellers request payouts via `withdrawals`.

---

## 10. Cross-cutting infra

- **Drive client** (`lib/gdrive/index.ts`): singleton; **auto-selects OAuth2 vs service account** — prefers
  OAuth (client id/secret/refresh from `system_settings` **then** env), else falls back to
  `GOOGLE_SERVICE_ACCOUNT` JWT. `resetDriveClient()` clears the singleton when settings change.
- **Cache** (`lib/node-cache`): in-process, 1h TTL, keyed by `folder-<id>`, `parents-<id>`, etc.
  `deleteCache(key)` does a **substring match over all keys** (so deleting `folder-X` also nukes derived
  keys). Per-instance only — different serverless instances hold different caches.
- **Env detection** (`lib/config/environment.ts`): `VERCEL_ENV` → `APP_ENV` → `development`. `getEnvVar` looks
  up `NAME_<ENV>` before `NAME` (so you can have `REDIS_URL_PRODUCTION`, etc.).
- **Rate limit** (`lib/rate-limit.ts`): fixed-window, in-memory `Map` (per-instance; not global in serverless).

### Key env vars

`SHARED_FOLDER_ID_DRIVE`, `GOOGLE_SERVICE_ACCOUNT` (JSON) **or** `GOOGLE_OAUTH_CLIENT_ID/SECRET/REFRESH_TOKEN`,
`NEXTAUTH_SECRET`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
`REDIS_URL`, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`, `MIDTRANS_ENV`, `BASE_URL`,
`API_RATE_LIMIT_WINDOW_MS/MAX`, `SUPABASE_JWT_SECRET` (Realtime token signing); optional
`API_KEY_RATE_LIMIT_WINDOW_MS/MAX`, `STORAGE_BACKEND`, `FFMPEG_PATH`. (`.env.local` is gitignored — good.)

---

## 11. Conventions & gotchas (read before editing)

**Response format is inconsistent — two coexisting styles:**

- **Clean** (new routes): `successResponse(data,msg,code)` / `errorResponse(err,code,msg)` from
  `lib/api/response-helpers.ts`; HTTP status matches body `status`.
- **Legacy** (drive route etc.): hand-rolled `NextResponse.json({status,message,...})`. **Frequently returns
  a non-200 `status` in the body while the HTTP status stays 200** (the 2nd `{status}` arg is often omitted,
  e.g. many `401`/`400`/`500` bodies). Clients must inspect the body's `status`, not the HTTP code.

**Other gotchas:**

- `throw new Error(error)` appears **14×** in `services/*` — double-wraps an Error into `[object Object]`,
  losing the message/stack. Don't copy it.
- In-memory state (`node-cache`, rate-limiter) assumes a single long-lived process — best-effort only under
  Vercel serverless fan-out. (The resumable-upload session store was moved to Supabase; don't add new ones.)
- Heavy `any` usage; `types/*.d.ts` are thin. `gdrive.getFile` returns the raw response in one path but
  `.data` is used elsewhere — shape drift.
- `package.json name` is still `my-app`; root `README.md` is default create-next-app boilerplate.

---

## 12. Tests, CI/CD, deploy

- **Tests** (`__tests__/`): unit (services, lib/cache, m3u8-parser, supabase), features (billing,
  fileSharing, paidDownload), api (drive, upload-resume, upload-progress-auth), integration (api-uploader,
  auth-flow, payment/upload workflows — integration excluded from default jest run to avoid hangs).
  `pnpm test` / `test:watch` / `test:coverage`.
- **CI/CD** (`.github/workflows/`): `ci.yml` (lint+test on push/PR), `deploy.yml`. Husky pre-commit runs
  lint-staged (eslint --fix + prettier).
- **Worker deploy** (`deploy/`): `satubox-worker.service` systemd unit + `satubox-worker.env.example`;
  see `deploy/README.md`. Web deploys to Vercel.

---

## 13. How to add a feature (recommended path)

1. **Data**: add table/columns in `supabase_schema.sql` (+ a `supabase/migrations/*.sql`); add a
   `lib/supabase/db/<thing>.ts` with typed query fns.
2. **Domain**: add/extend a `services/*.ts` that composes `lib/gdrive` + `lib/supabase/db/*`.
3. **HTTP**: create `app/api/v2/<thing>/route.ts` and wrap with `protectedRoute` / `adminRoute` /
   `apiRoute`; return via `successResponse` / `errorResponse`. **Do not** copy the legacy drive-route style.
4. **UI**: page under `app/(dashboard)/<thing>/`, data via SWR hook in `hooks/`, components under
   `components/<thing>/`, primitives from `components/ui/`.
5. **Config**: put brand/pricing/copy in `lib/config/*` or `lib/billing/plans.ts`, never hard-code.
6. **Tests**: add a suite in `__tests__/`.

**Done in the 2026-07-06 pass**: resumable-session store moved to Supabase; the 1464-line drive route split
into co-located `_*.ts` handler modules; payment debug logs stripped; root `CLAUDE.md` guardrails added.
**Still worth doing**: replace `throw new Error(error)` in `services/*`, migrate the drive handlers'
hand-rolled responses to `successResponse`/`errorResponse` over time, and (for real object-storage scale)
add an S3/R2 driver in `lib/storage/` so the heavy path can move off Google Drive.
