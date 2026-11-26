# Moving the Kalvi database off Tokyo (plan, 2026-10-20)

## Why it is slow
- The API talks to Supabase in **Tokyo** (`aws-0-ap-northeast-1`, session pooler :5432). Measured today: **~174 ms per query round trip** (first query on a new connection ~1.5 s).
- A screen that runs 10 queries one after another spends ~1.7 s just waiting on the network. Caching (access/user rows 30 s, better-auth cookie 60 s) hides some of this, not all of it.
- The data is tiny: schema `kalvi` = **13 MB, 67 tables**, Postgres **17**. Moving it takes minutes.

## What ties the app to Supabase (checked)
| Thing | Uses Supabase? | Effect of the move |
|---|---|---|
| Tables (`kalvi` schema, incl. `_prisma_migrations`) | yes | dumped and restored as-is — migration history comes along |
| Sign-in (better-auth) | no — its own tables in `kalvi` | moves with the data; sessions keep working |
| Extensions / Supabase `auth`, `storage`, `realtime` schemas | not used | nothing to do |
| File uploads | no — `STORAGE_DRIVER=local` | nothing to do (`SUPABASE_URL` points at a *different* project, only for `STORAGE_DRIVER=supabase`) |
| Raw SQL | 2 `$queryRaw` calls, plain Postgres | nothing to do |

## Options
| | Round trip | Good for | Cost / catch |
|---|---|---|---|
| **A. Local Postgres in Docker** (recommended for development) | < 1 ms | day-to-day dev, demo resets, scripts (the Meridian reset drops from minutes to seconds) | only on this PC; back it up yourself; others can't reach it |
| **B. New Supabase project in Mumbai** (`ap-south-1`) | ~20–40 ms from South India (estimate) | a shared / hosted copy, later production | Supabase can't move a project's region — it's a new project with a new password; the free tier pauses idle projects |
| Keep Tokyo | ~174 ms | — | stays slow |

Suggested: **A now** (Docker is already installed) and **B when the app needs to be online for others**. Both use the same dump below.

## Steps (A — local Postgres)
`pg_dump` / `psql` are not installed, so the steps run them from the `postgres:17` Docker image. Stop `npm run dev` first so nothing is written after the dump.

1. **Start Postgres 17** (data kept in the `kalvi-pgdata` volume):
   ```bash
   docker run -d --name kalvi-db --restart unless-stopped -e POSTGRES_PASSWORD=kalvi -p 5432:5432 -v kalvi-pgdata:/var/lib/postgresql/data postgres:17
   ```
2. **Dump the `kalvi` schema from Tokyo.** Use the `DIRECT_URL` from `server/.env` **without** its `?schema=…&connect_timeout=…` part (those are Prisma-only and `pg_dump` rejects them):
   ```bash
   docker run --rm -v "$PWD/server/backups:/out" postgres:17 pg_dump "postgresql://postgres.<project>:<password>@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres" --schema=kalvi --no-owner --no-privileges -Fc -f /out/kalvi-2026-10-20.dump
   ```
3. **Restore it locally:**
   ```bash
   docker run --rm -v "$PWD/server/backups:/out" postgres:17 pg_restore --no-owner --no-privileges -d "postgresql://postgres:kalvi@host.docker.internal:5432/postgres" /out/kalvi-2026-10-20.dump
   ```
4. **Point the server at it.** Keep the Tokyo lines as comments in `server/.env` (that's the rollback), then:
   ```
   DATABASE_URL="postgresql://postgres:kalvi@localhost:5432/postgres?schema=kalvi&connection_limit=8"
   DIRECT_URL="postgresql://postgres:kalvi@localhost:5432/postgres?schema=kalvi"
   ```
5. **Check:** in `server/`, `npx dotenv -e .env -- prisma migrate status` should say the database schema is up to date. Then `npm run dev`, sign in as `priya.raman@meridian.edu.in` / `123`, and open People, Hall booking and Placement.
6. **Afterwards:** migrations work the same way (`prisma migrate deploy` against the new `DIRECT_URL`). Delete the `.dump` file once you're happy; it holds everyone's data.

## Steps (B — Supabase Mumbai)
1. You create a new project in the Supabase dashboard, region **South Asia (Mumbai) – ap-south-1**, and copy its **Session pooler** connection string (port 5432).
2. Same dump as step 2 above.
3. Restore into the new project: same `pg_restore` command, with the Mumbai session-pooler URL instead of `host.docker.internal`.
4. In `server/.env`, set `DATABASE_URL` = Mumbai session pooler `…:5432/postgres?schema=kalvi&connect_timeout=30&pool_timeout=30&connection_limit=8` and `DIRECT_URL` the same without the pool settings. Then check as in steps 5–6 above.
5. Once it has run fine for a while, pause or delete the Tokyo project.

## Rollback
Put the old `DATABASE_URL` / `DIRECT_URL` back and restart. Tokyo is never changed by these steps, but anything written after the switch exists only in the new database.
