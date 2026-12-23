/* MoneyFlow - personal 50/30/20 budget tracker
   Data is stored locally in the browser (localStorage). */
(function () {
  'use strict';

  const STORAGE_KEY = 'moneyflow_v1';
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const CATEGORIES = {
    need: ['Rent', 'Utilities', 'Groceries', 'Transport', 'Insurance', 'Medical', 'Loan EMI', 'Family support', 'Phone/Internet', 'Food & miscellaneous', 'Essential wages', 'Other needs'],
    want: ['Dining out', 'Shopping', 'Entertainment', 'Subscriptions', 'Travel/leisure', 'Personal care', 'Other wants'],
    saving: ['Emergency fund', 'Savings', 'Investments', 'SIP', 'Extra debt payment', 'Debt repayment', 'Other savings']
  };

  function uid() { return 'id_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function todayISO() { const d = new Date(); return d.toISOString().slice(0, 10); }
  function monthISO(d = new Date()) { return d.toISOString().slice(0, 7); }
  function clampMonth(v) { return /^\d{4}-\d{2}$/.test(v) ? v : monthISO(); }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function fmt(n) {
    const cur = state.settings.currency || '₹';
    const num = Number(n || 0);
    const sign = num < 0 ? '-' : '';
    return sign + cur + Math.abs(Math.round(num)).toLocaleString('en-IN');
  }
  function monthLabel(ym) {
    if (!ym) return '';
    const [y,m] = ym.split('-').map(Number);
    const d = new Date(y, m-1, 1);
    return d.toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  }
  function inMonth(dateStr, ym) { return typeof dateStr === 'string' && dateStr.slice(0,7) === ym; }
  function parseNum(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

  function defaultState() {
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

  let currentUser = null;
  let currentVisitorId = null;
  function visitorId() {
    if (currentVisitorId) return currentVisitorId;
    try {
      let v = localStorage.getItem('moneyflow_visitor');
      if (!v) {
        v = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        localStorage.setItem('moneyflow_visitor', v);
      }
      currentVisitorId = v;
    } catch (e) { currentVisitorId = 'v_anon'; }
    return currentVisitorId;
  }

  function track(type, meta) {
    try {
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({ type: type || 'pageview', path: location.pathname || '/', visitorId: visitorId(), meta: meta || null })
      }).catch(() => {});
    } catch (e) { /* analytics must never break the app */ }
  }

  function readLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) { return null; }
  }

  async function loadState() {
    // 1) Who is signed in? Accounts are optional — guests still work fully in this browser.
    try {
      const res = await fetch('/api/auth', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        currentUser = data.user || null;
      }
    } catch (e) { /* static/offline mode */ }

    // 2) Signed in -> cloud state first; if cloud is empty, upload local data.
    if (currentUser) {
      try {
        const res = await fetch('/api/data', { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && data.state && typeof data.state === 'object') {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(data.state));
            return Object.assign(defaultState(), data.state);
          }
        }
      } catch (e) { /* fall back to local */ }
      const local = readLocalState();
      if (local) {
        const merged = Object.assign(defaultState(), local);
        state = merged;
        setTimeout(() => saveState(true), 60);
        return merged;
      }
      return defaultState();
    }

    // 3) Guest -> localStorage only.
    const local = readLocalState();
    return local ? Object.assign(defaultState(), local) : defaultState();
  }

  let state = defaultState();
  let currentMonth = monthISO();
  let editingExpenseBill = null; // dataURL for form

  let saveTimer = null;
  function saveState(immediate) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { console.warn('local cache save failed', e); }
    clearTimeout(saveTimer);
    const sync = async () => {
      if (!currentUser) { showSave('Saved locally'); return; }
      showSave('Saving to cloud...');
      try {
        const res = await fetch('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state }) });
        if (!res.ok) throw new Error('Cloud save failed');
        showSave('Synced to cloud');
      } catch (e) {
        console.error(e);
        showSave('Saved locally (cloud sync failed)', true);
      }
    };
    if (immediate) sync(); else saveTimer = setTimeout(sync, 400);
  }
  function showSave(msg, isError) {
    const el = $('saveStatus');
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? '#c44a3a' : '#5e7a66';
    clearTimeout(showSave._t);
    showSave._t = setTimeout(() => { el.textContent = currentUser ? 'Synced to cloud' : 'Saved locally'; el.style.color = '#5e7a66'; }, 2200);
  }
  // ---------- Calculations ----------
  function getMonthIncome(ym) {
    const base = parseNum(state.settings.monthlySalary);
    const extras = state.incomes
      .filter(i => inMonth(i.date, ym) && i.type !== 'salary')
      .reduce((s, i) => s + parseNum(i.amount), 0);
    // also include salary-type entries that are not the default recurring one? keep simple:
    const salaryEntries = state.incomes
      .filter(i => inMonth(i.date, ym) && i.type === 'salary')
      .reduce((s, i) => s + parseNum(i.amount), 0);
    // Use whichever is larger source of salary to avoid double count: if salary entries exist in month, use them; else use base
    const salary = salaryEntries > 0 ? salaryEntries : base;
    return { baseSalary: salary, extras, total: salary + extras };
  }

  function getMonthExpenses(ym) {
    return state.expenses.filter(e => inMonth(e.date, ym));
  }

  function sum(arr, fn) { return arr.reduce((s, x) => s + parseNum(fn(x)), 0); }

  function getBucketTotals(ym) {
    const exps = getMonthExpenses(ym);
    return {
      need: sum(exps.filter(e => e.bucket === 'need'), e => e.amount),
      want: sum(exps.filter(e => e.bucket === 'want'), e => e.amount),
      saving: sum(exps.filter(e => e.bucket === 'saving'), e => e.amount),
      total: sum(exps, e => e.amount)
    };
  }

  const BUDGET_PRESETS = {
    '50-30-20': { need: 50, want: 30, saving: 20, label: '50/30/20 Balanced' },
    '60-20-20': { need: 60, want: 20, saving: 20, label: '60/20/20 Needs-Heavy' },
    '70-20-10': { need: 70, want: 20, saving: 10, label: '70/20/10 Tight Budget' },
    '50-20-30': { need: 50, want: 20, saving: 30, label: '50/20/30 High Savings' },
    '40-40-20': { need: 40, want: 40, saving: 20, label: '40/40/20 Lifestyle' }
  };

  function getBudgetSplit() {
    const rule = (state.settings && state.settings.budgetRule) || '50-30-20';
    if (rule === 'custom' && state.settings.customSplit) {
      const s = state.settings.customSplit;
      const sumP = parseNum(s.need) + parseNum(s.want) + parseNum(s.saving);
      if (sumP > 0) return { need: parseNum(s.need), want: parseNum(s.want), saving: parseNum(s.saving), rule: 'custom', label: `Custom ${s.need}/${s.want}/${s.saving}` };
    }
    const p = BUDGET_PRESETS[rule] || BUDGET_PRESETS['50-30-20'];
    return { ...p, rule: BUDGET_PRESETS[rule] ? rule : '50-30-20' };
  }

  function budgetTargets(ym) {
    const income = getMonthIncome(ym).total;
    const sp = getBudgetSplit();
    return {
      income,
      split: sp,
      need: income * (sp.need / 100),
      want: income * (sp.want / 100),
      saving: income * (sp.saving / 100)
    };
  }

  function calcEMI(principal, annualRatePct, months) {
    const P = parseNum(principal);
    const n = parseInt(months, 10);
    if (P <= 0 || !n || n <= 0) return { emi: 0, totalInterest: 0, totalPayable: 0 };
    const r = parseNum(annualRatePct) / 12 / 100;
    let emi;
    if (r === 0) {
      emi = P / n;
    } else {
      const pow = Math.pow(1 + r, n);
      emi = (P * r * pow) / (pow - 1);
    }
    const totalPayable = emi * n;
    return { emi: Math.round(emi), totalInterest: Math.round(totalPayable - P), totalPayable: Math.round(totalPayable) };
  }

  function fmtPct(n) { return (Math.round(n * 10) / 10).toFixed(1) + '%'; }

  function escapeHtml(s) { return esc(s); }

  // ---------- Navigation ----------
  const pageMeta = {
    dashboard: ['Dashboard', 'Your monthly money snapshot at a glance.'],
    income: ['Income', 'Manage your salary and other income.'],
    expenses: ['Expenses', 'Track every expense, categorize it, and attach bills.'],
    budget: ['Smart Budget', 'Choose a budget principle, see targets vs actuals, and get suggestions.'],
    loans: ['Loans', 'Track loan balance, EMIs, and repayment progress.'],
    relocation: ['Relocation / One-time Costs', 'Track one-time move or project costs separately.'],
    goals: ['Goals & SIPs', 'Plan savings, SIPs, and payoff goals.'],
    bills: ['Bills & Attachments', 'Keep bill images and payment screenshots with your records.'],
    advisor: ['AI Advisor', 'Personalized suggestions based on your own money data.'],
    settings: ['Settings / References', 'Preferences, account, backup, and helpful references.'],
    usage: ['Usage Analytics (Admin)', 'See who is using MoneyFlow right now — live from the database.']
  };

  function showPage(name) {
    $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
    $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === name));
    const meta = pageMeta[name] || ['MoneyFlow', ''];
    $('pageTitle').textContent = meta[0];
    $('pageSubtitle').textContent = meta[1];
    renderAll();
    if (name === 'usage') renderUsage();
    else track('view', { view: name });
  }

  // ---------- Rendering ----------
  function renderAll() {
    renderDashboard();
    renderIncome();
    renderExpenses();
    renderBudget();
    renderLoans();
    renderRelocation();
    renderGoals();
    renderBills();
    renderSettings();
  }

  function bucketLabel(b) {
    return b === 'need' ? 'Need' : b === 'want' ? 'Want' : 'Savings/Debt';
  }
  function bucketClass(b) { return b === 'need' ? 'need' : b === 'want' ? 'want' : 'saving'; }

  function renderDashboard() {
    const ym = currentMonth;
    const income = getMonthIncome(ym);
    const totals = getBucketTotals(ym);
    const targets = budgetTargets(ym);
    const balance = income.total - totals.total;

    $('statIncome').textContent = fmt(income.total);
    $('statIncomeMeta').textContent = `Net in-hand for ${monthLabel(ym)}`;
    $('statExpenses').textContent = fmt(totals.total);
    $('statExpensesMeta').textContent = `${getMonthExpenses(ym).length} item(s) this month`;
    $('statBalance').textContent = fmt(balance);
    $('statBalanceMeta').textContent = balance >= 0 ? 'Left after expenses' : 'Over budget this month';
    $('statBalance').style.color = balance >= 0 ? 'var(--green)' : 'var(--red)';
    $('statSavings').textContent = fmt(targets.saving);
    if ($('statSavingsLabel')) $('statSavingsLabel').textContent = `Savings Target (${targets.split.saving}%)`;
    if ($('dashboardBudgetTitle')) $('dashboardBudgetTitle').textContent = `Budget Split (${targets.split.label})`;
    const savedActual = totals.saving;
    $('statSavingsMeta').textContent = `Actual saved/debt bucket: ${fmt(savedActual)}`;

    $('dashboardBudgetBars').innerHTML = buildBudgetBarsHTML(ym);
    $('suggestionsList').innerHTML = buildSuggestionsHTML(ym);

    // recent expenses
    const recent = getMonthExpenses(ym).slice().sort((a,b) => (b.date||'').localeCompare(a.date||'')).slice(0, 6);
    $('recentExpensesBody').innerHTML = recent.length ? recent.map(e => `
      <tr>
        <td>${esc(e.date || '')}</td>
        <td>${esc(e.category || '')}</td>
        <td><span class="pill ${pillForBucket(e.bucket, totals, targets)}">${esc(bucketLabel(e.bucket))}</span></td>
        <td>${esc(e.note || '')}</td>
        <td class="right">${fmt(e.amount)}</td>
      </tr>`).join('') : `<tr><td colspan="5" class="empty">No expenses for this month yet.</td></tr>`;

    renderUpcoming();
    renderCharts(ym);
  }

  let catChartInst = null;
  let cfChartInst = null;
  function renderCharts(ym) {
    if (typeof Chart === 'undefined') return;
    // Category spending donut
    const catCanvas = $('categoryChart');
    if (catCanvas) {
      const exps = getMonthExpenses(ym);
      const map = {};
      exps.forEach(e => {
        const k = e.category || 'Other';
        map[k] = (map[k] || 0) + parseNum(e.amount);
      });
      const labels = Object.keys(map);
      const vals = Object.values(map);
      if (catChartInst) catChartInst.destroy();
      catChartInst = new Chart(catCanvas, {
        type: 'doughnut',
        data: {
          labels: labels.length ? labels : ['No expenses'],
          datasets: [{
            data: vals.length ? vals : [1],
            backgroundColor: vals.length
              ? ['#4f46e5', '#ec4899', '#10b981', '#f59e0b', '#3b82f6', '#8b5cf6', '#ef4444', '#06b6d4', '#84cc16']
              : ['#e2e8f0'],
            borderWidth: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11 } } } }
        }
      });
    }
    // 6-month cash flow bar/line chart
    const cfCanvas = $('cashflowChart');
    if (cfCanvas) {
      const rows = (state.sixMonthPlan || []).slice(0, 6);
      const labels = rows.map(r => r.label || r.month || '');
      const incomes = rows.map(r => parseNum(r.income));
      const outflows = rows.map(r => parseNum(r.rent) + parseNum(r.loan) + parseNum(r.family) + parseNum(r.food) + parseNum(r.phone) + parseNum(r.travel) + parseNum(r.other));
      const balances = rows.map((r, i) => incomes[i] - outflows[i]);
      if (cfChartInst) cfChartInst.destroy();
      cfChartInst = new Chart(cfCanvas, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { label: 'Income', data: incomes, backgroundColor: 'rgba(16,185,129,0.75)', borderRadius: 6 },
            { label: 'Outflow', data: outflows, backgroundColor: 'rgba(239,68,68,0.7)', borderRadius: 6 },
            { label: 'Balance', data: balances, type: 'line', borderColor: '#4f46e5', backgroundColor: '#4f46e5', tension: 0.3, fill: false }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
          scales: { y: { beginAtZero: true } }
        }
      });
    }
  }

  function downloadCsv(filename, headers, rows) {
    const escCsv = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const lines = [headers.map(escCsv).join(',')];
    rows.forEach(r => lines.push(r.map(escCsv).join(',')));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
  }

  function pillForBucket(bucket, totals, targets) {
    const actual = totals[bucket] || 0;
    const target = targets[bucket] || 0;
    if (target === 0) return 'ok';
    const ratio = actual / target;
    if (ratio > 1) return 'over';
    if (ratio > 0.85) return 'warn';
    return 'ok';
  }
  function buildBudgetBarsHTML(ym) {
    const totals = getBucketTotals(ym);
    const targets = budgetTargets(ym);
    const sp = targets.split;
    const rows = [
      { key: 'need', name: 'Needs', targetPct: sp.need, color: '' },
      { key: 'want', name: 'Wants', targetPct: sp.want, color: '' },
      { key: 'saving', name: 'Savings / Debt', targetPct: sp.saving, color: '' }
    ];
    return rows.map(r => {
      const actual = totals[r.key];
      const target = targets[r.key];
      const pctOfIncome = targets.income ? (actual / targets.income) * 100 : 0;
      const ratio = target ? actual / target : 0;
      const over = ratio > 1;
      const warn = !over && ratio > 0.85;
      const fillClass = over ? 'over' : (warn ? 'warn' : '');
      const barWidth = Math.min(pctOfIncome, 100);
      const status = over
        ? `<span class="pill over">Over by ${fmt(actual - target)}</span>`
        : `<span class="pill ${warn ? 'warn' : 'ok'}">${fmt(target - actual)} left</span>`;
      return `
        <div class="budget-row">
          <div class="budget-row-top">
            <div class="budget-name">${r.name} <span>(${r.targetPct}%)</span></div>
            <div class="budget-nums"><strong>${fmt(actual)}</strong> of ${fmt(target)} <span class="muted">(${fmtPct(pctOfIncome)} of income)</span></div>
          </div>
          <div class="track"><div class="fill ${fillClass}" style="width:${barWidth}%"></div></div>
          <div class="budget-row-meta">
            <span>Target: ${fmt(target)}</span>
            <span>${status}</span>
          </div>
        </div>`;
    }).join('');
  }

  function buildSuggestionsHTML(ym) {
    const totals = getBucketTotals(ym);
    const targets = budgetTargets(ym);
    const income = targets.income;
    const items = [];
    if (!income) {
      items.push({ type: 'warn', text: 'Set your monthly income in Income/Settings to see 50-30-20 targets and personalized suggestions.' });
      return items.map(s => '<div class="suggestion ' + s.type + '">' + esc(s.text) + '</div>').join('');
    }

    const needOver = totals.need - targets.need;
    const wantOver = totals.want - targets.want;
    const savingGap = targets.saving - totals.saving;

    if (needOver > 0) {
      items.push({ type: 'bad', text: 'Needs are over the 50% target by ' + fmt(needOver) + ' (' + fmtPct((totals.need/income)*100) + ' of income). Review fixed essentials and see where you can reduce.' });
    } else {
      items.push({ type: 'good', text: 'Needs are within the 50% target. You have ' + fmt(targets.need - totals.need) + ' headroom left in Needs.' });
    }

    if (wantOver > 0) {
      items.push({ type: 'bad', text: 'Wants are over the 30% target by ' + fmt(wantOver) + '. Consider cutting non-essentials this month.' });
    } else {
      items.push({ type: 'good', text: 'Wants are within the 30% target. Remaining Wants budget: ' + fmt(targets.want - totals.want) + '.' });
    }

    if (savingGap > 0) {
      items.push({ type: 'warn', text: 'Savings/Debt bucket is ' + fmt(savingGap) + ' below the 20% target. Try to set aside ' + fmt(targets.saving) + ' this month.' });
    } else {
      items.push({ type: 'good', text: 'Great — you met the 20% Savings/Debt target (or exceeded it).' });
    }

    // Loan reminders
    state.loans.forEach(loan => {
      if (loan.start && loan.end && ym >= loan.start && ym <= loan.end) {
        const paid = state.emiPayments.some(p => p.loanId === loan.id && inMonth(p.date, ym));
        if (!paid) items.push({ type: 'info', text: 'Loan reminder: ' + (loan.name || 'Loan') + ' EMI ' + fmt(loan.emi) + ' is due this month (' + monthLabel(ym) + ').' });
      }
    });

    const total = totals.total;
    if (total > income) {
      items.push({ type: 'bad', text: 'Total expenses (' + fmt(total) + ') exceed income (' + fmt(income) + ') by ' + fmt(total-income) + '. Plan the shortfall (buffer/savings/cut costs).' });
    } else if (income > 0) {
      items.push({ type: 'info', text: 'Remaining balance after tracked expenses: ' + fmt(income-total) + '.' });
    }

    return items.map(s => '<div class="suggestion ' + s.type + '">' + esc(s.text) + '</div>').join('');
  }

  function renderUpcoming() {
    const ym = currentMonth;
    const items = [];

    state.loans.forEach(loan => {
      if (loan.start && loan.end && ym >= loan.start && ym <= loan.end) {
        const paid = state.emiPayments.some(p => p.loanId === loan.id && inMonth(p.date, ym));
        items.push({
          title: (loan.name || 'Loan') + ' EMI',
          meta: paid ? 'Marked as paid for this month' : 'Due this month (' + monthLabel(ym) + ')',
          amount: loan.emi,
          tone: paid ? 'good' : 'warn'
        });
      }
    });

    (state.goals || []).forEach(g => {
      if (parseNum(g.monthly) > 0) {
        items.push({ title: g.name || 'Goal', meta: (g.type || 'Goal') + ' monthly target', amount: g.monthly, tone: 'info' });
      }
    });

    $('upcomingList').innerHTML = items.length ? items.map(it =>
      '<div class="upcoming-item"><div><div class="upcoming-title">' + esc(it.title) + '</div><div class="upcoming-meta">' + esc(it.meta) + '</div></div><div class="upcoming-amt">' + fmt(it.amount) + '</div></div>'
    ).join('') : '<div class="empty">No upcoming items. Add loans or goals to see reminders here.</div>';
  }

  // ---------- Income ----------
  function renderIncome() {
    $('salaryInput').value = state.settings.monthlySalary;
    const rows = state.incomes.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    $('incomeTableBody').innerHTML = rows.length ? rows.map(i => `
      <tr>
        <td>${esc(i.date||'')}</td>
        <td>${esc(i.source||'')}</td>
        <td>${esc(i.type||'')}</td>
        <td>${esc(i.note||'')}</td>
        <td class="right">${fmt(i.amount)}</td>
        <td class="actions">
          <button class="table-btn" data-edit-income="${i.id}">Edit</button>
          <button class="table-btn danger" data-del-income="${i.id}">Delete</button>
        </td>
      </tr>`).join('') : `<tr><td colspan="6" class="empty">No income entries yet.</td></tr>`;
  }

  function renderSalaryBlueprint() {
    const el = $('salaryBlueprint');
    if (!el) return;
    const salary = parseNum(state.settings.monthlySalary);
    if (salary <= 0) { el.innerHTML = ''; return; }
    const sp = getBudgetSplit();
    const needs = salary * (sp.need / 100);
    const wants = salary * (sp.want / 100);
    const savings = salary * (sp.saving / 100);
    const totalEmis = state.loans.reduce((s, l) => s + parseNum(l.emi), 0);
    const sipCapacity = Math.max(0, savings - totalEmis);
    const emergencyFund = Math.round(needs * 6);
    el.innerHTML = `
      <div class="bp-card bp-need"><div class="bp-label">Needs (${sp.need}%)</div><div class="bp-value">${fmt(needs)}</div><div class="bp-sub">Rent, bills, groceries</div></div>
      <div class="bp-card bp-want"><div class="bp-label">Wants (${sp.want}%)</div><div class="bp-value">${fmt(wants)}</div><div class="bp-sub">Dining, shopping, fun</div></div>
      <div class="bp-card bp-save"><div class="bp-label">Savings / Debt (${sp.saving}%)</div><div class="bp-value">${fmt(savings)}</div><div class="bp-sub">${totalEmis ? `After ${fmt(totalEmis)} EMI → ${fmt(sipCapacity)} free` : 'Available for SIPs & goals'}</div></div>
      <div class="bp-card bp-ef"><div class="bp-label">Emergency Fund Goal</div><div class="bp-value">${fmt(emergencyFund)}</div><div class="bp-sub">6× monthly needs</div></div>
    `;
  }

  function bindIncome() {
    $('saveSalaryBtn').addEventListener('click', () => {
      const val = parseNum($('salaryInput').value);
      state.settings.monthlySalary = val;
      if (state.sixMonthPlan && Array.isArray(state.sixMonthPlan)) {
        state.sixMonthPlan.forEach(r => { if (!r.manualIncome) r.income = val; });
      }
      saveState(); renderAll(); renderSalaryBlueprint();
    });
    $('incomeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('incomeId').value || uid();
      const entry = {
        id,
        source: $('incomeSource').value.trim(),
        amount: parseNum($('incomeAmount').value),
        date: $('incomeDate').value,
        type: $('incomeType').value,
        note: $('incomeNote').value.trim()
      };
      const idx = state.incomes.findIndex(x => x.id === id);
      if (idx >= 0) state.incomes[idx] = entry; else state.incomes.push(entry);
      $('incomeForm').reset(); $('incomeId').value = '';
      saveState(); renderAll();
    });
    $('incomeTableBody').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit-income]');
      const del = e.target.closest('[data-del-income]');
      if (edit) {
        const i = state.incomes.find(x => x.id === edit.dataset.editIncome);
        if (!i) return;
        $('incomeId').value = i.id; $('incomeSource').value = i.source || '';
        $('incomeAmount').value = i.amount; $('incomeDate').value = i.date || '';
        $('incomeType').value = i.type || 'other'; $('incomeNote').value = i.note || '';
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (del) {
        if (!confirm('Delete this income entry?')) return;
        state.incomes = state.incomes.filter(x => x.id !== del.dataset.delIncome);
        saveState(); renderAll();
      }
    });
  }

  // ---------- Expenses ----------
  function refreshCategoryOptions() {
    const bucket = $('expenseBucket').value;
    const sel = $('expenseCategory');
    const cats = CATEGORIES[bucket] || [];
    const current = sel.value;
    sel.innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (cats.includes(current)) sel.value = current;
  }

  function renderExpenses() {
    refreshCategoryOptions();
    const ym = currentMonth;
    const q = ($('filterSearch').value || '').toLowerCase().trim();
    const bucket = $('filterBucket').value;
    let rows = getMonthExpenses(ym).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    if (bucket !== 'all') rows = rows.filter(r => r.bucket === bucket);
    if (q) rows = rows.filter(r => `${r.category} ${r.note} ${r.payment}`.toLowerCase().includes(q));
    $('expenseTableBody').innerHTML = rows.length ? rows.map(e => `
      <tr>
        <td>${esc(e.date||'')}</td>
        <td>${esc(e.category||'')}</td>
        <td><span class="pill ${e.bucket==='need'?'ok':e.bucket==='want'?'warn':'info'}">${esc(bucketLabel(e.bucket))}</span></td>
        <td>${esc(e.note||'')}${e.recurring==='yes' ? ' <span class="muted">(recurring)</span>' : ''}</td>
        <td>${e.bill ? `<button class="link-btn" data-view-bill="${e.id}">View</button>` : '<span class="muted">—</span>'}</td>
        <td class="right">${fmt(e.amount)}</td>
        <td class="actions">
          <button class="table-btn" data-edit-expense="${e.id}">Edit</button>
          <button class="table-btn danger" data-del-expense="${e.id}">Delete</button>
        </td>
      </tr>`).join('') : `<tr><td colspan="7" class="empty">No expenses found for ${esc(monthLabel(ym))}.</td></tr>`;
  }

  function resetExpenseForm() {
    $('expenseForm').reset();
    $('expenseId').value = '';
    $('expenseDate').value = currentMonth + '-01';
    editingExpenseBill = null;
    $('billPreviewWrap').style.display = 'none';
    $('billPreview').innerHTML = '';
    $('expenseBill').value = '';
    refreshCategoryOptions();
  }

  function bindExpenses() {
    $('expenseBucket').addEventListener('change', refreshCategoryOptions);
    $('filterBucket').addEventListener('change', renderExpenses);
    $('filterSearch').addEventListener('input', renderExpenses);
    $('resetExpenseBtn').addEventListener('click', resetExpenseForm);

    $('expenseBill').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 1.5 * 1024 * 1024) {
        alert('File is large. For local browser storage, please use an image under ~1.5 MB (or a small PDF).');
        e.target.value = '';
        return;
      }
      const dataUrl = await readFileAsDataURL(file);
      editingExpenseBill = { name: file.name, type: file.type, dataUrl };
      showBillPreview(editingExpenseBill);
    });
    $('removeBillBtn').addEventListener('click', () => {
      editingExpenseBill = null;
      $('expenseBill').value = '';
      $('billPreviewWrap').style.display = 'none';
      $('billPreview').innerHTML = '';
    });

    $('expenseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('expenseId').value || uid();
      const existing = state.expenses.find(x => x.id === id);
      const entry = {
        id,
        amount: parseNum($('expenseAmount').value),
        date: $('expenseDate').value,
        bucket: $('expenseBucket').value,
        category: $('expenseCategory').value,
        note: $('expenseNote').value.trim(),
        payment: $('expensePayment').value,
        recurring: $('expenseRecurring').value,
        bill: editingExpenseBill || (existing ? existing.bill : null)
      };
      const idx = state.expenses.findIndex(x => x.id === id);
      if (idx >= 0) state.expenses[idx] = Object.assign({}, existing, entry);
      else state.expenses.push(entry);
      saveState();
      resetExpenseForm();
      // jump month picker to saved expense month for visibility
      if (entry.date) { currentMonth = entry.date.slice(0,7); $('monthPicker').value = currentMonth; }
      renderAll();
    });

    $('expenseTableBody').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit-expense]');
      const del = e.target.closest('[data-del-expense]');
      const view = e.target.closest('[data-view-bill]');
      if (edit) {
        const ex = state.expenses.find(x => x.id === edit.dataset.editExpense);
        if (!ex) return;
        $('expenseId').value = ex.id;
        $('expenseAmount').value = ex.amount;
        $('expenseDate').value = ex.date || '';
        $('expenseBucket').value = ex.bucket || 'need';
        refreshCategoryOptions();
        $('expenseCategory').value = ex.category || (CATEGORIES[ex.bucket]||[])[0] || '';
        $('expenseNote').value = ex.note || '';
        $('expensePayment').value = ex.payment || '';
        $('expenseRecurring').value = ex.recurring || 'no';
        editingExpenseBill = ex.bill || null;
        if (editingExpenseBill) showBillPreview(editingExpenseBill);
        else { $('billPreviewWrap').style.display = 'none'; $('billPreview').innerHTML = ''; }
        showPage('expenses');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      if (del) {
        if (!confirm('Delete this expense?')) return;
        state.expenses = state.expenses.filter(x => x.id !== del.dataset.delExpense);
        saveState(); renderAll();
      }
      if (view) {
        const ex = state.expenses.find(x => x.id === view.dataset.viewBill);
        if (ex && ex.bill) openBill(ex.bill);
      }
    });
  }

  function showBillPreview(bill) {
    $('billPreviewWrap').style.display = 'block';
    if (bill.type && bill.type.includes('pdf')) {
      $('billPreview').innerHTML = `<div class="pdf-note">PDF attached: ${esc(bill.name || 'bill.pdf')}</div><button type="button" class="btn btn-ghost btn-small" id="openBillNow">Open PDF</button>`;
      setTimeout(() => { const b = $('openBillNow'); if (b) b.onclick = () => openBill(bill); }, 0);
    } else {
      $('billPreview').innerHTML = `<img src="${bill.dataUrl}" alt="Bill preview" />`;
    }
  }

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function openBill(bill) {
    if (!bill || !bill.dataUrl) return;
    const w = window.open();
    if (!w) { alert('Popup blocked. Please allow popups to view the bill.'); return; }
    if (bill.type && bill.type.includes('pdf')) {
      w.document.write(`<title>${esc(bill.name||'Bill')}</title><embed src="${bill.dataUrl}" type="application/pdf" style="width:100%;height:100vh;border:0;" />`);
    } else {
      w.document.write(`<title>${esc(bill.name||'Bill')}</title><body style="margin:0;background:#111;display:grid;place-items:center;min-height:100vh"><img src="${bill.dataUrl}" style="max-width:100%;max-height:100vh;object-fit:contain"/></body>`);
    }
  }
  // ---------- 6-month plan ----------
  function ensurePlan6() {
    if (!Array.isArray(state.plan6) || state.plan6.length === 0) {
      state.plan6 = defaultState().plan6;
    }
  }
  function renderPlan6() {
    ensurePlan6();
    const rows = state.plan6;
    $('sixMonthBody').innerHTML = rows.map((r, idx) => {
      const total = parseNum(r.rent)+parseNum(r.loan)+parseNum(r.family)+parseNum(r.food)+parseNum(r.phone)+parseNum(r.travel)+parseNum(r.friend);
      const bal = parseNum(r.income) - total;
      return '<tr>' +
        '<td><strong>' + esc(r.label || r.month) + '</strong><div class="muted">' + esc(r.note||'') + '</div></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="income" type="number" value="'+parseNum(r.income)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="rent" type="number" value="'+parseNum(r.rent)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="loan" type="number" value="'+parseNum(r.loan)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="family" type="number" value="'+parseNum(r.family)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="food" type="number" value="'+parseNum(r.food)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="phone" type="number" value="'+parseNum(r.phone)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="travel" type="number" value="'+parseNum(r.travel)+'" /></td>' +
        '<td class="right"><input class="plan-input" data-plan="'+idx+'" data-field="friend" type="number" value="'+parseNum(r.friend)+'" /></td>' +
        '<td class="right"><strong>' + fmt(total) + '</strong></td>' +
        '<td class="right" style="font-weight:800;color:' + (bal>=0?'var(--green)':'var(--red)') + '">' + fmt(bal) + '</td>' +
      '</tr>';
    }).join('');
    const totalIncome = rows.reduce((s,r)=>s+parseNum(r.income),0);
    const totalOut = rows.reduce((s,r)=>s+parseNum(r.rent)+parseNum(r.loan)+parseNum(r.family)+parseNum(r.food)+parseNum(r.phone)+parseNum(r.travel)+parseNum(r.friend),0);
    const totalBal = totalIncome - totalOut;
    const jan = rows[0] || {};
    const janBal = parseNum(jan.income) - (parseNum(jan.rent)+parseNum(jan.loan)+parseNum(jan.family)+parseNum(jan.food)+parseNum(jan.phone)+parseNum(jan.travel)+parseNum(jan.friend));
    $('sixMonthNote').innerHTML = '<strong>6-month total:</strong> Income ' + fmt(totalIncome) + ' · Outflow ' + fmt(totalOut) + ' · Balance ' + fmt(totalBal) + '. <br><span class="muted">Edit the numbers above to plan your next 6 months. Balances update automatically.</span>';
  }
  function bindPlan6() {
    document.addEventListener('input', (e) => {
      const inp = e.target.closest('[data-plan][data-field]');
      if (!inp) return;
      ensurePlan6();
      const idx = Number(inp.dataset.plan);
      const field = inp.dataset.field;
      if (!state.plan6[idx]) return;
      state.plan6[idx][field] = parseNum(inp.value);
      saveState();
      renderPlan6();
    });
  }

  // ---------- Budget page ----------
  function renderBudget() {
    const sp = getBudgetSplit();
    if ($('budgetPlanTitle')) $('budgetPlanTitle').textContent = `Smart Budget Plan (${sp.label})`;
    $$('#budgetRulePicker .rule-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.rule === sp.rule);
    });
    const customRow = $('customRuleRow');
    if (customRow) {
      customRow.style.display = sp.rule === 'custom' ? 'grid' : 'none';
      if (sp.rule === 'custom') {
        $('customNeedPct').value = sp.need;
        $('customWantPct').value = sp.want;
        $('customSavingPct').value = sp.saving;
      }
    }
    $('budgetBars').innerHTML = buildBudgetBarsHTML(currentMonth);
    renderSalaryBlueprint();
    $('budgetSuggestions').innerHTML = buildSuggestionsHTML(currentMonth);
    renderPlan6();

    // category breakdown
    const exps = getMonthExpenses(currentMonth);
    const map = new Map();
    exps.forEach(e => {
      const key = `${bucketLabel(e.bucket)} · ${e.category || 'Uncategorized'}`;
      map.set(key, (map.get(key) || 0) + parseNum(e.amount));
    });
    const rows = Array.from(map.entries()).sort((a,b) => b[1]-a[1]);
    const max = rows.length ? rows[0][1] : 1;
    $('categoryBreakdown').innerHTML = rows.length ? rows.map(([label, val]) => `
      <div class="breakdown-row">
        <div class="breakdown-label" title="${esc(label)}">${esc(label)}</div>
        <div class="breakdown-track"><div class="breakdown-fill" style="width:${Math.max(4, (val/max)*100)}%"></div></div>
        <div class="breakdown-val">${fmt(val)}</div>
      </div>`).join('') : `<div class="empty">No expenses for this month yet.</div>`;

    // fixed obligations (from recurring expenses / loans)
    const fixed = [];
    state.expenses.filter(e => e.recurring === 'yes').forEach(e => {
      fixed.push({ item: e.note || e.category || 'Recurring expense', bucket: bucketLabel(e.bucket), freq: 'Monthly', amount: parseNum(e.amount) });
    });
    state.loans.forEach(l => {
      fixed.push({ item: (l.name || 'Loan') + ' EMI', bucket: 'Need', freq: (l.start && l.end) ? (l.start + ' to ' + l.end) : 'Monthly', amount: parseNum(l.emi) });
    });
    // de-dup by item+amount
    const seen = new Set();
    const uniq = fixed.filter(f => { const k=f.item+'|'+f.amount+'|'+f.freq; if(seen.has(k)) return false; seen.add(k); return true; });
    $('fixedObligationsBody').innerHTML = uniq.length ? uniq.map(f =>
      '<tr><td>' + esc(f.item) + '</td><td>' + esc(f.bucket) + '</td><td>' + esc(f.freq) + '</td><td class="right">' + fmt(f.amount) + '</td></tr>'
    ).join('') : '<tr><td colspan="4" class="empty">No recurring obligations yet. Add recurring expenses or loans to see them here.</td></tr>';
  }

  // ---------- Loans ----------
  function renderLoans() {
    // populate loan dropdown
    const loanSel = $('emiLoan');
    loanSel.innerHTML = state.loans.map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('') || '<option value="">No loans</option>';

    $('loanTableBody').innerHTML = state.loans.length ? state.loans.map(l => {
      const paid = state.emiPayments.filter(p => p.loanId === l.id).reduce((s,p)=>s+parseNum(p.amount),0);
      const outstanding = Math.max(0, parseNum(l.principal) - paid);
      const pct = l.principal ? Math.min(100, (paid / parseNum(l.principal)) * 100) : 0;
      return `
        <tr>
          <td><strong>${esc(l.name)}</strong><div class="muted">${esc(l.note||'')}</div></td>
          <td>${fmt(l.emi)}</td>
          <td>${esc(l.start || '—')} to ${esc(l.end || '—')}</td>
          <td style="min-width:160px">
            <div class="track"><div class="fill" style="width:${pct}%"></div></div>
            <div class="muted" style="margin-top:4px;font-size:12px">${fmt(paid)} paid (${fmtPct(pct)})</div>
          </td>
          <td class="right">${fmt(outstanding)}</td>
          <td class="actions">
            <button class="table-btn" data-edit-loan="${l.id}">Edit</button>
            <button class="table-btn danger" data-del-loan="${l.id}">Delete</button>
          </td>
        </tr>`;
    }).join('') : `<tr><td colspan="6" class="empty">No loans added.</td></tr>`;

    const emis = state.emiPayments.slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    $('emiTableBody').innerHTML = emis.length ? emis.map(p => {
      const loan = state.loans.find(l => l.id === p.loanId);
      return `
        <tr>
          <td>${esc(p.date||'')}</td>
          <td>${esc(loan ? loan.name : 'Loan')}</td>
          <td>${esc(p.note||'')}</td>
          <td class="right">${fmt(p.amount)}</td>
          <td class="actions"><button class="table-btn danger" data-del-emi="${p.id}">Delete</button></td>
        </tr>`;
    }).join('') : `<tr><td colspan="5" class="empty">No EMI payments logged yet.</td></tr>`;
  }

  function bindBudget() {
    const picker = $('budgetRulePicker');
    if (picker) {
      picker.addEventListener('click', (e) => {
        const btn = e.target.closest('.rule-pill');
        if (!btn) return;
        const rule = btn.dataset.rule;
        state.settings.budgetRule = rule;
        if (rule !== 'custom') {
          saveState();
        }
        renderAll();
      });
    }
    const applyBtn = $('applyCustomRuleBtn');
    if (applyBtn) {
      applyBtn.addEventListener('click', () => {
        const n = parseNum($('customNeedPct').value);
        const w = parseNum($('customWantPct').value);
        const s = parseNum($('customSavingPct').value);
        const msg = $('customRuleMsg');
        if (Math.abs((n + w + s) - 100) > 0.01) {
          if (msg) msg.textContent = `Percentages must add up to 100% (currently ${n + w + s}%).`;
          return;
        }
        if (msg) msg.textContent = '';
        state.settings.budgetRule = 'custom';
        state.settings.customSplit = { need: n, want: w, saving: s };
        saveState();
        renderAll();
      });
    }
  }

  function bindLoans() {
    ['loanPrincipal', 'loanRate', 'loanMonths'].forEach(id => {
      const el = $(id);
      if (el) el.addEventListener('input', updateEmiPreview);
    });
    function updateEmiPreview() {
      const p = parseNum($('loanPrincipal').value);
      const r = parseNum($('loanRate').value);
      const m = parseInt($('loanMonths').value, 10);
      const preview = $('emiPreview');
      if (p > 0 && m > 0) {
        const res = calcEMI(p, r, m);
        $('loanEmi').value = res.emi;
        if (preview) {
          preview.style.display = 'grid';
          preview.innerHTML = `
            <div class="emi-stat"><span>Monthly EMI</span><strong>${fmt(res.emi)}</strong></div>
            <div class="emi-stat"><span>Total Interest</span><strong>${fmt(res.totalInterest)}</strong></div>
            <div class="emi-stat"><span>Total Payable</span><strong>${fmt(res.totalPayable)}</strong></div>
          `;
        }
        const amortWrap = $('amortWrap');
        const amortBody = $('amortBody');
        if (amortWrap && amortBody) {
          amortWrap.style.display = '';
          const rMon = r / 12 / 100;
          let bal = p;
          const rowsHtml = [];
          const cap = Math.min(m, 60);
          for (let i = 1; i <= cap && bal > 0.5; i++) {
            const interest = bal * rMon;
            const prin = Math.min(bal, res.emi - interest);
            bal = Math.max(0, bal - prin);
            rowsHtml.push(`<tr><td>${i}</td><td class="right">${fmt(res.emi)}</td><td class="right">${fmt(Math.round(prin))}</td><td class="right">${fmt(Math.round(interest))}</td><td class="right">${fmt(Math.round(bal))}</td></tr>`);
          }
          if (m > 60) rowsHtml.push(`<tr><td colspan="5" class="muted">Showing first 60 of ${m} months.</td></tr>`);
          amortBody.innerHTML = rowsHtml.join('');
        }
      } else {
        if (preview) preview.style.display = 'none';
        if ($('amortWrap')) $('amortWrap').style.display = 'none';
      }
    }
    $('loanForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('loanId').value || uid();
      const entry = {
        id,
        name: $('loanName').value.trim(),
        principal: parseNum($('loanPrincipal').value),
        emi: parseNum($('loanEmi').value),
        rate: $('loanRate').value,
        start: $('loanStart').value,
        end: $('loanEnd').value,
        note: $('loanNote').value.trim()
      };
      const idx = state.loans.findIndex(x => x.id === id);
      if (idx >= 0) state.loans[idx] = entry; else state.loans.push(entry);
      $('loanForm').reset(); $('loanId').value = '';
      if ($('emiPreview')) $('emiPreview').style.display = 'none';
      saveState(); renderAll();
    });
    $('loanTableBody').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit-loan]');
      const del = e.target.closest('[data-del-loan]');
      if (edit) {
        const l = state.loans.find(x => x.id === edit.dataset.editLoan);
        if (!l) return;
        $('loanId').value = l.id; $('loanName').value = l.name || ''; $('loanPrincipal').value = l.principal;
        $('loanEmi').value = l.emi; $('loanRate').value = l.rate || ''; $('loanStart').value = l.start || '';
        $('loanEnd').value = l.end || ''; $('loanNote').value = l.note || '';
        window.scrollTo({top:0,behavior:'smooth'});
      }
      if (del) {
        if (!confirm('Delete this loan?')) return;
        state.loans = state.loans.filter(x => x.id !== del.dataset.delLoan);
        state.emiPayments = state.emiPayments.filter(p => p.loanId !== del.dataset.delLoan);
        saveState(); renderAll();
      }
    });

    $('emiForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const loanId = $('emiLoan').value;
      if (!loanId) { alert('Add a loan first.'); return; }
      state.emiPayments.push({ id: uid(), loanId, amount: parseNum($('emiAmount').value), date: $('emiDate').value, note: $('emiNote').value.trim() });
      // also add as expense entry for that month (savings/debt? actually EMI is Need per plan) if not duplicate-minded; keep simple: ask? No, user said no cross-checking. We'll just log.
      $('emiForm').reset();
      $('emiDate').value = todayISO();
      saveState(); renderAll();
    });
    $('emiTableBody').addEventListener('click', (e) => {
      const del = e.target.closest('[data-del-emi]');
      if (del) {
        state.emiPayments = state.emiPayments.filter(x => x.id !== del.dataset.delEmi);
        saveState(); renderAll();
      }
    });
  }
  // ---------- Relocation ----------
  function renderRelocation() {
    const planned = sum(state.relocation, r => r.plannedAmount);
    const actual = sum(state.relocation, r => r.actualAmount);
    $('relocPlanned').textContent = fmt(planned);
    $('relocActual').textContent = fmt(actual);
    $('relocDiff').textContent = fmt(actual - planned);
    $('relocDiff').style.color = (actual - planned) > 0 ? 'var(--red)' : 'var(--green)';

    $('relocTableBody').innerHTML = state.relocation.length ? state.relocation.map(r => `
      <tr>
        <td>${esc(r.name||'')}</td>
        <td>${esc(r.date||'')}</td>
        <td><span class="pill ${r.status==='paid'?'ok':'warn'}">${esc(r.status||'planned')}</span></td>
        <td>${esc(r.note||'')}</td>
        <td class="right">${fmt(r.plannedAmount)}</td>
        <td class="right">${fmt(r.actualAmount)}</td>
        <td class="actions">
          <button class="table-btn" data-edit-reloc="${r.id}">Edit</button>
          <button class="table-btn danger" data-del-reloc="${r.id}">Delete</button>
        </td>
      </tr>`).join('') : `<tr><td colspan="7" class="empty">No relocation items yet.</td></tr>`;
  }

  function bindRelocation() {
    $('relocForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('relocId').value || uid();
      const entry = {
        id,
        name: $('relocName').value.trim(),
        plannedAmount: parseNum($('relocPlannedAmt').value),
        actualAmount: parseNum($('relocActualAmt').value),
        date: $('relocDate').value,
        status: $('relocStatus').value,
        note: $('relocNote').value.trim()
      };
      const idx = state.relocation.findIndex(x => x.id === id);
      if (idx >= 0) state.relocation[idx] = entry; else state.relocation.push(entry);
      $('relocForm').reset(); $('relocId').value = '';
      saveState(); renderAll();
    });
    $('relocTableBody').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit-reloc]');
      const del = e.target.closest('[data-del-reloc]');
      if (edit) {
        const r = state.relocation.find(x => x.id === edit.dataset.editReloc);
        if (!r) return;
        $('relocId').value = r.id; $('relocName').value = r.name||''; $('relocPlannedAmt').value = r.plannedAmount;
        $('relocActualAmt').value = r.actualAmount; $('relocDate').value = r.date||''; $('relocStatus').value = r.status||'planned';
        $('relocNote').value = r.note||'';
        window.scrollTo({top:0,behavior:'smooth'});
      }
      if (del) {
        if (!confirm('Delete this relocation item?')) return;
        state.relocation = state.relocation.filter(x => x.id !== del.dataset.delReloc);
        saveState(); renderAll();
      }
    });
  }

  // ---------- Goals / SIPs ----------
  function renderGoals() {
    $('goalTableBody').innerHTML = state.goals.length ? state.goals.map(g => {
      const target = parseNum(g.target);
      const saved = parseNum(g.saved);
      const pct = target > 0 ? Math.min(100, (saved/target)*100) : 0;
      return `
        <tr>
          <td><strong>${esc(g.name)}</strong><div class="muted">${esc(g.note||'')}</div></td>
          <td>${esc(g.type||'')}</td>
          <td>${g.monthly ? fmt(g.monthly) : '<span class="muted">—</span>'}</td>
          <td style="min-width:160px">
            <div class="track"><div class="fill" style="width:${pct}%"></div></div>
            <div class="muted" style="margin-top:4px;font-size:12px">${target ? fmtPct(pct) : 'No target set'}</div>
          </td>
          <td class="right">${fmt(saved)}${target ? ` / ${fmt(target)}` : ''}</td>
          <td class="actions">
            <button class="table-btn" data-edit-goal="${g.id}">Edit</button>
            <button class="table-btn danger" data-del-goal="${g.id}">Delete</button>
          </td>
        </tr>`;
    }).join('') : `<tr><td colspan="6" class="empty">No goals or SIPs yet.</td></tr>`;
  }

  function bindGoals() {
    $('goalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('goalId').value || uid();
      const entry = {
        id, name: $('goalName').value.trim(), type: $('goalType').value,
        monthly: parseNum($('goalMonthly').value), target: parseNum($('goalTarget').value),
        saved: parseNum($('goalSaved').value), dueDay: $('goalDueDay').value, note: $('goalNote').value.trim()
      };
      const idx = state.goals.findIndex(x => x.id === id);
      if (idx >= 0) state.goals[idx] = entry; else state.goals.push(entry);
      $('goalForm').reset(); $('goalId').value = '';
      saveState(); renderAll();
    });
    $('goalTableBody').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit-goal]');
      const del = e.target.closest('[data-del-goal]');
      if (edit) {
        const g = state.goals.find(x => x.id === edit.dataset.editGoal);
        if (!g) return;
        $('goalId').value = g.id; $('goalName').value = g.name||''; $('goalType').value = g.type||'SIP';
        $('goalMonthly').value = g.monthly||''; $('goalTarget').value = g.target||''; $('goalSaved').value = g.saved||'';
        $('goalDueDay').value = g.dueDay||''; $('goalNote').value = g.note||'';
        window.scrollTo({top:0,behavior:'smooth'});
      }
      if (del) {
        if (!confirm('Delete this goal/SIP?')) return;
        state.goals = state.goals.filter(x => x.id !== del.dataset.delGoal);
        saveState(); renderAll();
      }
    });
  }
  // ---------- Bills gallery ----------
  function renderBills() {
    const withBills = state.expenses.filter(e => e.bill).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    $('billsGallery').innerHTML = withBills.length ? withBills.map(e => {
      const isPdf = e.bill.type && e.bill.type.includes('pdf');
      const thumb = isPdf
        ? `<div class="pdf-icon">PDF<br>${esc(e.bill.name || 'attachment')}</div>`
        : `<img src="${e.bill.dataUrl}" alt="Bill" />`;
      return `
        <div class="bill-card">
          <div class="bill-thumb">${thumb}</div>
          <div class="bill-card-body">
            <div class="bill-card-title">${fmt(e.amount)} — ${esc(e.category || 'Expense')}</div>
            <div class="bill-card-meta">${esc(e.date || '')}<br>${esc(e.note || 'No note')}</div>
            <div class="bill-card-actions">
              <button class="btn btn-ghost btn-small" data-view-bill="${e.id}">View</button>
              <button class="btn btn-ghost btn-small" data-edit-expense="${e.id}">Edit expense</button>
            </div>
          </div>
        </div>`;
    }).join('') : `<div class="empty">No bills attached yet. Add an expense and attach a bill/screenshot, or use quick upload below.</div>`;
  }

  function bindBills() {
    $('quickBillUpload').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      if (file.size > 1.5 * 1024 * 1024) {
        alert('File is large. Please use an image under ~1.5 MB (or a small PDF).');
        e.target.value = '';
        return;
      }
      const dataUrl = await readFileAsDataURL(file);
      // create a draft expense and jump to expenses page
      const draft = {
        id: uid(),
        amount: 0,
        date: currentMonth + '-01',
        bucket: 'need',
        category: 'Other needs',
        note: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
        payment: '',
        recurring: 'no',
        bill: { name: file.name, type: file.type, dataUrl }
      };
      state.expenses.push(draft);
      saveState();
      e.target.value = '';
      showPage('expenses');
      // open it for editing
      $('expenseId').value = draft.id;
      $('expenseAmount').value = '';
      $('expenseDate').value = draft.date;
      $('expenseBucket').value = draft.bucket;
      refreshCategoryOptions();
      $('expenseCategory').value = draft.category;
      $('expenseNote').value = draft.note;
      $('expensePayment').value = '';
      $('expenseRecurring').value = 'no';
      editingExpenseBill = draft.bill;
      showBillPreview(editingExpenseBill);
      alert('Bill attached to a draft expense. Please fill the amount/category and click "Save expense".');
      window.scrollTo({top:0,behavior:'smooth'});
    });

    $('billsGallery').addEventListener('click', (e) => {
      const view = e.target.closest('[data-view-bill]');
      const edit = e.target.closest('[data-edit-expense]');
      if (view) {
        const ex = state.expenses.find(x => x.id === view.dataset.viewBill);
        if (ex && ex.bill) openBill(ex.bill);
      }
      if (edit) {
        // delegate to expense edit handler by simulating: navigate and fill
        const ex = state.expenses.find(x => x.id === edit.dataset.editExpense);
        if (!ex) return;
        showPage('expenses');
        $('expenseId').value = ex.id;
        $('expenseAmount').value = ex.amount;
        $('expenseDate').value = ex.date || '';
        $('expenseBucket').value = ex.bucket || 'need';
        refreshCategoryOptions();
        $('expenseCategory').value = ex.category || (CATEGORIES[ex.bucket]||[])[0] || '';
        $('expenseNote').value = ex.note || '';
        $('expensePayment').value = ex.payment || '';
        $('expenseRecurring').value = ex.recurring || 'no';
        editingExpenseBill = ex.bill || null;
        if (editingExpenseBill) showBillPreview(editingExpenseBill);
        else { $('billPreviewWrap').style.display = 'none'; $('billPreview').innerHTML = ''; }
        window.scrollTo({top:0,behavior:'smooth'});
      }
    });
  }
  // ---------- Settings / Export / Import ----------
  function renderSettings() {
    $('settingCurrency').value = state.settings.currency || '₹';
    $('settingBase').value = state.settings.incomeBase || 'net';
    $('settingSalary').value = state.settings.monthlySalary || 0;
  }

  function bindSettings() {
    $('saveSettingsBtn').addEventListener('click', () => {
      state.settings.currency = $('settingCurrency').value.trim() || '₹';
      state.settings.incomeBase = $('settingBase').value;
      state.settings.monthlySalary = parseNum($('settingSalary').value);
      saveState(); renderAll();
    });

    $('exportBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'moneyflow-backup.json'; a.click();
      URL.revokeObjectURL(url);
    });

    $('importInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid file');
        state = Object.assign(defaultState(), parsed);
        saveState(); renderAll();
        alert('Data imported successfully.');
      } catch (err) {
        alert('Could not import file. Please select a valid MoneyFlow JSON backup.');
      }
      e.target.value = '';
    });

    $('resetDataBtn').addEventListener('click', () => {
      if (!confirm('Reset all data to the default plan? This will erase your current entries in this browser.')) return;
      state = defaultState();
      saveState(); renderAll();
    });
  }

  // ---------- Accounts (auth) ----------
  let authMode = 'login';

  function setAuthMode(mode) {
    authMode = (mode === 'register' || mode === 'reset') ? mode : 'login';
    $$('.auth-tab').forEach(t => t.classList.toggle('active', t.dataset.authTab === authMode));
    if (authMode === 'register') {
      $('authTitle').textContent = 'Create your account';
      $('authSubtitle').textContent = 'Create a free account to sync your budget across devices.';
      $('authSubmitBtn').textContent = 'Create account';
      $('authPasswordLabel').textContent = 'Password';
      $('authPassword').setAttribute('autocomplete', 'new-password');
    } else if (authMode === 'reset') {
      $('authTitle').textContent = 'Reset your password';
      $('authSubtitle').textContent = 'We will send a 6-digit OTP to your email.';
      $('authSubmitBtn').textContent = 'Reset password';
      $('authPasswordLabel').textContent = 'New password';
      $('authPassword').setAttribute('autocomplete', 'new-password');
    } else {
      $('authTitle').textContent = 'Welcome back';
      $('authSubtitle').textContent = 'Sign in to sync your budget across devices.';
      $('authSubmitBtn').textContent = 'Sign in';
      $('authPasswordLabel').textContent = 'Password';
      $('authPassword').setAttribute('autocomplete', 'current-password');
    }
    $('authNameField').style.display = authMode === 'register' ? '' : 'none';
    if ($('authOtpField')) $('authOtpField').style.display = authMode === 'reset' ? '' : 'none';
    $('authError').style.display = 'none';
    if ($('authInfo')) $('authInfo').style.display = 'none';
  }

  function openAuthModal(mode) {
    setAuthMode(mode || 'login');
    $('authEmail').value = '';
    $('authPassword').value = '';
    $('authName').value = '';
    $('authModal').classList.add('show');
    setTimeout(() => { try { $('authEmail').focus(); } catch (e) { /* ignore */ } }, 60);
  }

  function closeAuthModal() { $('authModal').classList.remove('show'); }

  function setAuthError(msg) {
    const el = $('authError');
    if (!msg) { el.style.display = 'none'; el.textContent = ''; return; }
    el.textContent = msg; el.style.display = '';
  }

  function renderAuthUI() {
    const label = $('accountLabel');
    const avatar = $('accountAvatar');
    if (currentUser) {
      const name = currentUser.name || currentUser.email;
      label.textContent = (currentUser.name ? currentUser.name.split(' ')[0] : currentUser.email.split('@')[0]) + (currentUser.role === 'admin' ? ' · Admin' : '');
      avatar.textContent = (name || 'U').trim().charAt(0).toUpperCase();
      $('accountBtn').classList.add('signed-in');
      $('accountBtn').title = 'Signed in as ' + currentUser.email + ' — click to manage account';
      $('accountBoxTitle').textContent = 'Signed in as ' + currentUser.email + (currentUser.role === 'admin' ? ' (Admin)' : '');
      $('accountBoxDesc').textContent = 'Your budget data is synced to the cloud database and available on every device you sign in from.';
      $('settingsSignInBtn').style.display = 'none';
      $('settingsSignOutBtn').style.display = '';
      if ($('settingsDeleteAccountBtn')) $('settingsDeleteAccountBtn').style.display = '';
      $('navUsage').style.display = currentUser.role === 'admin' ? '' : 'none';
    } else {
      label.textContent = 'Sign in';
      avatar.textContent = '👤';
      $('accountBtn').classList.remove('signed-in');
      $('accountBtn').title = 'Sign in or create an account';
      $('accountBoxTitle').textContent = 'You are browsing as a guest';
      $('accountBoxDesc').textContent = 'Your data is stored only in this browser. Create a free account to sync it to the cloud and access it from any device.';
      $('settingsSignInBtn').style.display = '';
      $('settingsSignOutBtn').style.display = 'none';
      if ($('settingsDeleteAccountBtn')) $('settingsDeleteAccountBtn').style.display = 'none';
      $('navUsage').style.display = 'none';
    }
  }

  async function loadCloudStateAfterAuth() {
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.state && typeof data.state === 'object') {
          state = Object.assign(defaultState(), data.state);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
          renderAll();
          showSave('Synced to cloud');
          return;
        }
      }
    } catch (e) { /* fall through */ }
    // Cloud has no data yet: keep whatever is on screen and push it up.
    renderAll();
    saveState(true);
  }

  async function submitAuth(e) {
    if (e) e.preventDefault();
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    const name = $('authName').value.trim();
    if (!email || !password) { setAuthError('Email and password are required.'); return; }
    if ((authMode === 'register' || authMode === 'reset') && password.length < 8) { setAuthError('Password must be at least 8 characters.'); return; }
    setAuthError('');
    if ($('authInfo')) $('authInfo').style.display = 'none';
    const btn = $('authSubmitBtn');
    btn.disabled = true;
    btn.textContent = authMode === 'register' ? 'Creating account...' : (authMode === 'reset' ? 'Resetting password...' : 'Signing in...');
    try {
      if (authMode === 'reset') {
        const code = ($('authOtpCode') && $('authOtpCode').value.trim()) || '';
        if (!code) throw new Error('Please enter the 6-digit OTP sent to your email.');
        const res = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reset_password', email, code, newPassword: password, visitorId: visitorId() })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Could not reset password.');
        setAuthMode('login');
        if ($('authInfo')) { $('authInfo').textContent = data.message || 'Password updated! Sign in now.'; $('authInfo').style.display = ''; }
        return;
      }
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: authMode, email, password, name, visitorId: visitorId() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      currentUser = data.user || null;
      closeAuthModal();
      renderAuthUI();
      await loadCloudStateAfterAuth();
      track('event', { event: authMode === 'register' ? 'signup' : 'signin' });
    } catch (err) {
      setAuthError(err.message || 'Something went wrong. Please try again.');
    } finally {
      btn.disabled = false;
      if (authMode !== 'login' || ($('authInfo') && $('authInfo').style.display === 'none')) setAuthMode(authMode);
    }
  }

  async function signOut() {
    try {
      await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'logout', visitorId: visitorId() }) });
    } catch (e) { /* ignore */ }
    currentUser = null;
    renderAuthUI();
    showPage('dashboard');
    showSave('Signed out (saved locally)');
  }

  function bindAuth() {
    $('accountBtn').addEventListener('click', () => {
      if (currentUser) showPage('settings');
      else openAuthModal('login');
    });
    $('settingsSignInBtn').addEventListener('click', () => openAuthModal('login'));
    $('settingsSignOutBtn').addEventListener('click', signOut);
    if ($('settingsDeleteAccountBtn')) {
      $('settingsDeleteAccountBtn').addEventListener('click', async () => {
        if (!confirm('Permanently delete your account and all saved cloud data? This cannot be undone.')) return;
        const res = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete_account' }) });
        if (res.ok) {
          currentUser = null;
          renderAuthUI();
          showPage('dashboard');
          showSave('Account deleted');
        } else {
          alert('Could not delete account. Please try again.');
        }
      });
    }
    if ($('authSendOtpBtn')) {
      $('authSendOtpBtn').addEventListener('click', async () => {
        const email = $('authEmail').value.trim();
        if (!email) { setAuthError('Enter your email first.'); return; }
        setAuthError('');
        const btn = $('authSendOtpBtn');
        btn.disabled = true; btn.textContent = 'Sending...';
        try {
          const res = await fetch('/api/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'send_otp', email, purpose: 'reset', visitorId: visitorId() })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Could not send OTP.');
          if ($('authInfo')) { $('authInfo').textContent = data.message || 'OTP sent!'; $('authInfo').style.display = ''; }
        } catch (err) {
          setAuthError(err.message || 'Could not send OTP.');
        } finally {
          btn.disabled = false; btn.textContent = 'Send OTP';
        }
      });
    }
    if ($('exportExpensesCsvBtn')) {
      $('exportExpensesCsvBtn').addEventListener('click', () => {
        const exps = getMonthExpenses(currentMonth);
        downloadCsv(
          `moneyflow-expenses-${currentMonth}.csv`,
          ['Date', 'Category', 'Bucket', 'Payment Mode', 'Recurring', 'Note', 'Amount'],
          exps.map(e => [e.date, e.category, e.bucket, e.payment || '', e.recurring ? 'Yes' : 'No', e.note || '', e.amount])
        );
      });
    }
    if ($('copyRecurringBtn')) {
      $('copyRecurringBtn').addEventListener('click', () => {
        const rec = state.expenses.filter(e => e.recurring === 'yes' || e.recurring === true);
        if (!rec.length) { alert('No recurring expenses found yet. Mark an expense as Recurring: Yes first.'); return; }
        const existing = getMonthExpenses(currentMonth);
        let added = 0;
        const seen = new Set();
        rec.forEach(e => {
          const key = (e.category || '') + '|' + (e.note || '') + '|' + e.amount;
          if (seen.has(key)) return;
          seen.add(key);
          const already = existing.some(x => (x.category || '') === (e.category || '') && (x.note || '') === (e.note || '') && parseNum(x.amount) === parseNum(e.amount));
          if (!already) {
            state.expenses.push({ ...e, id: uid(), date: currentMonth + '-01', bill: null });
            added++;
          }
        });
        if (added > 0) { saveState(); renderAll(); alert(`Copied ${added} recurring expense(s) into ${monthLabel(currentMonth)}.`); }
        else { alert('All recurring expenses are already in this month.'); }
      });
    }
    if ($('usageExportCsvBtn')) {
      $('usageExportCsvBtn').addEventListener('click', async () => {
        try {
          const res = await fetch('/api/admin', { cache: 'no-store' });
          if (!res.ok) return alert('Admin access required.');
          const d = await res.json();
          downloadCsv(
            'moneyflow-usage-report.csv',
            ['Email', 'Role', 'Joined', 'Last Login', 'Last Seen', 'Views', 'Chats', 'Has Data'],
            (d.users || []).map(u => [u.email, u.role, u.createdAt, u.lastLoginAt, u.lastSeenAt, u.views, u.chats, u.hasData ? 'Yes' : 'No'])
          );
        } catch (e) { alert('Failed to export usage report.'); }
      });
    }
    $('authCloseBtn').addEventListener('click', closeAuthModal);
    $('authModal').addEventListener('click', (e) => { if (e.target === $('authModal')) closeAuthModal(); });
    $$('.auth-tab').forEach(t => t.addEventListener('click', () => setAuthMode(t.dataset.authTab)));
    $('authForm').addEventListener('submit', submitAuth);
  }

  // ---------- Usage analytics (admin) ----------
  function fmtDateTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function fmtDay(day) {
    const d = new Date(day + 'T00:00:00Z');
    return isNaN(d.getTime()) ? day : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
  }
  function timeAgo(iso) {
    if (!iso) return '—';
    const t = new Date(iso).getTime(); if (!t) return '—';
    const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }

  async function renderUsage() {
    const empty = $('usageEmpty');
    if (!currentUser || currentUser.role !== 'admin') {
      empty.style.display = ''; empty.textContent = 'Admin access required. Sign in with the admin account.';
      return;
    }
    empty.style.display = 'none';
    try {
      const res = await fetch('/api/admin', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not load usage stats');
      const t = data.totals || {};
      $('usageUsers').textContent = t.users ?? 0;
      $('usageUsersMeta').textContent = (t.signupsToday || 0) + ' new today';
      $('usageActive').textContent = (t.activeUsers15m ?? 0) + ' users';
      $('usageActiveMeta').textContent = (t.activeVisitors15m || 0) + ' visitors active in last 15 min';
      $('usageViews').textContent = t.pageviewsToday ?? 0;
      $('usageViewsMeta').textContent = (t.visitorsToday || 0) + ' unique today · ' + (t.pageviewsTotal || 0) + ' all time';
      $('usageChats').textContent = t.chatsToday ?? 0;
      $('usageChatsMeta').textContent = (t.chatsTotal || 0) + ' all time · ' + (t.loginsToday || 0) + ' logins today';
      $('usageUpdated').textContent = 'Updated ' + fmtDateTime(data.generatedAt) + ' · DB: ' + (data.db || '—');

      const daily = data.daily || [];
      const max = Math.max(1, ...daily.map(d => d.pageviews || 0));
      $('usageDaily').innerHTML = daily.map(d => {
        const h = Math.max(4, Math.round(((d.pageviews || 0) / max) * 100));
        return '<div class="usage-bar-col" title="' + esc(d.date) + ' — ' + (d.pageviews || 0) + ' views, ' + (d.visitors || 0) + ' visitors, ' + (d.chats || 0) + ' chats">' +
          '<div class="usage-bar-count">' + (d.pageviews || 0) + '</div>' +
          '<div class="usage-bar-track"><div class="usage-bar-fill" style="height:' + h + '%"></div></div>' +
          '<div class="usage-bar-label">' + esc(fmtDay(d.date)) + '</div></div>';
      }).join('');

      const events = data.events || [];
      $('usageEventsBody').innerHTML = events.length ? events.map(ev => {
        const who = ev.email || (ev.visitorId ? 'Guest ' + ev.visitorId.slice(-4) : 'Guest');
        let details = ev.path || '';
        if (ev.meta && ev.meta.view) details = 'page: ' + ev.meta.view;
        if (ev.meta && ev.meta.mode) details = 'AI mode: ' + ev.meta.mode;
        return '<tr><td>' + esc(timeAgo(ev.createdAt)) + '</td><td><span class="event-pill ev-' + esc(ev.type) + '">' + esc(ev.type) + '</span></td><td>' + esc(who) + '</td><td class="muted">' + esc(details) + '</td></tr>';
      }).join('') : '<tr><td colspan="4" class="empty">No activity yet.</td></tr>';

      const users = data.users || [];
      $('usageUsersBody').innerHTML = users.length ? users.map(u =>
        '<tr><td>' + esc(u.email) + (u.name ? ' <span class="muted">(' + esc(u.name) + ')</span>' : '') + '</td>' +
        '<td><span class="role-pill role-' + esc(u.role) + '">' + esc(u.role) + '</span></td>' +
        '<td>' + esc(fmtDateTime(u.createdAt)) + '</td>' +
        '<td>' + esc(fmtDateTime(u.lastLoginAt)) + '</td>' +
        '<td title="' + esc(u.lastSeen || '') + '">' + esc(timeAgo(u.lastSeen)) + '</td>' +
        '<td class="right">' + (u.pageviews || 0) + '</td>' +
        '<td class="right">' + (u.chats || 0) + '</td>' +
        '<td>' + (u.hasData ? '✅ saved' : '—') + '</td></tr>'
      ).join('') : '<tr><td colspan="8" class="empty">No users yet.</td></tr>';

      const chats = data.chats || [];
      $('usageChatsBody').innerHTML = chats.length ? chats.map(c =>
        '<tr><td>' + esc(timeAgo(c.createdAt)) + '</td><td>' + esc(c.email || 'Guest') + '</td><td><span class="event-pill ev-chat">' + esc(c.mode || '—') + '</span></td><td>' + esc(c.question) + '</td></tr>'
      ).join('') : '<tr><td colspan="4" class="empty">No AI questions yet.</td></tr>';
    } catch (e) {
      empty.style.display = ''; empty.textContent = 'Could not load usage stats: ' + (e.message || 'unknown error');
    }
  }

  // ---------- Global UI ----------
  function bindNav() {
    $$('.nav-item').forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.page)));
    $$('[data-goto]').forEach(btn => btn.addEventListener('click', () => showPage(btn.dataset.goto)));

    $('monthPicker').value = currentMonth;
    $('monthPicker').addEventListener('change', (e) => {
      currentMonth = clampMonth(e.target.value);
      renderAll();
    });

    $('quickAddBtn').addEventListener('click', () => showPage('expenses'));
    $('closeModalBtn').addEventListener('click', () => $('expenseModal').classList.remove('show'));
    $('cancelModalBtn').addEventListener('click', () => $('expenseModal').classList.remove('show'));
    $('goToExpensesBtn').addEventListener('click', () => { $('expenseModal').classList.remove('show'); showPage('expenses'); });
    $('expenseModal').addEventListener('click', (e) => { if (e.target === $('expenseModal')) $('expenseModal').classList.remove('show'); });
    const usageBtn = $('usageRefreshBtn');
    if (usageBtn) usageBtn.addEventListener('click', renderUsage);
  }

  function setDefaultDates() {
    const d = currentMonth + '-01';
    if ($('incomeDate')) $('incomeDate').value = d;
    if ($('expenseDate')) $('expenseDate').value = d;
    if ($('emiDate')) $('emiDate').value = todayISO();
  }

  // ---------- AI Advisor ----------
  function appendChat(role, text) {
    const wrap = document.getElementById('chatMessages');
    const div = document.createElement('div');
    div.className = 'chat-msg ' + (role === 'user' ? 'user' : 'bot');
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    bubble.textContent = text;
    div.appendChild(bubble);
    wrap.appendChild(div);
    wrap.scrollTop = wrap.scrollHeight;
  }

  async function sendChat(question) {
    const q = (question || '').trim();
    if (!q) return;
    appendChat('user', q);
    chatInput.value = '';
    const btn = chatSendBtn;
    btn.disabled = true; btn.textContent = 'Thinking...';
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q, month: currentMonth, state: state, visitorId: visitorId() })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chat failed');
      appendChat('bot', data.answer || 'No answer.');
      const pill = aiModePill;
      if (pill) pill.textContent = 'Mode: ' + (data.mode === 'llm' ? 'LLM (personalized)' : 'Rule-based (personalized)');
    } catch (e) {
      appendChat('bot', 'Could not reach the AI advisor. Make sure the server is running (npm start).');
    } finally {
      btn.disabled = false; btn.textContent = 'Send';
    }
  }

  function bindChat() {
    const send = () => sendChat(chatInput.value);
    chatSendBtn.addEventListener('click', send);
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    $$('.quick-q').forEach(btn => btn.addEventListener('click', () => sendChat(btn.dataset.q || btn.textContent)));
  }

  async function init() {
    state = await loadState();
    bindNav();
    bindIncome();
    bindExpenses();
    bindBudget();
    bindLoans();
    bindRelocation();
    bindGoals();
    bindBills();
    bindSettings();
    bindAuth();
    bindChat();
    bindPlan6();
    renderAuthUI();
    setDefaultDates();
    refreshCategoryOptions();
    renderAll();
    track('pageview', { first: true });
    showSave(currentUser ? 'Synced to cloud' : 'Saved locally');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
