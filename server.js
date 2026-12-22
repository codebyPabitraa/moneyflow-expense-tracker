require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

function defaultData() {
  const now = new Date();
  const y = now.getFullYear();
  return {
    settings: { currency: '₹', incomeBase: 'net', monthlySalary: 0 },
    incomes: [],
    expenses: [],
    loans: [],
    emiPayments: [],
    relocation: [],
    goals: [],
    plan6: [
      { month: y+'-01', label: 'Month 1', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' },
      { month: y+'-02', label: 'Month 2', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' },
      { month: y+'-03', label: 'Month 3', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' },
      { month: y+'-04', label: 'Month 4', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' },
      { month: y+'-05', label: 'Month 5', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' },
      { month: y+'-06', label: 'Month 6', income: 0, rent: 0, loan: 0, family: 0, food: 0, phone: 0, travel: 0, friend: 0, note: '' }
    ]
  };
}

function readData() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      const d = defaultData();
      fs.writeFileSync(DATA_FILE, JSON.stringify(d, null, 2));
      return d;
    }
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
  } catch (e) {
    console.error('readData error', e);
    return defaultData();
  }
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

app.get('/api/data', (req, res) => {
  res.json(readData());
});

app.post('/api/data', (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'Invalid data' });
  writeData(body);
  res.json({ ok: true });
});

function num(n) { const x = Number(n); return Number.isFinite(x) ? x : 0; }
function inr(n, cur) { return (cur || '₹') + Math.round(num(n)).toLocaleString('en-IN'); }

function buildFinancialContext(data) {
  const currency = data?.settings?.currency || '₹';
  const salary = num(data?.settings?.monthlySalary) || 0;
  const loans = Array.isArray(data?.loans) ? data.loans : [];
  const goals = Array.isArray(data?.goals) ? data.goals : [];
  const expenses = Array.isArray(data?.expenses) ? data.expenses : [];
  const incomes = Array.isArray(data?.incomes) ? data.incomes : [];
  const now = new Date();
  const ym = now.toISOString().slice(0, 7);
  const monthExps = expenses.filter(e => (e.date || '').slice(0, 7) === ym);
  const need = monthExps.filter(e => e.bucket === 'need').reduce((s, e) => s + num(e.amount), 0);
  const want = monthExps.filter(e => e.bucket === 'want').reduce((s, e) => s + num(e.amount), 0);
  const saving = monthExps.filter(e => e.bucket === 'saving').reduce((s, e) => s + num(e.amount), 0);
  const total = need + want + saving;
  const loanLines = loans.map(l => `- ${l.name}: outstanding ${inr(l.principal, currency)}, EMI ${inr(l.emi, currency)}/month, period ${l.start || '?'} to ${l.end || '?'}, note: ${l.note || ''}`).join('\n');
  const goalLines = goals.map(g => `- ${g.name} (${g.type}): monthly ${inr(g.monthly, currency)}, target ${inr(g.target, currency)}, saved ${inr(g.saved, currency)}`).join('\n');
  const incomeLines = incomes.slice(0, 12).map(i => `- ${i.date || ''} ${i.source || ''}: ${inr(i.amount, currency)} (${i.type || ''})`).join('\n');
  return `USER FINANCIAL DATA (private, user-provided)
- Currency: ${currency}
- Monthly salary/base income setting: ${inr(salary, currency)}
- 50-30-20 targets (if salary set): Needs ${inr(salary * 0.5, currency)} (50%), Wants ${inr(salary * 0.3, currency)} (30%), Savings/Debt ${inr(salary * 0.2, currency)} (20%)
- Current month (${ym}) tracked spending: Needs ${inr(need, currency)}, Wants ${inr(want, currency)}, Savings/Debt ${inr(saving, currency)}, Total ${inr(total, currency)}

INCOME ENTRIES:
${incomeLines || '- none'}

LOANS:
${loanLines || '- none'}

GOALS/SIPs:
${goalLines || '- none'}

Use only this data. If something is missing, ask the user to add it in the app.`;
}

function ruleBasedAdvice(question, data) {
  const q = (question || '').toLowerCase();
  const currency = data?.settings?.currency || '₹';
  const salary = num(data?.settings?.monthlySalary) || 0;
  const expenses = Array.isArray(data?.expenses) ? data.expenses : [];
  const now = new Date();
  const ym = now.toISOString().slice(0, 7);
  const monthExps = expenses.filter(e => (e.date || '').slice(0, 7) === ym);
  const need = monthExps.filter(e => e.bucket === 'need').reduce((s, e) => s + num(e.amount), 0);
  const want = monthExps.filter(e => e.bucket === 'want').reduce((s, e) => s + num(e.amount), 0);
  const saving = monthExps.filter(e => e.bucket === 'saving').reduce((s, e) => s + num(e.amount), 0);
  const total = need + want + saving;
  const lines = [];
  lines.push('Based on your saved MoneyFlow data:');
  if (!salary) {
    lines.push('- Add your monthly income in Settings/Income to get accurate 50-30-20 targets.');
  } else {
    lines.push(`- Monthly income: ${inr(salary, currency)}. Targets: Needs ${inr(salary*0.5,currency)} / Wants ${inr(salary*0.3,currency)} / Savings-Debt ${inr(salary*0.2,currency)}.`);
    lines.push(`- This month tracked: Needs ${inr(need,currency)}, Wants ${inr(want,currency)}, Savings/Debt ${inr(saving,currency)}, Total ${inr(total,currency)}.`);
    if (total > salary) lines.push(`- Warning: tracked spending exceeds income by ${inr(total-salary,currency)}.`);
    if (need > salary*0.5) lines.push(`- Needs are over 50% by ${inr(need - salary*0.5,currency)}. Review fixed costs and essentials.`);
    if (want > salary*0.3) lines.push(`- Wants are over 30% by ${inr(want - salary*0.3,currency)}. Cut discretionary spending first.`);
    if (saving < salary*0.2) lines.push(`- Savings/Debt is below 20% by ${inr(salary*0.2 - saving,currency)}. Automate a small transfer on salary day.`);
  }
  if (q.includes('sip') || q.includes('invest') || q.includes('saving')) {
    lines.push('\nSIP/Savings:');
    lines.push('- Start with an emergency fund (3–6 months of essential expenses).');
    lines.push('- After essentials are stable, automate a monthly SIP on salary day ("pay yourself first").');
    if (salary) lines.push(`- A practical 20% savings target is ${inr(salary*0.2,currency)}/month. If tight, start smaller and increase gradually.`);
  }
  if (q.includes('loan') || q.includes('emi') || q.includes('debt')) {
    lines.push('\nLoans/Debt:');
    lines.push('- Pay minimum EMIs on time to avoid penalties.');
    lines.push('- If you have high-interest debt, prioritize paying it down before aggressive investing.');
    if (Array.isArray(data?.loans) && data.loans.length) {
      data.loans.forEach(l => lines.push(`- ${l.name}: EMI ${inr(l.emi,currency)}/month (${l.start||'?'} to ${l.end||'?'}).`));
    } else {
      lines.push('- No loans added yet. Add loans in the Loans page for due-date and progress tracking.');
    }
  }
  if (q.includes('reduce') || q.includes('cut') || q.includes('cost') || q.includes('spend')) {
    lines.push('\nCost reduction:');
    lines.push('- Review your top 3 expense categories this month and set caps.');
    lines.push('- Separate Needs vs Wants. Cut Wants first when over budget.');
    lines.push('- Track every bill/payment (attach screenshots/bills) so small leaks are visible.');
  }
  if (q.includes('repair') || q.includes('recover') || q.includes('fix') || q.includes('off track')) {
    lines.push('\nBudget repair:');
    lines.push('- Step 1: List all expenses and tag Needs/Wants/Savings.');
    lines.push('- Step 2: Pause non-essential Wants for 1–2 weeks.');
    lines.push('- Step 3: Rebuild savings with a fixed auto-transfer on salary day.');
    lines.push('- Step 4: Keep a small buffer to avoid repeating the shortfall.');
  }
  lines.push('\nTip: For richer AI responses, set GROQ_API_KEY in environment variables.');
  return lines.join('\n');
}

async function callLLM(question, context) {
  const groqKey = process.env.GROQ_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const apiKey = groqKey || openaiKey;
  if (!apiKey) return null;
  const isGroq = !!groqKey || (process.env.LLM_PROVIDER || '').toLowerCase() === 'groq';
  const base = (process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || (isGroq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1')).replace(/\/$/, '');
  const fallbackModel = isGroq ? 'openai/gpt-oss-120b' : 'gpt-4o-mini';
  const configuredModel = process.env.LLM_MODEL || process.env.OPENAI_MODEL || '';
  const model = /^[A-Za-z0-9._:\/-]+$/.test(configuredModel) && !configuredModel.startsWith('gsk_') ? configuredModel : fallbackModel;
  const body = {
    model,
    temperature: 0.3,
    messages: [
      { role: 'system', content: `You are a personal money advisor for the app user. Use ONLY the user's financial context below. Give practical, numbers-based advice. Be clear, conservative, and actionable. Focus on 50-30-20 budgeting, loan repayment, SIP/savings, and cost reduction. Do not invent data.\n\n${context}` },
      { role: 'user', content: question }
    ]
  };
  const resp = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`LLM error ${resp.status}: ${t.slice(0, 300)}`);
  }
  const json = await resp.json();
  return json?.choices?.[0]?.message?.content || '(No response)';
}

app.post('/api/chat', async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();
    if (!question) return res.status(400).json({ error: 'Question is required' });
    const data = (req.body && req.body.state && typeof req.body.state === 'object') ? req.body.state : readData();
    const context = buildFinancialContext(data);
    let answer = null;
    let mode = 'rule-based';
    const hasKey = !!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY);
    if (hasKey) {
      try {
        answer = await callLLM(question, context);
        mode = 'llm';
      } catch (e) {
        console.error('LLM failed, falling back to rules:', e.message);
        answer = ruleBasedAdvice(question, data) + `\n\n(LLM call failed: ${e.message}. Showing rule-based advice.)`;
        mode = 'rule-based-fallback';
      }
    } else {
      answer = ruleBasedAdvice(question, data);
    }
    res.json({ ok: true, mode, answer, contextPreview: context });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Chat failed' });
  }
});

app.listen(PORT, () => {
  console.log(`MoneyFlow running at http://localhost:${PORT}`);
  console.log(`Data file: ${DATA_FILE}`);
  if (!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY)) console.log('AI mode: rule-based (set GROQ_API_KEY for Groq LLM-powered chat)');
});
