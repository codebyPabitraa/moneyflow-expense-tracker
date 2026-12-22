# MoneyFlow — Project Report: What Was Built & What We're Facing

> Last updated: 23 December 2026
> This file explains (1) the complete work done to turn MoneyFlow into a full-stack app, (2) the current open problems, and (3) the next steps.
> All URLs are collected in a separate file: [`LINKS.md`](./LINKS.md).
> No secrets are written here — keys/passwords live only in `.env` and Vercel Environment Variables.

---

## 1. What MoneyFlow is now

A full-stack expense & budget tracker:

- **Frontend:** single-page app in `public/` (`index.html`, `app.js`, `styles.css`) — 50/30/20 budget dashboard, income, expenses, loans, relocation planner, goals, bills, 6-month plan, AI advisor, settings, JSON backup.
- **Backend API:** serverless functions in `api/` (same handlers run in Express locally and on Vercel in production).
- **Database:** Postgres in production (Neon, free plan, attached through the Vercel Marketplace integration); SQLite locally via Node's built-in `node:sqlite` (`./data/moneyflow.db`) so local setup needs zero configuration.
- **Accounts & sync:** email + password registration/login, session cookies, per-user cloud-synced budget state.
- **AI Advisor:** Groq LLM (`openai/gpt-oss-120b`), with a rule-based fallback when no key is configured.
- **Usage Analytics (Admin):** a dashboard that shows who is using the site right now.
- **Live URL:** https://app-dynamic.vercel.app (Vercel project `app-dynamic`, team `pabi1234810s-projects`)
- **Code:** https://github.com/codebyPabitraa/moneyflow-expense-tracker (branch `main`)

---

## 2. Architecture

```
Browser  (public/index.html + app.js + styles.css)
   │   fetch('/api/...')  +  HttpOnly session cookie  mf_session
   ▼
API layer  (api/*.js — Vercel serverless functions, or mounted in server.js for local dev)
   │   parameterised SQL
   ▼
lib/db.js  →  Postgres  when DATABASE_URL / POSTGRES_URL is set   (production / Neon)
           →  SQLite    otherwise, file ./data/moneyflow.db       (local dev)
```

### Files

| Path | Role |
|---|---|
| `public/index.html` | App shell, all pages, account chip, auth modal, Usage (Admin) page |
| `public/app.js` | Frontend logic: state, rendering, auth, cloud sync, tracking, usage dashboard |
| `public/styles.css` | Original theme + appended colorful refresh + new components |
| `api/auth.js` | `GET` current user; `POST` register / login / logout |
| `api/data.js` | `GET` / `POST` the signed-in user's budget state |
| `api/track.js` | `POST` anonymous page-view / view / event tracking |
| `api/admin.js` | `GET` usage analytics (admin session or `x-admin-key`) |
| `api/chat.js` | `POST` AI advisor question (Groq or rule-based fallback), logs the chat |
| `api/health.js` | API + database health check |
| `lib/db.js` | Database adapter (Postgres ↔ SQLite), schema creation, query helpers |
| `lib/auth.js` | scrypt password hashing, session tokens, cookie helpers, `requireUser` / `requireAdmin` |
| `lib/events.js` | Helper to insert activity events |
| `lib/util.js` | JSON body parsing, rate limiting, response helpers |
| `server.js` | Local Express server: mounts the same `api/*` handlers, serves `public/` |
| `vercel.json` | Builds `api/*.js` with `@vercel/node`, serves `public/**` statically, maps `/api/*` → `api/*.js` |
| `.env.example` | Template for environment variables (no secrets) |
| `.gitignore` | Ignores `node_modules/`, `.vercel/`, `data/`, `data.json`, `.env`, `.env.local` |
| `README.md` | Generic setup + deployment docs |

---

## 3. Database schema (auto-created on first run)

