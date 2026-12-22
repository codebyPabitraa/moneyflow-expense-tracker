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

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  try {
    const { readBody, sendJson, rateLimit, clientIp, trimStr } = require('../lib/util');
    const ip = clientIp(req);
    if (!rateLimit('chat:' + ip, 40, 60 * 1000)) return sendJson(res, 429, { error: 'Too many questions. Please wait a minute and try again.' });
    const body = readBody(req);
    const question = trimStr(body.question, 2000);
    if (!question) return sendJson(res, 400, { error: 'Question is required' });

    // Identify the signed-in user (optional) for logging and server-side state.
    let user = null;
    let authLib = null;
    let dbLib = null;
    try {
      authLib = require('../lib/auth');
      dbLib = require('../lib/db');
      user = await authLib.getSessionUser(req);
    } catch (e) { /* DB unavailable: continue anonymously */ }

    let data = body.state && typeof body.state === 'object' ? body.state : null;
    if (!data && user && dbLib) {
      try {
        const row = await dbLib.get('SELECT state FROM user_data WHERE user_id = ?', [user.id]);
        if (row) data = JSON.parse(row.state);
      } catch (e) { /* ignore */ }
    }
    if (!data) data = {};

    const context = buildFinancialContext(data);
    let answer = null;
    let mode = 'rule-based';
    const hasKey = !!(process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY);
    if (hasKey) {
      try {
        answer = await callLLM(question, context);
        mode = 'llm';
      } catch (e) {
        answer = ruleBasedAdvice(question, data) + `\n\n(LLM call failed: ${e.message}. Showing rule-based advice.)`;
        mode = 'rule-based-fallback';
      }
    } else {
      answer = ruleBasedAdvice(question, data);
    }

    // Analytics (never breaks the response).
    try {
      const { logChat, logEvent } = require('../lib/events');
      await logChat({ userId: user ? user.id : null, question, answer, mode });
      await logEvent({ req, userId: user ? user.id : null, visitorId: body.visitorId, type: 'chat', path: '/api/chat', meta: { mode } });
    } catch (e) { /* ignore */ }

    return sendJson(res, 200, { ok: true, mode, answer });
  } catch (e) {
    res.status(500).json({ error: 'Chat failed', detail: e.message });
  }
};
