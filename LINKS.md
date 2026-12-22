# MoneyFlow — All Links

> Companion file to [`PROJECT-REPORT.md`](./PROJECT-REPORT.md). No secrets here.
> Last updated: 23 December 2026

## Live website

| What | Link |
|---|---|
| Live app (production) | https://app-dynamic.vercel.app |
| Health check API | https://app-dynamic.vercel.app/api/health |
| Current session / auth status API | https://app-dynamic.vercel.app/api/auth |
| Usage analytics API (admin only) | https://app-dynamic.vercel.app/api/admin |

## Code & Git

| What | Link |
|---|---|
| GitHub repository | https://github.com/codebyPabitraa/moneyflow-expense-tracker |
| Git remote (HTTPS clone URL) | https://github.com/codebyPabitraa/moneyflow-expense-tracker.git |
| Branch | `main` |

## Vercel

| What | Link |
|---|---|
| Vercel project dashboard | https://vercel.com/pabi1234810s-projects/app-dynamic |
| Vercel project → Environment Variables | https://vercel.com/pabi1234810s-projects/app-dynamic/settings/environment-variables |
| Vercel project → Git / Deployments settings | https://vercel.com/pabi1234810s-projects/app-dynamic/settings/git |
| Vercel team dashboard (`pabi1234810s-projects`) | https://vercel.com/pabi1234810s-projects |
| Vercel account settings → Authentication (check connected GitHub) | https://vercel.com/account/settings |
| Vercel integrations / Marketplace (project) | https://vercel.com/pabi1234810s-projects/app-dynamic/integrations |
| Vercel CLI docs | https://vercel.com/docs/cli |
| Vercel GitHub App page | https://github.com/apps/vercel |
| Install / configure Vercel GitHub App | https://github.com/apps/vercel/installations/new |
| Neon Marketplace terms acceptance link (returned by CLI) | https://vercel.com/pabi1234810s-projects/~/integrations/accept-terms/neon?source=cli |

### Last deployment inspector

| What | Link |
|---|---|
| Production deployment with Neon attached (inspector) | https://vercel.com/pabi1234810s-projects/app-dynamic/Aa5RKnNbcx2ZbpsdRjNT3szg7dyH |
| Deployment URL from that build | https://app-dynamic-hnkgn5iae-pabi1234810s-projects.vercel.app |
| Aliased production URL | https://app-dynamic.vercel.app |

## Database (Neon, free plan, attached to Vercel)

| What | Link |
|---|---|
| Neon website | https://neon.tech |
| Neon console / sign in | https://console.neon.tech |
| Neon privacy policy (shown with Marketplace terms) | https://neon.tech/privacy-policy |
| Neon platform terms | https://neon.com/platform-terms |
| Vercel Marketplace addendum | https://vercel.com/legal/integration-marketplace-end-users-addendum |
| Resource name created | `moneyflow-db` (Vercel project `app-dynamic`, production environment) |

Alternative free Postgres providers if ever needed: https://supabase.com and https://vercel.com/storage

## AI advisor (Groq)

| What | Link |
|---|---|
| Groq console | https://console.groq.com |
| Groq API keys (rotate the exposed key here) | https://console.groq.com/keys |
| Groq models documentation | https://console.groq.com/docs/models |
| Model used | `openai/gpt-oss-120b` |

## Postgres / Node docs used while building

| What | Link |
|---|---|
| node-postgres (`pg`) docs | https://node-postgres.com |
| Node.js `node:sqlite` docs | https://nodejs.org/api/sqlite.html |
| Node.js `crypto` (scrypt) docs | https://nodejs.org/api/crypto.html |
| Express docs | https://expressjs.com |
| dotenv docs | https://github.com/motdotla/dotenv |
| Vercel serverless functions docs | https://vercel.com/docs/functions |
| Vercel `vercel.json` configuration | https://vercel.com/docs/project-configuration |

## Local URLs (when running `npm start`)

| What | Link |
|---|---|
| Local app | http://localhost:3000 |
| Local health check | http://localhost:3000/api/health |
| Local auth status | http://localhost:3000/api/auth |
| Local admin stats (admin session needed) | http://localhost:3000/api/admin |
