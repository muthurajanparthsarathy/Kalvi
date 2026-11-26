# Kalvi — multi-tenant college platform

A common core every college shapes once (academic structure, people, roles & access, terminology, notifications, audit) and modules that plug into it without copying a single person. **Placement** is fully built; **LMS, Leave, Events, Hall booking, Hostel** are registered modules (permissions, roles, widgets, settings) whose screens ship later.

The approved clickable prototype in `kalvi-prototype/` is the source of truth for UI, flows and copy.

```
client/   Next.js 15 (App Router) · TypeScript strict · Tailwind v4 (Inset tokens) · TanStack Query · RHF + Zod
server/   Express 5 · TypeScript strict · Prisma 6 (Supabase Postgres) · Better Auth · Zod · pino · node-cron
docs/     PLAN.md, TEST-CHECKLIST.md
```

The browser only talks to `:3000`; Next rewrites `/api/*` to the API on `:4000`.

---

## Quick start (local)

Requirements: **Node 20+**, a Postgres database (Supabase recommended), npm 10.

```bash
npm install
cp server/.env.example server/.env   # then fill in real values (never commit it)
cp client/.env.example client/.env   # optional — defaults to http://localhost:4000
npm run db:deploy                    # apply migrations
npm run db:seed                      # sample data that matches the prototype
npm run dev                          # API :4000 + web :3000
```

Open http://localhost:3000.

The public homepage is the Kalvi landing page, with a complete animated hall booking lifecycle, PPT/PDF learning resources and contextual notes, coding examples, six coding-platform profile previews, role-based skill-gap comparisons, a scored sample assessment, and reports with sample CSV export. The page also covers placements, the shared campus core and the planned module roadmap. Walkthroughs play while visible and support pause/replay; reduced-motion preferences disable autoplay. Login buttons open `/sign-in`; protected college and platform routes still require a session. All landing walkthroughs use illustrative sample data and do not create real bookings or placement records. Marketing components and their scoped styles live in `client/src/components/marketing/` and use locally bundled fonts.

### Demo accounts (dev seed only)

The seed sets a demo password on persona accounts — `Kalvi@2026` unless you set `SEED_PASSWORD`. It refuses to run with `NODE_ENV=production` unless `SEED_FORCE=1`.

| Persona | Email |
|---|---|
| Super Admin | arun.kumar@kalvi.app |
| College Admin | priya.raman@meridian.edu.in |
| HOD (CSE) | meena.krishnan@meridian.edu.in |
| Placement Officer | karthik.v@meridian.edu.in |
| Faculty | kavya.p@meridian.edu.in |
| Student | deepika.m23@meridian.edu.in |

With `ENABLE_PERSONA_SWITCHER=1` (never in production) the user menu (bottom-left) switches between these without a password.

### Dev conveniences
- **Email:** leave `SMTP_HOST` empty and every email (with its action links) is printed to the server console. Addresses on the reserved `.invalid` TLD simulate a bounce.
- **Clock:** `DEMO_NOW=2026-10-01T12:30:00+05:30` makes business "now" start at the prototype's date (it then advances in real time).
- **Storage:** without `SUPABASE_URL`/`SUPABASE_SECRET_KEY`, files go to `server/uploads/` behind HMAC-signed URLs.
- The seed prints two participation email links (Deepika, Mohammed Faizal) so you can walk the email flow immediately.

---

## Environment

### server/.env

| Variable | Purpose |
|---|---|
| `NODE_ENV` | `development` / `production` |
| `PORT` | API port (default 4000) |
| `LOG_LEVEL` | pino level (`info`, `debug`, …) |
| `CLIENT_ORIGIN` | Public web origin, used for CORS and email links (e.g. `https://app.kalvi.in`) |
| `DATABASE_URL` | Postgres URL used at runtime (Supabase transaction pooler: add `?pgbouncer=true&schema=…`) |
| `DIRECT_URL` | Direct / session-pooler URL used by migrations |
| `BETTER_AUTH_SECRET` | 32+ random characters — signs sessions and file URLs |
| `BETTER_AUTH_URL` | Public base URL the browser uses (same as `CLIENT_ORIGIN`) |
| `AUTH_SIGNIN_LIMIT_PER_MINUTE` | Sign-in attempts per IP per minute (default 5) |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | Server-side Storage (private bucket + signed URLs) |
| `SUPABASE_BUCKET` | Bucket name (default `kalvi-private`, created on first use) |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Resend (used first when the key is set). The from-domain must be verified in Resend |
| `MAIL_DEV_ALLOWLIST` | Non-production only: comma-separated addresses / `@domains` that get real email; everything else prints to the console |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Nodemailer fallback; no Resend key and empty host = console mode |
| `DEMO_NOW` | Optional fixed business start time |
| `APP_TIMEZONE_DEFAULT` | Default college timezone (`Asia/Kolkata`) |
| `ENABLE_PERSONA_SWITCHER` | `1` to enable the dev switcher (ignored in production) |
| `SEED_PASSWORD` | Optional — demo password the seed sets |

