# Deploy SatuBox on Coolify

Self-host everything — **Supabase, Redis, web app, and worker** — on your own VPS
with [Coolify](https://coolify.io). Coolify handles the reverse proxy, HTTPS,
internal networking, and environment variables for you.

> **Want less ops?** Use **Supabase Cloud** for the database and Coolify only for
> the app + worker + Redis. Everything below is identical except you skip §3
> Option A. Self-hosting Supabase is the heaviest part of this setup.

---

## 0. Requirements

- A VPS with **≥ 4 GB RAM** (Supabase's multi-container stack + app + worker +
  Coolify). 2 GB is too tight if you self-host Supabase.
- A **domain** pointed at the VPS. Add a wildcard `*.yourdomain.com` A-record so
  Coolify can auto-issue subdomains + TLS.
- Still needed externally (not self-hostable): **Google Cloud + Drive** (byte
  storage) and **Midtrans** (payments). See `docs/DEPLOYMENT.md` §4b/§4d.

---

## 1. Install Coolify

```bash
curl -fsSL https://cdn.coollabs.io/coolify/install.sh | sudo bash
```

Open `http://<vps-ip>:8000`, create the admin user, then **Settings → set your
instance domain** (so TLS works). Docker is installed for you. Create a
**Project** to hold the resources below.

---

## 2. Redis

**+ New Resource → Database → Redis.** Set a password. Note its **internal**
hostname (Coolify shows it / provides a connection string). You'll use:

```
REDIS_URL=redis://:<password>@<internal-redis-host>:6379
```

Keep it internal — do **not** expose Redis publicly.

---

## 3. Supabase (required — not a bare Postgres)

This app uses the **Supabase SDK** (PostgREST + Realtime + anon/service keys +
JWT), so you need **Supabase**, _not_ Coolify's plain "PostgreSQL" one-click.

**Option A — self-host on Coolify:** **+ New Resource → Service → Supabase.**
Deploy it and give it a domain, e.g. `supabase.yourdomain.com` (needs HTTPS —
Realtime uses `wss`). Once healthy, open its config and copy:

- **API URL** → `https://supabase.yourdomain.com`
- **anon key**, **service_role key**, and **JWT secret**

**Option B — Supabase Cloud:** create a project at supabase.com and copy the same
four values from **Settings → API**.

You now have: **URL, anon key, service-role key, JWT secret.**

---

## 4. Run the database migrations

Open Supabase **Studio → SQL Editor** (self-host: at its domain; cloud: the
dashboard) and run, in order:

- **Fresh database:** `supabase_schema.sql`, then
  `supabase/migrations/20260707_rls_realtime.sql`, then
  `supabase/migrations/20260707_objects_realtime.sql`.
- **Existing database:** run the unapplied files in `supabase/migrations/` in
  filename order.

(psql alternative: from Coolify open the Supabase Postgres container's **Terminal**
and `psql -U postgres -d postgres -f <file>`.)

> ⚠️ Set `SUPABASE_SERVICE_ROLE_KEY` on the app **and** worker (§7) **before**
> running `20260707_rls_realtime.sql`. RLS makes tables default-deny; the server
> bypasses it only via the service-role key.

---

## 5. Deploy the web app

**+ New Resource → Application → (your Git repo).**

| Setting     | Value                                                                     |
| ----------- | ------------------------------------------------------------------------- |
| Build pack  | **Dockerfile** (repo's `Dockerfile`)                                      |
| Port        | `3000`                                                                    |
| Domain      | e.g. `app.yourdomain.com` (Coolify auto-TLS)                              |
| Environment | all web vars from §7 — **mark every `NEXT_PUBLIC_*` as "Build Variable"** |

Deploy. Coolify builds the image and serves it over HTTPS.

---

## 6. Deploy the worker (optional — for URL/M3U8 uploads)

**+ New Resource → Application → (same Git repo)** — a second app.

| Setting       | Value                                                           |
| ------------- | --------------------------------------------------------------- |
| Build pack    | **Dockerfile**, **Dockerfile Location** = `./Dockerfile.worker` |
| Domain / Port | none (background worker)                                        |
| Environment   | the worker vars from §7 (Redis + Supabase + Google Drive)       |

Deploy, then check **Logs** — you should see `✅ URL Upload Worker started`. The
worker image already includes ffmpeg.

---

## 7. Environment variables (Coolify)

Set on each app. **Build?** = mark it as a _Build Variable_ in Coolify (it's
compiled into the browser bundle). Use the **internal** Redis host and the
**public** Supabase URL.

| Variable                                                                          | Web | Worker | Build?  | Notes                                          |
| --------------------------------------------------------------------------------- | :-: | :----: | :-----: | ---------------------------------------------- |
| `BASE_URL`                                                                        | ✅  |        |         | your app domain (`https://app.yourdomain.com`) |
| `NEXTAUTH_URL`                                                                    | ✅  |        |         | = `BASE_URL`                                   |
| `NEXTAUTH_SECRET`                                                                 | ✅  |        |         | `openssl rand -base64 32`                      |
| `NEXT_PUBLIC_SUPABASE_URL`                                                        | ✅  |   ✅   | **web** | public Supabase URL                            |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`                                                   | ✅  |   ✅   | **web** | Supabase anon key                              |
| `SUPABASE_SERVICE_ROLE_KEY`                                                       | ✅  |   ✅   |         | secret; bypasses RLS                           |
| `SUPABASE_JWT_SECRET`                                                             | ✅  |        |         | = Supabase **JWT secret** (Realtime/RLS)       |
| `SHARED_FOLDER_ID_DRIVE`                                                          | ✅  |   ✅   |         | Drive root folder ID                           |
| `NEXT_PUBLIC_SHARED_FOLDER_ID_DRIVE`                                              | ✅  |        | **web** | same ID (client)                               |
| `GOOGLE_SERVICE_ACCOUNT` _or_ `GOOGLE_OAUTH_CLIENT_ID`/`_SECRET`/`_REFRESH_TOKEN` | ✅  |   ✅   |         | Drive auth (one mode)                          |
| `REDIS_URL`                                                                       | ✅  |   ✅   |         | **internal** Redis hostname                    |
| `MIDTRANS_SERVER_KEY`                                                             | ✅  |        |         | Midtrans                                       |
| `NEXT_PUBLIC_MIDTRANS_CLIENT_KEY`                                                 | ✅  |        | **web** | Midtrans client key                            |
| `MIDTRANS_ENV`                                                                    | ✅  |        |         | `sandbox` / `production`                       |
| `NEXT_PUBLIC_MIDTRANS_ENV`                                                        | ✅  |        | **web** | same value (client)                            |
| `APP_ENV`                                                                         |     |   ✅   |         | `production` (worker env detection)            |
| `STORAGE_BACKEND`                                                                 | ✅  |        |         | optional, default `gdrive`                     |

---

## 8. Smoke test

1. Visit `app.yourdomain.com`, **register** a user, log in.
2. Upload a file in **/list**.
3. **Settings → API keys** → create a key (scope `read,write,delete`).
4. `curl -X PUT "https://app.yourdomain.com/api/v2/objects/hello.txt" -H "Authorization: Bearer <key>" --data "hi"` — then open **/objects** and watch it appear **live** (confirms Realtime + RLS + JWT).
5. Do a **sandbox** Midtrans payment before switching to `production`.

---

## 9. Troubleshooting (Coolify)

| Symptom                                                               | Fix                                                                                                       |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Browser: Supabase URL/anon "undefined", `/objects` or realtime broken | The `NEXT_PUBLIC_*` vars weren't set as **Build Variables** → set them, **redeploy** (rebuild).           |
| `/objects` & upload dialog don't live-update                          | `SUPABASE_JWT_SECRET` ≠ Supabase's JWT secret, or Supabase isn't on HTTPS (Realtime needs `wss`).         |
| App can't reach Redis / URL uploads never start                       | Used a public/wrong host → use the **internal** Coolify Redis hostname; ensure the worker app is running. |
| Server writes fail after the RLS migration                            | `SUPABASE_SERVICE_ROLE_KEY` missing on app/worker → add it, redeploy.                                     |
| Worker M3U8 conversion fails                                          | Ensure the worker uses **`Dockerfile.worker`** (has ffmpeg); it sets `FFMPEG_PATH=/usr/bin/ffmpeg`.       |
| Supabase service unhealthy / OOM                                      | Give the VPS more RAM, check the Supabase container logs, or switch to **Supabase Cloud** (§3B).          |

More: `docs/DEPLOYMENT.md` (general), `docs/OBJECT_STORAGE_API.md`,
`docs/REALTIME_AND_RLS.md`.