| Table | Purpose |
|---|---|
| `users` | `id`, `email`, `name`, `password_hash`, `role` (`admin`/`user`), `created_at`, `last_login_at`, `last_seen` |
| `sessions` | `id`, `user_id`, `token_hash`, `created_at`, `expires_at`, `last_seen` (30-day sessions) |
| `user_data` | `user_id`, `state` (JSON text of the whole budget state), `updated_at` |
| `events` | `id`, `user_id` (nullable), `visitor_id`, `type` (`pageview`/`view`/`event`/`login`/`register`/`logout`/`chat`), `path`, `meta`, `created_at` |
| `chat_logs` | `id`, `user_id` (nullable), `visitor_id`, `question`, `mode` (`llm`/`rule`), `created_at` |

Schema creation is idempotent (`CREATE TABLE IF NOT EXISTS`) and runs lazily on the first query, so the Neon database was populated automatically the first time the live API was called.

---

## 4. The process — step by step

### Stage A — Original static app (earlier work)

1. Built a single-page expense tracker in `public/` (budget dashboard, expenses, loans, relocation, goals, bills, settings, 6-month plan) with a rule-based AI advisor.
2. Added a small backend for AI: `api/chat.js` calling Groq. Fixed:
   - PowerShell `Out-File` added UTF-8 BOMs that broke `package.json` parsing on Vercel → stripped BOMs.
   - `/api/chat` routing on Vercel → changed route to `/api/(.*)` → `/api/$1.js`.
   - Groq model `llama-3.3-70b-versatile` returned 404 → default model switched to `openai/gpt-oss-120b`; invalid `LLM_MODEL` values now ignored.
   - `.env` loading locally via `dotenv`; added `.env.example`; made README generic (no personal details).
3. Deployed via Vercel CLI (`vercel --prod --yes`) and set `GROQ_API_KEY` + `LLM_MODEL` in the Vercel project.

### Stage B — Full-stack upgrade (this work)

**Backend**

1. Designed the shared handler structure: each endpoint is a plain `(req, res)` module in `api/`; `server.js` mounts them on Express for local dev, Vercel runs them as serverless functions.
2. `lib/db.js`:
   - Uses Postgres (`pg`) when `DATABASE_URL` / `POSTGRES_URL` exists, otherwise SQLite (`node:sqlite`) at `data/moneyflow.db`.
   - Neutral SQL with `?` placeholders converted to `$1…$n` for Postgres; ISO timestamp strings; `substr(created_at,1,10)` for daily grouping.
   - Auto-creates tables.