The server validates the environment at boot and prints only the *names* of missing/invalid keys — never values.

### client/.env

| Variable | Purpose |
|---|---|
| `API_ORIGIN` | Where Next proxies `/api/*` (default `http://localhost:4000`). Resolved at **build** time. |

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (tsx watch) + web (next dev) together |
| `npm run typecheck` | Strict type check of both apps |
| `npm run build` | Production build of both apps |
| `npm run db:deploy` | Apply migrations (`prisma migrate deploy`) |
| `npm run db:migrate` | Create/apply migrations interactively (dev) |
| `npm run db:seed` | Wipe + seed sample data (dev only) |

---

## Deploy

Two images, built from the repository root:

```bash
docker build -f server/Dockerfile -t kalvi-server .
docker build -f client/Dockerfile --build-arg API_ORIGIN=http://kalvi-server:4000 -t kalvi-client .
```

or `docker compose up --build` (uses `server/.env`).

- The **server** container runs `prisma migrate deploy` on start, then `node dist/index.js`. If you run several replicas, run migrations from one (or as a release step) and start the rest with `node dist/index.js`.
- The **client** is a Next.js standalone server (`node client/server.js`). `API_ORIGIN` is baked into the rewrites at build time — point it at the API's internal address.
- Put both behind HTTPS on one public origin (e.g. `https://app.example.com` → client:3000). Set `CLIENT_ORIGIN` and `BETTER_AUTH_URL` to that origin. Session cookies are `Secure` + `HttpOnly` in production.
- Scheduled jobs (participation reminders every 15 min, nightly platform rollups) run inside the API process via node-cron + the `jobs` table — no Redis. Jobs are claimed with an optimistic lock, so multiple replicas are safe.

---

## Architecture

### Multi-tenancy
Shared database; every tenant-owned table has `college_id`. The tenant comes **only** from the session. Services use `forTenant(collegeId)` — a Prisma client extension that injects `collegeId` into every where/create on tenant models. Client-sent college ids are never trusted.

### Auth
Better Auth (email + password, sign-up disabled, httpOnly cookies `kalvi.*`). Accounts are created by admins and activated through **signed, single-use, expiring invite tokens** (only the SHA-256 hash is stored). Password reset uses Better Auth's flow. Sign-in is rate-limited per IP.

### Roles & permissions
- Permissions = module × resource × action (`view, create, edit, delete, approve, export`), declared by module manifests.
- Roles hold a per-module **level** (None / View / Contribute / Manage / Full → action sets) plus individual overrides, marked **custom** against the role's template.
- Each role has a **data scope**: Own / Section / Department / Degree / College, applied by `userScopeWhere()` / `inScope()`.
- The server enforces everything with `requirePermission(resource, action)` + scope filters; the client only hides UI. College Admin always has full access and can't be edited.

### Module contract
Each module lives in `server/src/modules/<key>/manifest.ts` and is discovered at boot — **adding a module needs no core change**. A manifest declares:

- `resources` → permissions; `roleTemplates` → system/custom roles and grants
- `widgets` + `widgetProviders` → Home tasks, metrics, sections, agenda, headline
- `participationStates` and participation hooks (directory column, inspector track, opt-out)
- `terminologyKeys`, `settingsSchema` (Zod) + `defaultSettings`, `notificationEvents`
- `nav` (with audience), `hooks` (`onUserCreated`, `onModuleEnabled`, `onStructureChanged`, `readiness`, `setupState`), `jobs`, `schedules`
- `router` (mounted at `/api/<key>` behind tenant + module gates) and an optional `publicRouter` (email-link routes)

`server/src/core/modules/stub.ts` turns a short definition into a registered "screens later" module (LMS, Leave, Events, Hall booking, Hostel).

### Placement participation
Eligible students (Placement enabled + batch in the active season) get one invitation with **Willing / Not willing** links. Status flow: Not decided → Interested | Not interested → Registered → Verified (HOD / coordinator, department-scoped) → Approved (Placement Officer). Every change goes through one function that writes the row, an append-only event, and an audit entry. Students are never deleted when they opt out — only Placement hides; every other module stays.

### Conventions
- Errors: `{ error: { code, message, details } }`; Zod on every input; Prisma only (no raw SQL).
- Lists: `page`, `pageSize`, `sort`, `dir`, `q` + resource filters.
- Clock: business code uses `clock.now()` (honours `DEMO_NOW`), never `new Date()`.
- Audit log: every create/update/delete and every participation change (actor, college, entity, before/after, source, IP, time).
- Terminology: `useTerm()` on the client; `termsFor()` on the server for emails and exports.

---

## Troubleshooting
- **"Invalid server environment"** at boot — the listed keys are missing or malformed in `server/.env`.
- **Emails not arriving** — with `SMTP_HOST` empty they're printed to the server console (look for `EMAIL (dev mode`).
- **Signed out immediately in production over plain HTTP** — production cookies are `Secure`; serve over HTTPS.
- **A Supabase pooler URL fails in migrations** — use the session pooler / direct connection in `DIRECT_URL`.
