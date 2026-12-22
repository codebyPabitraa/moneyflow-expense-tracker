# MoneyFlow — Expense & Budget Tracker (Full-Stack)

A complete, colorful expense tracker: a static frontend, a JSON API, accounts with sessions, a database, optional Groq AI advisor, and an admin **Usage Analytics** dashboard that shows who is using the site right now.

```
Browser (public/*.html, app.js, styles.css)
   |  fetch('/api/...') with session cookie
   v
API layer (api/*.js)  <-- same handlers run locally (Express) and on Vercel (serverless)
   |  SQL (lib/db.js)
   v
Database: Postgres in production (DATABASE_URL)  /  SQLite locally (./data/moneyflow.db)
```

## Run locally (Windows PowerShell)

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Money Management\app-dynamic"
npm install
Copy-Item .env.example .env   # then edit .env and add your GROQ_API_KEY
npm start
```

Open http://localhost:3000

No database setup needed locally: the app creates `./data/moneyflow.db` (SQLite via Node's built-in `node:sqlite`).

Dev mode with auto-restart:

```powershell
npm run dev
```

## Accounts, cloud sync, and admin usage analytics

- **Guests** can use the whole tracker; data stays in the browser's `localStorage`.
- **Sign in / Create account** (top-right button or Settings): data is then synced to the database (`/api/data`) and follows you across devices.
- **The first account registered becomes the admin.** (Or set `ADMIN_EMAIL=you@example.com` in env vars.) Admins get a **Usage (Admin)** page in the sidebar.
- The Usage page shows: registered users, active users/visitors in the last 15 minutes, page views today, unique visitors, AI questions, a 14-day bar chart, recent activity, the full user list with last login / last seen / saved data, and recent AI questions.

How "is somebody using my website" is tracked:
- Every page load sends `POST /api/track {type:'pageview', visitorId}` (anonymous random id stored in the browser).
- Each sidebar page you open sends `{type:'view'}`; logins/registrations/logouts are logged by `/api/auth`; AI questions are logged by `/api/chat`.
- All of it lands in the `events` and `chat_logs` tables and is summarised by `GET /api/admin` (admin only).

## API reference

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | – | API + database health check |
| GET | `/api/auth` | optional | Current signed-in user (or `null`) |
| POST | `/api/auth` | – | `{action:'register'\|'login'\|'logout', email, password, name?}` |
| GET | `/api/data` | user | Load your saved budget state |
| POST | `/api/data` | user | Save your budget state `{state}` (max 5 MB) |
| POST | `/api/track` | optional | `{type:'pageview'\|'view'\|'event', path, visitorId, meta?}` |
| POST | `/api/chat` | optional | `{question, state?, month?, visitorId?}` → `{mode, answer}` |
| GET | `/api/admin` | admin | Usage analytics (session admin, or `x-admin-key: $ADMIN_KEY`) |

Security basics: passwords hashed with `scrypt` (salt per user), sessions are random 256-bit tokens stored hashed in the DB, cookie is `HttpOnly; SameSite=Lax; Secure` on HTTPS, per-IP rate limits on login/register/chat/track, all SQL uses parameterised queries, data is per-user (user A cannot read user B's rows).

## Enable Groq AI chat

Create `.env` (copy from `.env.example`) and set:

```
GROQ_API_KEY=your_groq_api_key_here
LLM_MODEL=openai/gpt-oss-120b
```

The server loads `.env` automatically via `dotenv`. If the key is missing the AI Advisor still works in rule-based mode. Never commit `.env` — it is gitignored.

## Deploy on Vercel

1. Import the GitHub repo in Vercel (or run `vercel --prod` from this folder).
2. Create a **free Postgres database** — Neon (https://neon.tech) or Supabase (https://supabase.com) — and copy its connection string (`postgresql://...?...sslmode=require`).
3. Add environment variables in Vercel (Project → Settings → Environment Variables, or `vercel env add NAME --environment production`):
   - `DATABASE_URL` = Postgres connection string (**required** for accounts/sync/analytics in production)
   - `GROQ_API_KEY` = your Groq key (optional, for LLM answers)
   - `LLM_MODEL` = `openai/gpt-oss-120b` (optional)
   - `ADMIN_EMAIL` = your email (optional; the first registered user is admin anyway)
4. Redeploy: `vercel --prod --yes` (or redeploy from the dashboard).
5. Open the site, click **Sign in → Create account**, register as the first user → you are the admin → **Usage (Admin)** appears in the sidebar.

`vercel.json` maps `/api/*` to `api/*.js` serverless functions and serves everything else from `public/`. On Vercel the database is the only persistent storage; the filesystem is not used.

## Project structure

```
public/            frontend: index.html, app.js, styles.css
api/               serverless API handlers (auth, data, track, admin, chat, health)
lib/               shared backend: db.js (Postgres/SQLite), auth.js, events.js, util.js
server.js          local Express server mounting the same api/* handlers
vercel.json        Vercel builds/routes (api/*.js + public/**)
.env.example       template for environment variables
data/              local SQLite database (gitignored, created on first run)
```

## Notes

- Bill attachments are stored as base64 inside your state; keep images small.
- Export a JSON backup from Settings anytime (works for guests and signed-in users).
- `.env`, `data/`, `data.json`, and `.vercel/` are gitignored.
