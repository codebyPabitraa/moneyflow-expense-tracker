# MoneyFlow (Dynamic) — Personal 50-30-20 Money Management App

This is the **dynamic** version (Node.js + Express). Your data is saved to `data.json` on the server (and also cached in browser localStorage as fallback).

## Run in VS Code terminal (Windows PowerShell)

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Money Management\app-dynamic"
npm install
npm start
```

Then open in browser:

- http://localhost:3000

## Dev mode (auto-restart on server changes)

```powershell
cd "C:\Users\ASUS\OneDrive\Desktop\Money Management\app-dynamic"
npm run dev
```

## Enable Groq AI chat (personalized RAG)

The AI Advisor works out of the box in **rule-based personalized mode** (uses your own MoneyFlow data).
To enable Groq-powered responses:

```powershell
$env:GROQ_API_KEY="your_groq_api_key_here"
$env:LLM_MODEL="llama-3.3-70b-versatile"   # optional (default)
npm start
```

Optional (OpenAI-compatible providers also supported):

```powershell
$env:OPENAI_API_KEY="your_key_here"
$env:OPENAI_BASE_URL="https://api.openai.com/v1"  # optional
$env:LLM_MODEL="gpt-4o-mini"                       # optional
npm start
```

The chat sends your question + your personal financial context (salary, expenses, loans, goals) to the model you configure. Use your own key only.

## What the AI Advisor does
- Suggests SIP amount/timing based on your ₹98,000 salary and fixed costs
- Advises loan repayment (₹45,000, ₹9,000/month, Jan–May 2027)
- Suggests cost reduction and budget repair steps
- Uses your saved MoneyFlow data as context (personal RAG over your own data)

## Notes
- This is a local personal app. Do not expose it publicly without adding auth.
- Bill attachments are stored in your data (base64). Keep images small.
- Export JSON backup from Settings.
