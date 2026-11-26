# Kalvi — setup guide

Follow these steps to run Kalvi on your own machine. Full details are in `README.md`.

## 1. Install the tools

- **Node.js 20 or newer:** https://nodejs.org (the LTS version). npm comes with it.
- **A PostgreSQL database.** The easiest option is a free **Supabase** project: https://supabase.com.
- **LibreOffice** (for PowerPoint files in the LMS viewer): https://www.libreoffice.org. Without it, PPT files can only be downloaded.

Check the installation:

```bash
node -v    # v20.x or newer
npm -v     # 10.x or newer
```

## 2. Install the dependencies

Unzip the folder, open a terminal **inside it**, and run:

```bash
npm install
```

This installs everything for both `server/` and `client/`. It takes a few minutes.

## 3. Create the environment files

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

On Windows Command Prompt, use `copy server\.env.example server\.env` and `copy client\.env.example client\.env`.

Open **`server/.env`** and fill in:

| Variable | What to put |
|---|---|
| `DATABASE_URL` | Your Postgres connection string. On Supabase: Project → **Connect** → *Session pooler* (port 5432). **Add `?schema=kalvi` to the end.** |
| `DIRECT_URL` | The same value as `DATABASE_URL`. |
| `BETTER_AUTH_SECRET` | Any long random text of 32+ characters. Generate one with: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | *Optional.* Used for file storage. Leave them empty and files are saved in `server/uploads/`. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | *Optional.* Used to send real email (https://resend.com). Leave them empty and every email is printed in the terminal instead. |
| `MAIL_DEV_ALLOWLIST` | *Optional.* While testing, real email only goes to these addresses, for example `you@college.edu,@college.edu`. |
| `DEMO_NOW` | Pins the app's date to the sample data's date (1 Oct 2026). **Clear it** to use today's real date. |

Leave the other values as they are.

`client/.env` doesn't need any changes.

> Never share or commit the `.env` files. They contain your passwords and keys.

## 4. Create the database tables and sample data

```bash
npm run db:deploy    # creates all tables
npm run db:seed      # adds the sample college "Meridian" with demo people
```

## 5. Run it

```bash
npm run dev
```

Then open **http://localhost:3000**.

- The web app runs on port 3000 and the API on port 4000. Keep this terminal open.
- To stop it, press `Ctrl + C`.

## 6. Sign in

Every demo account uses the password **`Kalvi@2026`**.

| Who | Email |
|---|---|
| Platform super admin (creates colleges) | arun.kumar@kalvi.app |
| College admin | priya.raman@meridian.edu.in |
| HOD (CSE) | meena.krishnan@meridian.edu.in |
| Placement officer | karthik.v@meridian.edu.in |
| Student | deepika.m23@meridian.edu.in |

The sign-in page also shows a **"Explore a demo account"** list for one-click sign-in while testing.

To set up **your own college**, sign in as the platform super admin and create the college. The college admin gets an invite email (printed in the terminal if email isn't configured). After that, the college admin builds the structure under **Institution → Academic structure**: degrees, then departments, then batches, then sections.

## Common problems

| Problem | Fix |
|---|---|
| `Invalid server environment` on start | A required value in `server/.env` is missing. The message names it. |
| `Can't reach database server` | Check `DATABASE_URL`. On Supabase, use the **Session pooler** string (port 5432) and make sure `?schema=kalvi` is at the end. |
| Port 3000 or 4000 already in use | Close the other program using it, or restart the computer. |
| Page looks outdated after an update | Hard-refresh the browser: `Ctrl + Shift + R`. |

## Production build (optional)

```bash
npm run build
cd server && node --env-file=.env dist/index.js     # API on :4000
# in a second terminal, from the project folder:
npm run start -w client                             # web on :3000
```

In production, set `NODE_ENV=production`, use your real domain in `CLIENT_ORIGIN` and `BETTER_AUTH_URL`, and leave `ENABLE_PERSONA_SWITCHER` empty.
