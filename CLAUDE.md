# CLAUDE.md — working rules for this repo (SatuBox)

**Read `docs/CODEBASE_GUIDE.md` first.** It is the single, accurate map of the codebase (architecture,
data model, every endpoint, upload flows, gotchas). Ignore `docs/CODEBASE_CONTEXT.md` — it is stale.

SatuBox = a file-storage/sharing SaaS on top of Google Drive, with Supabase (Postgres) for metadata,
BullMQ+Redis for background URL uploads (incl. M3U8→MP4), and Midtrans for payments. Next.js App Router.

---

## Golden rules (these keep the codebase AI-maintainable)

1. **One feature = one small, isolated module set.** New feature → new `app/api/v2/<feature>/route.ts`
   - `services/<feature>.ts` + `lib/supabase/db/<feature>.ts`. Keep files small and single-purpose.
     Do **not** pile new logic into existing large files.

2. **One convention for API routes.** Wrap handlers with `protectedRoute` (session),
   `adminRoute` (admin), or `apiRoute` (API key) from `lib/api/middleware.ts`, and return via
   `successResponse` / `errorResponse` / `badRequestResponse` / etc. from `lib/api/response-helpers.ts`.
   See `app/api/v2/upload/file/route.ts` for the reference shape. Do **not** hand-roll
   `NextResponse.json({ status, message })`.

3. **No new global / in-process state.** Never store request/session state in a module-level `Map`,
   array, or variable — it does not survive Vercel serverless fan-out. Use Supabase or Redis.
   (`node-cache` and the in-memory rate-limiter are pre-existing best-effort caches; don't add more.)

4. **Do not grow `app/api/v2/drive/[[...id]]/route.ts`.** It is the legacy "god route." Add new
   drive-related endpoints as new files. When you must touch it, extract a branch into its own
   co-located `_*.ts` module (strangler pattern) rather than adding to it.

5. **Preserve response shapes when refactoring legacy routes.** Some legacy handlers return a non-200
   `status` inside an HTTP-200 body and the frontend reads `body.status`. Don't "fix" the HTTP code
   during a refactor unless you also update every caller.

---

## Layering (respect the direction)

`app/api/**` (HTTP) → `services/*` (domain logic) → `lib/*` (infra: `gdrive`, `supabase/db/*`, `queue`).
UI: pages in `app/(dashboard)/**`, data via SWR hooks in `hooks/`, components in `components/**`
(primitives in `components/ui/**` are generated shadcn — don't hand-edit).

Config, not hard-coding: brand → `lib/config/site.ts`, copy → `lib/config/marketing.ts`,
plans/pricing/quotas → `lib/billing/plans.ts`.

Storage bytes go through the driver in `lib/storage` (`StorageDriver`: put/get/delete) via
`services/objectService.ts` and the `objects` index table — **don't call Google Drive directly** from new
object/storage features. To change backend, add a driver in `lib/storage/` and register it in its `index.ts`.
The object-storage REST API lives at `app/api/v2/objects/[[...key]]/route.ts` (API-key auth + `hasScope`).

## Auth quick reference

- Browser: NextAuth Credentials (JWT). Get user with `getUserSession()` → `{id,name,username,role}`.
- Programmatic: API key via `Authorization: Bearer <key>` or `X-API-Key`, resolved by `apiRoute`.
- Folder access: `driveServices.isDescendantOf(fileId, rootId)`; admins bypass. Storage is billed to the
  folder's owner (root folder named `user-<owner>`).
- Browser↔Supabase (Realtime/RLS): the NextAuth user gets a minted Supabase JWT from
  `/api/v2/realtime-token` (needs `SUPABASE_JWT_SECRET`); RLS scopes rows by the `username` claim; server
  uses service-role (bypasses RLS). **Never enable RLS on a table the anon client reads** (e.g. `users`).
  See `docs/REALTIME_AND_RLS.md`.

## Data / migrations

Schema source of truth: `supabase_schema.sql`. When you add/alter tables, **also** add a migration file
in `supabase/migrations/<YYYYMMDD>_<name>.sql`, and add a typed module in `lib/supabase/db/`.

---

## Commands

```bash
pnpm dev                 # Next dev (webpack)
pnpm build               # production build (the real validator)
pnpm test                # jest unit/feature/api suites (integration excluded by default)
pnpm test:coverage
pnpm lint                # eslint
pnpm format              # prettier
pnpm worker:url-uploads  # run the BullMQ URL-upload worker (needs REDIS_URL, .env.local)
npx tsc --noEmit         # typecheck (fast gate; repo is strict)
```

Pre-commit (Husky + lint-staged) runs eslint --fix + prettier on staged files.

## Before you finish a change

- `npx tsc --noEmit` clean, and `pnpm test` green.
- No new module-level mutable state; no new hand-rolled route responses.
- New tables have a migration + `lib/supabase/db/` module + `supabase_schema.sql` update.

## Known liabilities (don't replicate; fix opportunistically)

- `throw new Error(error)` (double-wrap → `[object Object]`): use `throw error` or `getErrorMessage`.
- The `drive/[[...id]]` route is being strangled into `_*.ts` handler modules — continue that, don't reverse it.
- `api_keys.scope` is enforced via `hasScope()`; new API-key routes should scope-check (see the objects route).
