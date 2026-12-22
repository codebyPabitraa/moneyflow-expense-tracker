# MoneyFlow — Expense & Budget Tracker

A dynamic expense tracker (Node.js + Express) with 50-30-20 budgeting, loans, goals/SIPs, bills, a 6-month plan, and an optional AI advisor.

Locally, your data is saved to `data.json` on the server (and also cached in browser localStorage as fallback). On Vercel, data stays in your browser's localStorage and only `/api/chat` runs on the server.

## Run locally (Windows PowerShell)

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Money Management\app-dynamic"
npm install
npm start
```

Then open http://localhost:3000

## Dev mode (auto-restart on server changes)

```powershell
npm run dev
```

## Enable Groq AI chat

The AI Advisor works out of the box in **rule-based mode** (uses your own MoneyFlow data).
To enable Groq-powered responses, create a `.env` file (copy from `.env.example`):

```powershell
Copy-Item .env.example .env
notepad .env
```

Put your key in `.env`:

```
GROQ_API_KEY=your_groq_api_key_here
LLM_MODEL=openai/gpt-oss-120b
```

Then run `npm start`. The server loads `.env` automatically (via `dotenv`). `.env` is gitignored — never commit it.

You can also set the variables in the shell instead of a `.env` file:

```powershell
$env:GROQ_API_KEY="your_groq_api_key_here"
$env:LLM_MODEL="openai/gpt-oss-120b"
npm start
```

Optional (OpenAI-compatible providers also supported):

```
OPENAI_API_KEY=your_key_here
OPENAI_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

The chat sends your question + your own financial context (salary, expenses, loans, goals) to the model you configure. Use your own key only.

## Deploy on Vercel

1. Import the GitHub repo in Vercel (or run `vercel --prod` from this folder).
2. Add environment variables in Project → Settings → Environment Variables (or `vercel env add GROQ_API_KEY production`):
   - `GROQ_API_KEY` = your Groq key (optional; without it the AI Advisor uses rule-based replies)
   - `LLM_MODEL` = `openai/gpt-oss-120b` (optional)
3. Redeploy. `.env` is not uploaded to Vercel — env vars must be set in Vercel.

## What the AI Advisor does

- Reviews your 50-30-20 targets against tracked spending
- Advises on SIP/savings, loan repayment, cost reduction, and budget repair steps
- Uses your saved MoneyFlow data as context (only the data you enter)

## Notes

- Bill attachments are stored in your data (base64). Keep images small.
- Export a JSON backup from Settings.
- `.env`, `data.json`, and `.vercel/` are gitignored.
