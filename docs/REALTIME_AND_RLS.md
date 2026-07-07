# Realtime & RLS (identity bridge)

How SatuBox gets **secure, real-time** updates and **row-level tenant isolation**
in Supabase while authenticating users with **NextAuth** (not Supabase Auth).

## The problem

Supabase Realtime and RLS key off a Supabase JWT (`auth.jwt()`, `auth.uid()`).
SatuBox sessions are NextAuth JWTs and the browser talks to Supabase with the
**anon key and no Supabase identity** — so a naive `subscribe()` on a table with
no RLS would stream **every** tenant's rows. That's a data leak.

## The bridge

1. **Server mints a Supabase JWT** for the signed-in user.
   `GET /api/v2/realtime-token` (NextAuth session-authed) →
   `lib/supabase/realtime-jwt.ts` signs an HS256 JWT with `SUPABASE_JWT_SECRET`
   containing `{ sub: <user uuid>, role: "authenticated", username, exp }`
   (1h TTL).
2. **Client uses that token** for Realtime.
   `lib/supabase/realtime.ts` creates a browser Supabase client with the token
   and calls `realtime.setAuth(token)`; `hooks/useUploadRealtime.ts` subscribes
   to `upload_progress` changes.
3. **RLS scopes rows by the `username` claim.**
   `supabase/migrations/20260707_rls_realtime.sql` enables RLS and adds
   `SELECT` policies: `... = auth.jwt() ->> 'username'`. Realtime respects RLS,
   so a subscriber only ever receives their own rows.

Server-side code keeps using the **service-role key**, which **bypasses RLS** —
so worker/API writes are unaffected.

```
Browser ──GET /api/v2/realtime-token──► NextAuth-authed route ──► signed Supabase JWT
   │                                                                      │
   └── supabase.realtime.setAuth(jwt) ── subscribe(upload_progress) ◄─ RLS (username claim)
```

## Setup / deploy checklist

1. **Env vars** (web app):
   - `SUPABASE_JWT_SECRET` — from Supabase dashboard → Settings → API → **JWT Secret**.
   - `SUPABASE_SERVICE_ROLE_KEY` — **must** be set for web app _and_ worker (see below).
2. **Apply the migration** `supabase/migrations/20260707_rls_realtime.sql`.
3. Ensure Realtime is enabled for the project (it is by default; the migration
   adds `upload_progress` to the `supabase_realtime` publication).

> ⚠️ **Order matters.** Enabling RLS makes anon/authenticated access default-deny.
> The app's server modules (`lib/supabase/db/*`, worker) must use
> `SUPABASE_SERVICE_ROLE_KEY` (they prefer it, falling back to anon). If the
> service-role key is missing in an environment, their writes will start failing
> once RLS is on. Set it before applying the migration.

## What's covered by RLS today

| Table             | Policy (SELECT, `authenticated`)                                            |
| ----------------- | --------------------------------------------------------------------------- |
| `upload_progress` | `uploader_username` or `storage_owner_username` = `auth.jwt()->>'username'` |
| `objects`         | `owner_username` = `auth.jwt()->>'username'`                                |

Both tables are published to Realtime (`REPLICA IDENTITY FULL` so RLS applies to
UPDATE/DELETE events). The `/objects` dashboard page reads `objects` **directly**
in the browser via this JWT (RLS-scoped) and subscribes to changes — see
`hooks/useObjects.ts` + `components/objects/objects-browser.tsx`. The upload
dialog uses `hooks/useUploadRealtime.ts` as a refetch trigger.

Other tables are unchanged (server-only access via service role). Only add RLS
to a table once you've confirmed nothing reads it with the anon key from the
browser — e.g. **do not** enable RLS on `users` (some server db helpers use the
anon client and would break).

## Extending

- **More realtime surfaces:** add the table to the `supabase_realtime`
  publication + a scoped SELECT policy, then subscribe with `useUploadRealtime`
  as a template.
- **Writes from the browser:** add `INSERT`/`UPDATE`/`DELETE` policies keyed on
  the same claim. (Today all writes go through the server/service-role.)
- **Token lifetime/refresh:** tokens are 1h; `getRealtimeClient()` refetches on
  demand. For long-lived sessions add a refresh timer that re-calls
  `realtime.setAuth()`.