3. `lib/auth.js`: scrypt password hashing with per-user salt; random 256-bit session tokens stored **hashed** in the DB; cookie `mf_session` (`HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 30 days).
4. `api/auth.js`: register / login / logout / current user. **First registered account becomes `admin`** (or any email listed in `ADMIN_EMAIL`). Rate-limited. DB errors return a friendly `503` ("Accounts are temporarily unavailable").
5. `api/data.js`: per-user state load/save (max 5 MB). User A can never read user B's data.
6. `api/track.js`: anonymous tracking using a random browser `visitorId` stored in `localStorage` (`moneyflow_visitor`).
7. `api/events` helpers: pageview, view, login, register, logout, signup/signin events, chat logs.
8. `api/admin.js`: aggregates usage:
   - totals: users, signups today, active users in last 15 min, active visitors in last 15 min, page views today/total, unique visitors today, chats today/total, logins today
   - 14-day daily series (pageviews, visitors, chats)
   - recent events, user list (role, joined, last login, last seen, views, chats, has saved data), recent chat questions
   - access: admin session cookie **or** `x-admin-key: $ADMIN_KEY`.
9. `api/chat.js`: now accepts signed-in users (or guests), loads saved state from the DB when `body.state` is absent, rate limit 40/min, logs each question to `chat_logs` + `events`.
10. `api/health.js`: returns `{ok, db, time}`.
11. Rewrote `server.js`: dotenv, Express JSON (5 MB), mounts `/api/auth|data|track|admin|chat|health`, `/api` index, static `public/`.
12. Added `pg` dependency; updated `package.json`, `.env.example`, `.gitignore` (added `data/`), `.env` comments, and README (architecture, API reference, free Postgres setup, env vars, security notes).

**Frontend**

1. `public/index.html`:
   - Sidebar: hidden `Usage (Admin)` nav item (`#navUsage`).
   - Topbar: account chip (`#accountBtn`, avatar, label).
   - Settings: "Account & Cloud Sync" panel (signed-in vs guest text, Sign in / Sign out buttons).
   - New `#page-usage` admin page: KPI cards, 14-day bar chart, recent activity table, registered users table, recent AI questions table, refresh button.
   - New auth modal: Sign in / Create account tabs, name/email/password, error area, close.
2. `public/app.js`:
   - `loadState()`: ask `GET /api/auth` → if signed in, load `GET /api/data` (cloud first, upload local data if cloud is empty); guests stay localStorage-only.
   - `saveState()`: local cache + debounced cloud sync when signed in ("Saving to cloud..." → "Synced to cloud").
   - Auth UI: account chip, modal state, `renderAuthUI()`, `submitAuth()`, `signOut()`.
   - Tracking: `track('pageview')` on load; `track('view')` on page navigation; signup/signin events; chat requests include `visitorId`.
   - `renderUsage()`: fetches `/api/admin` and fills KPI cards, 14-day bars, activity, users, AI questions.
   - Fixed two pre-existing bugs found during testing: `num(...)` undefined in the 6-month plan (renamed to `parseNum`) and `('.quick-q')` → `$$('.quick-q')`.
3. `public/styles.css`: appended a colorful theme layer — indigo→violet→pink gradient sidebar/buttons/headings, colourful KPI cards with gradient top bars, gradient panels, auth modal, account chip, usage page bars/tables, pills, hover lifts, responsive tweaks.

**Testing (local, before deploy)**

- API tests on `PORT=3110` with fresh SQLite: health 200, anonymous `/api/admin` 403, register → admin, me, save/load data, track, chat `mode: llm`, admin stats 200, bad login 401, logout, login.
- Isolation test: second user gets `role: user`, 403 on `/api/admin`, separate data from admin.
- Real headless-Chrome end-to-end test (`test_e2e.js`): guest → open auth modal → register → "Admin" chip + Usage nav appears → Usage page renders stats/events/users → add expense → "Synced to cloud" → reload → still signed in with the expense → Usage updates → sign out. **0 JavaScript errors.**
- `node --check` on all changed JS files; JSON validation of `package.json` / `vercel.json`.

**Commit, push, deploy**

- Committed as `d09e55b` ("Add full-stack backend: accounts, sessions, Postgres/SQLite database, cloud sync, activity tracking, admin usage dashboard; colorful UI refresh; fix plan6 num bug") and pushed to `origin/main`.
- Deployed with `vercel --prod --yes` → live at https://app-dynamic.vercel.app.
- After the first deploy, `GET /api/health` returned `503 EROFS: read-only file system mkdir '/var/task/data'` because no `DATABASE_URL` existed yet, and although `/api/chat` worked (`mode: llm`), registration returned *"Accounts are temporarily unavailable"*.

### Stage C — Cloud database (Neon via Vercel Marketplace)

1. Established that only the owner can accept the Neon Marketplace terms on the Vercel team. Vercel CLI commands used:
   - `vercel --non-interactive integration accept-terms neon --yes` (owner accepted terms)
   - `vercel --non-interactive integration add neon --environment production --name moneyflow-db --json`
2. The Neon integration created a free Postgres DB named `moneyflow-db` and injected `DATABASE_URL` and related `PG*`/`POSTGRES_*` variables into the Vercel project (production).
3. Redeployed; verified live:
   - `GET /` → 200, new UI present (`accountBtn`, `page-usage`)
   - `GET /api/health` → `{"ok":true,"db":"postgres"}`
   - `GET /api/auth` → `{ok:true, user:null, db:"postgres", cloud:true}`
   - `GET /api/admin` (anonymous) → 403
   - Postgres tables created automatically: `chat_logs`, `events`, `sessions`, `user_data`, `users`
   - `events` already contained real `pageview` rows.
4. Did **not** register a test account in production, on purpose: the first account registered becomes the admin and should be the owner. Owner opened the live site, registered, and confirmed **"working"**.

---

## 5. How tracking answers "is somebody using my website?"

| Action | Where it's recorded |
|---|---|
| Every page load | `POST /api/track {type:'pageview', visitorId}` → `events` |
| Opening a sidebar page | `POST /api/track {type:'view', meta:{view: page}}` → `events` |
| Register / login / logout | `api/auth.js` inserts `register`/`login`/`logout` events, updates `last_login_at` / `last_seen` |
| AI question | `api/chat.js` inserts into `chat_logs` and `events` (`type:'chat'`) |

Admin sees all of it on the **Usage (Admin)** page, which calls `GET /api/admin`:
registered users, active users/visitors in the last 15 minutes, page views today, unique visitors today, all-time totals, AI questions, 14-day bar chart, recent activity feed, per-user last login / last seen / views / chats / whether data is saved, and recent AI questions.

Guest visitors are identified only by a random `visitorId`; signed-in activity is linked to the user's account.

---

## 6. Problems we are facing right now

### Problem 1 — Vercel GitHub auto-deploy (`vercel git connect` fails) — **OPEN**

- **Symptom:** `vercel git connect` (and `vercel git connect https://github.com/codebyPabitraa/moneyflow-expense-tracker.git --yes`) returns:
  `Couldn't find Git repository https://github.com/codebyPabitraa/moneyflow-expense-tracker.` / *"The repository "moneyflow-expense-tracker" couldn't be found."*
- **Ruled out:** the repo exists on GitHub and `git push origin main` works; the branch is `main`; the same error occurs with the explicit `.git` URL, so it is not a typo or remote-config issue.
- **Likely cause:** the Vercel GitHub App is not installed for / not granted access to `codebyPabitraa/moneyflow-expense-tracker`, or the GitHub account connected in Vercel's Authentication settings is not `codebyPabitraa`.
- **Tried:** CLI `vercel git connect` (both forms). The local auth check for a CLI token file was inconclusive (no `auth.json` at the expected AppData path); this needs the browser.
- **What the owner must do (browser, cannot be done from the terminal):**
  1. Open https://github.com/apps/vercel → Configure/Install for account `codebyPabitraa`.
  2. Repository access → *Only select repositories* → add `moneyflow-expense-tracker` (or *All repositories*) → Install/Save.
  3. In Vercel: avatar → Account Settings → Authentication → confirm the connected GitHub account is `codebyPabitraa`; reconnect if not.
  4. Re-run `vercel git connect` in the project folder.
- **Impact / workaround:** only convenience — pushes currently do not trigger deploys automatically. Workaround: run `vercel --prod --yes` manually after each push. The site itself is live and working.

### Problem 2 — Git cleanup prompts during push (OneDrive locks) — **MINOR / WORKAROUND KNOWN**

- **Symptom:** during `git push`, git asks repeatedly `Deletion of directory '.git/objects/xx' failed. Should I try again? (y/n)`.
- **Cause:** the project sits inside OneDrive (`...\OneDrive\Desktop\Money Management\...`), and OneDrive locks loose object files while git's background cleanup (`gc`) tries to delete them. The push itself completes.
- **Workaround:** press `n` to each prompt. Better: pause OneDrive sync while pushing, or move/clone the repo outside OneDrive.

### Problem 3 — Exposed Groq API key still needs rotation — **OPEN (owner action)**

- An earlier Groq key was pasted in chat, so it must be treated as compromised. The app works now, but for security:
  1. Create a new key at https://console.groq.com/keys and delete the old one.
  2. Update local `.env` (`GROQ_API_KEY=...`).
  3. Replace the Vercel production secret: `vercel env rm GROQ_API_KEY --environment production --confirm-name GROQ_API_KEY`, then `vercel env add GROQ_API_KEY --environment production --type secret`, then `vercel --prod --yes`.
- The actual key value is intentionally not written in this file.

### Problem 4 — Commit message is literally `"your message"` — **COSMETIC**

- The last commit (`ec8ebde`) was created with the literal message from the instructions. It contains only `.gitignore` line-ending/ignore changes from the push cleanup. If it matters, rename locally with `git commit --amend -m "..."` (only if no one else has pulled) — not required for functionality.

### Resolved problems (for the record)

| Problem | Resolution |
|---|---|
| `package.json` unreadable on Vercel | UTF-8 BOM from PowerShell `Out-File` stripped (`4699fcf`) |
| `/api/chat` 404 on Vercel | Route changed to `/api/(.*)` → `/api/$1.js` (`67da236`) |
| Groq `llama-3.3-70b-versatile` 404 | Default model switched to `openai/gpt-oss-120b`; invalid `LLM_MODEL` ignored |
| `OPENAI_API_KEY` vs `GROQ_API_KEY` confusion | Standardised on `GROQ_API_KEY` |
| Local `.env` not loaded | Added `dotenv` + `.env.example` (`47edc6a`) |
| `db.get` used for a multi-row query in admin stats | Changed to `db.query` |
| `num is not defined` crash in 6-month plan | Renamed to existing `parseNum` (`d09e55b`) |
| `('.quick-q')` missing `$` broke AI quick buttons | Changed to `$$('.quick-q')` |
| Vercel `503 EROFS: read-only file system` (no DB) | Attached free Neon Postgres via Vercel Marketplace; `db: "postgres"` |
| Auth returned raw 500 + internal detail on DB error | Now returns friendly `503` "Accounts are temporarily unavailable" |

---

## 7. Environment variables

| Variable | Where | Required | Notes |
|---|---|---|---|
| `DATABASE_URL` | Vercel (production), optional locally | **Yes in production** | Injected automatically by the Neon integration. Locally omitted → SQLite fallback. |
| `GROQ_API_KEY` | Vercel + local `.env` | Optional | Without it, AI advisor uses rule-based answers. **Rotate the exposed key.** |
| `LLM_MODEL` | Vercel + local `.env` | Optional | Default `openai/gpt-oss-120b`. |
| `ADMIN_EMAIL` | optional | No | Comma-separated emails that become admin on register. The first account ever registered is admin anyway. |
| `ADMIN_KEY` | optional | No | Allows `GET /api/admin` with header `x-admin-key`. |

`.env` and `.env.local` are gitignored and never committed. Production values were checked via `vercel env pull` into a temp file which was deleted after verifying the key names (values never printed).

---

## 8. Verified live status

| Check | Result |
|---|---|
| `GET https://app-dynamic.vercel.app/` | 200 — new UI, account chip, usage page present |
| `GET /api/health` | 200 — `{"ok":true,"db":"postgres"}` |
| `GET /api/auth` | 200 — `{"ok":true,"user":null,"db":"postgres","cloud":true}` (before owner registration) |
| `GET /api/admin` (anonymous) | 403 |
| Database tables | `users`, `sessions`, `user_data`, `events`, `chat_logs` exist |
| `POST /api/chat` | 200 — `mode: "llm"`, answered with the default model |
| Owner registration + Usage page | Confirmed working by the owner |

---

## 9. Next steps / TODO

1. (Owner) Register the first account on the live site if not already done — that account is the admin and sees **Usage (Admin)**.
2. (Owner) Fix GitHub ↔ Vercel access as described in Problem 1, then run `vercel git connect`.
3. (Owner) Rotate the Groq key and update `.env` + Vercel `GROQ_API_KEY` (Problem 3).
4. (Optional) Move the repository outside OneDrive to stop the git cleanup prompts.
5. (Optional future features) Password reset by email, delete-account flow, richer charts, export of usage data as CSV.

---

## 10. Useful commands

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Money Management\app-dynamic"

# local dev (SQLite, no setup)
npm install
npm start            # http://localhost:3000
npm run dev          # auto-restart

# deploy production manually
vercel --prod --yes

# environment variables
vercel env ls --environment production
vercel env add NAME --environment production

# database / health checks
vercel curl https://app-dynamic.vercel.app/api/health
vercel curl https://app-dynamic.vercel.app/api/auth

# git
git status
git log --oneline -n 5
git push origin main
```

---

*All links are listed separately in [`LINKS.md`](./LINKS.md).*
