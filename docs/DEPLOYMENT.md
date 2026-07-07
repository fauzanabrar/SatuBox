# SatuBox — Installation & Deployment Guide

Everything needed to run SatuBox locally or deploy it to production. Follow the
sections in order.

---

## 1. Architecture (what you're deploying)

| Piece                   | Where it runs                               | Purpose                                          |
| ----------------------- | ------------------------------------------- | ------------------------------------------------ |
| **Web app** (Next.js)   | Vercel, a Node server, or Docker            | UI + all `/api/**` routes                        |
| **URL-upload worker**   | a long-running VPS (systemd) — _not_ Vercel | background URL/M3U8 uploads                      |
| **Supabase** (Postgres) | Supabase cloud                              | users, objects, progress, payments, RLS/Realtime |
| **Redis**               | Upstash (or any Redis)                      | BullMQ job queue (web ⇄ worker)                  |
| **Google Drive**        | Google Cloud                                | file/object byte storage                         |
| **Midtrans**            | Midtrans cloud                              | payments (plans + paid downloads)                |

The worker is optional — skip it if you don't use URL uploads. Everything else
is required.

---

## 2. Requirements

- **Node.js 20+** and **pnpm 9+** (via corepack: `corepack enable`)
- Accounts: **Supabase**, **Google Cloud** (Drive API), **Redis/Upstash**, **Midtrans**
- For the worker (optional): an **Ubuntu VPS** with Node 20+; **ffmpeg** if you use M3U8→MP4
- Check versions:
  ```bash
  node -v      # v20+
  pnpm -v      # 9+   (if missing: corepack enable && corepack prepare pnpm@latest --activate)
  ```

---

## 3. Get the code & install

```bash
git clone <your-repo> satubox
cd satubox
pnpm install
```

> ⚠️ **If you ever move or rename the project folder, run `pnpm install` again.**
> pnpm uses absolute symlinks; moving the folder breaks them and you'll get
> `The module 'react' was not found`. Fix: `pnpm install` (non-interactive:
> `CI=true pnpm install`).

---

## 4. Set up external services

### 4a. Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. **Settings → API** — copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` public key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` secret key → `SUPABASE_SERVICE_ROLE_KEY`
   - **JWT Secret** → `SUPABASE_JWT_SECRET` _(needed for Realtime tokens & RLS)_

### 4b. Google Drive (pick ONE auth mode)

Create a Google Cloud project and **enable the Google Drive API**.

- **Service account** (simplest): create a service account, download its JSON key,
  put the whole JSON (one line) in `GOOGLE_SERVICE_ACCOUNT`. Share your target
  Drive folder with the service account's email.
- **OAuth** (uses a real Google account's storage): create OAuth credentials and a
  refresh token → `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`,
  `GOOGLE_OAUTH_REFRESH_TOKEN`. _(If set, OAuth takes priority over the service
  account. These can also be managed at runtime from the admin **Config** page.)_

Create/choose the root folder in Drive and copy its ID (from the folder URL) into
`SHARED_FOLDER_ID_DRIVE`.

### 4c. Redis (only if using the worker / URL uploads)

Create an [Upstash](https://upstash.com) Redis DB, copy the `rediss://…` URL into
`REDIS_URL`. The **web app and worker must share the same `REDIS_URL`.**

### 4d. Midtrans (payments)

From the Midtrans dashboard copy the Server Key → `MIDTRANS_SERVER_KEY` and Client
Key → `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`. Set `MIDTRANS_ENV`/`NEXT_PUBLIC_MIDTRANS_ENV`
to `sandbox` or `production`.

---

## 5. Database: schema + migrations

Run these in the **Supabase Dashboard → SQL Editor** (paste file contents, Run),
or with `psql` using your Supabase connection string.

### Fresh database (new project)

1. Run **`supabase_schema.sql`** — creates every table (users, objects,
   upload_progress, resumable_uploads, payments, …).
2. Run the RLS + Realtime migrations (not included in the base schema):
   - `supabase/migrations/20260707_rls_realtime.sql`
   - `supabase/migrations/20260707_objects_realtime.sql`

That's it — the other migration files only create tables that the base schema
already made (they're `IF NOT EXISTS`, safe but redundant on a fresh DB).

### Existing database (upgrading)

Run each file in `supabase/migrations/` you haven't applied yet, **in filename
order**:

```
20260130_upload_progress_scoping.sql
20260706_resumable_uploads.sql
20260707_objects.sql
20260707_rls_realtime.sql
20260707_objects_realtime.sql
```

### Using psql instead of the dashboard

```bash
# connection string: Supabase → Settings → Database → Connection string (URI)
export DATABASE_URL="postgresql://postgres:...@db.<ref>.supabase.co:5432/postgres"

psql "$DATABASE_URL" -f supabase_schema.sql                                   # fresh
psql "$DATABASE_URL" -f supabase/migrations/20260707_rls_realtime.sql
psql "$DATABASE_URL" -f supabase/migrations/20260707_objects_realtime.sql
```

> ⚠️ **Before applying `20260707_rls_realtime.sql`, make sure
> `SUPABASE_SERVICE_ROLE_KEY` is set for BOTH the web app and the worker.** RLS
> makes the tables default-deny for anon/authenticated clients; server code
> bypasses RLS _only_ via the service-role key. If it's missing, server writes
> will start failing. (Details: `docs/REALTIME_AND_RLS.md`.)

---

## 6. Environment variables

Copy the template and fill it in:

```bash
cp .example.env .env.local     # local dev
```

| Variable                                                | Required | Used by      | Where to get it                               |
| ------------------------------------------------------- | -------- | ------------ | --------------------------------------------- |
| `BASE_URL`                                              | ✅       | web          | your app URL (e.g. `https://app.example.com`) |
| `NEXTAUTH_URL`                                          | ✅       | web          | same as `BASE_URL`                            |
| `NEXTAUTH_SECRET`                                       | ✅       | web          | random: `openssl rand -base64 32`             |
| `NEXT_PUBLIC_SUPABASE_URL`                              | ✅       | web + worker | Supabase → API                                |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                         | ✅       | web + worker | Supabase → API                                |
| `SUPABASE_SERVICE_ROLE_KEY`                             | ✅       | web + worker | Supabase → API (secret)                       |
| `SUPABASE_JWT_SECRET`                                   | ✅       | web          | Supabase → API → JWT Secret (Realtime/RLS)    |
| `SHARED_FOLDER_ID_DRIVE`                                | ✅       | web + worker | Drive folder ID                               |
| `GOOGLE_SERVICE_ACCOUNT`                                | ⬦ one of | web + worker | service-account JSON (one line)               |
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` / `_REFRESH_TOKEN` | ⬦ one of | web + worker | Google OAuth                                  |
| `REDIS_URL`                                             | ✅\*     | web + worker | Upstash (`*` only if using URL uploads)       |
| `MIDTRANS_SERVER_KEY`                                   | ✅       | web          | Midtrans dashboard                            |
| `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`                       | ✅       | web          | Midtrans dashboard                            |
| `MIDTRANS_ENV` / `NEXT_PUBLIC_MIDTRANS_ENV`             | ✅       | web          | `sandbox` or `production`                     |
| `API_RATE_LIMIT_WINDOW_MS` / `_MAX`                     | ⬦        | web          | per-IP limit (default 60000 / 300)            |
| `API_KEY_RATE_LIMIT_WINDOW_MS` / `_MAX`                 | ⬦        | web          | per-API-key limit (default 60000 / 120)       |
| `STORAGE_BACKEND`                                       | ⬦        | web          | object-storage driver (default `gdrive`)      |
| `FFMPEG_PATH`                                           | ⬦        | worker       | explicit ffmpeg path for M3U8                 |
| `APP_ENV`                                               | ⬦        | worker       | `production` on the VPS (env detection)       |

✅ required · ⬦ optional · one of = provide the service-account **or** the OAuth trio.

---

## 7. Run locally

```bash
pnpm dev                    # http://localhost:3000
# in a second terminal, only if using URL uploads:
pnpm worker:url-uploads
```

Production build:

```bash
pnpm build && pnpm start
```

Sanity checks: `pnpm build` (typecheck) and `pnpm test` (220 tests) should pass.

---

## 8. Deploy the web app

> **Using Coolify (self-hosted PaaS)?** Follow the dedicated step-by-step guide:
> **[DEPLOY_COOLIFY.md](DEPLOY_COOLIFY.md)** — self-hosted Supabase + Redis + app +
> worker, with the exact Coolify resource/build-variable settings.

### Option A — Vercel (recommended)

1. Import the repo in Vercel.
2. **Settings → Environment Variables**: add every ✅ variable from §6.
3. Deploy. (Build command `pnpm build`, output is standard Next.js.)

### Option B — Docker (self-host)

A `Dockerfile` is included:

```bash
docker build -t satubox .
docker run -p 3000:3000 --env-file .env.local satubox
```

### Option C — Node server

`pnpm build` then `pnpm start` behind a reverse proxy (nginx/Caddy).

> Large uploads: `next.config.js` sets `proxyClientMaxBodySize: "100gb"`. If you
> put nginx in front, raise `client_max_body_size` too.

---

## 9. Deploy the worker (VPS, optional)

Full steps in **`deploy/README.md`**. Summary:

```bash
# on the VPS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs ffmpeg      # ffmpeg for M3U8
sudo corepack enable && corepack prepare pnpm@latest --activate

git clone <your-repo> /opt/satubox && cd /opt/satubox && pnpm install

# env for the worker (subset of §6 — see deploy/satubox-worker.env.example)
sudo cp deploy/satubox-worker.env.example /etc/satubox-worker.env
sudo nano /etc/satubox-worker.env

# systemd service
sudo cp deploy/satubox-worker.service /etc/systemd/system/satubox-worker.service
sudo systemctl daemon-reload
sudo systemctl enable --now satubox-worker
sudo journalctl -u satubox-worker -f       # logs
```

The worker needs the same `REDIS_URL` as the web app, plus Supabase + Google
Drive vars. Add `SUPABASE_JWT_SECRET` is **not** needed by the worker.

---

## 10. Post-deploy checklist

- [ ] Schema + RLS/Realtime migrations applied (§5); `SUPABASE_SERVICE_ROLE_KEY` set first.
- [ ] All ✅ env vars set on the web host (and worker host).
- [ ] Register a user, log in, upload a file in **/list**.
- [ ] Create an API key in **Settings**, then `PUT /api/v2/objects/<key>` (see
      `docs/OBJECT_STORAGE_API.md`) and watch it appear live in **/objects**.
- [ ] (If using the worker) queue a URL upload and confirm the progress dialog updates.
- [ ] Do a Midtrans **sandbox** payment before switching `MIDTRANS_ENV=production`.

---

## 11. Troubleshooting

| Symptom                                       | Cause → Fix                                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `The module 'react' was not found` on build   | Project folder was moved → `CI=true pnpm install` (relinks pnpm symlinks).                                         |
| Server DB writes fail after enabling RLS      | `SUPABASE_SERVICE_ROLE_KEY` missing on web/worker → set it, redeploy.                                              |
| `/objects` or upload dialog not live-updating | Missing `SUPABASE_JWT_SECRET`, or the realtime migration/publication not applied → see `docs/REALTIME_AND_RLS.md`. |
| M3U8 upload fails on the worker               | ffmpeg missing → `apt-get install ffmpeg`, or `pnpm approve-builds` (allow `ffmpeg-static`), or set `FFMPEG_PATH`. |
| `401` on `/api/v2/objects/*`                  | Missing/invalid API key, or the key lacks the required `scope` (`read`/`write`/`delete`).                          |
| URL uploads never start                       | `REDIS_URL` not shared between web and worker, or the worker isn't running.                                        |

More detail: `docs/CODEBASE_GUIDE.md` (architecture), `docs/OBJECT_STORAGE_API.md`,
`docs/REALTIME_AND_RLS.md`, `deploy/README.md`.
