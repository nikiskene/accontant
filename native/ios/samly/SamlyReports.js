/* Screen-only financial overview. Uses the exact generated P/L table;
   never rewrites table cells, RPCs, exported data, or PDF content. */
(() => {
  function readNumber(text, locale) {
    const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
    const group = parts.find(p => p.type === 'group')?.value;
    const decimal = parts.find(p => p.type === 'decimal')?.value;
    let value = String(text).trim().replace(/[\s\u00a0\u202f]/g, '');
    if (group) value = value.split(group).join('');
    if (decimal && decimal !== '.') value = value.split(decimal).join('.');
    if (!/^[+-]?\d+(\.\d+)?$/.test(value)) throw new Error('Invalid report amount');
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error('Invalid report amount');
    return number;
  }
  function summarize(rows) {
    if (!rows.length) throw new Error('No report rows');
    let revenue = 0, costs = 0;
    for (const row of rows) {
      if (!Number.isFinite(row.amount)) throw new Error('Invalid report amount');
      if (row.type === 'income' || row.type === 'revenue') revenue -= row.amount;
      else if (row.type === 'expense' || row.type === 'cogs') costs += row.amount;
      else throw new Error('Unrecognised P/L account type');
    }
    const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
    return { revenue: round(revenue), costs: round(costs), profit: round(revenue - costs) };
  }
  if (typeof window !== 'undefined') window.SamlyReportMath = { readNumber, summarize };
  if (typeof document === 'undefined') return;
  if (location.hostname !== 'samly.cc' || document.contentType !== 'text/html') return;
  let last = '';
  let scheduled = false;
  const chartId = 'samly-report-overview';
  function update() {
    scheduled = false;
    const heading = document.querySelector('#root h1');
    const table = [...document.querySelectorAll('#root table')].find(t => {
      const names = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase());
      return names.includes('type') && names.some(n => /^amount(?:\s|$)/.test(n));
    });
    const old = document.getElementById(chartId);
    if (location.pathname !== '/reports' || heading?.textContent.trim() !== 'Reports' || !table) {
      if (old) old.remove(); last = ''; return;
    }
    const result = table.closest('.bg-white.rounded-lg.shadow');
    if (!result) return;
    const context = result.querySelector('h2')?.parentElement?.textContent || '';
    const signature = context + table.textContent;
    if (signature === last && old) return;
    last = signature;
    const headers = [...table.querySelectorAll('thead th')].map(th => th.textContent.trim().toLowerCase());
    const typeIndex = headers.indexOf('type');
    const amountIndex = headers.findIndex(n => /^amount(?:\s|$)/.test(n));
    const locale = undefined; // Matches Number.toLocaleString(undefined) in Reports.tsx.
    let summary;
    try {
      const rows = [...table.querySelectorAll('tbody tr')].map(tr => {
        const cells = tr.querySelectorAll('td');
        return { type: cells[typeIndex].textContent.trim(), amount: readNumber(cells[amountIndex].textContent, locale) };
      });
      summary = summarize(rows);
    } catch (_) { if (old) old.remove(); return; }
    const currency = /Reporting currency:\s*([A-Z]{3})/.exec(context)?.[1];
    if (!currency) { if (old) old.remove(); return; }
    const fmt = n => new Intl.NumberFormat(locale, { style:'currency', currency, currencyDisplay:'code', maximumFractionDigits:2 }).format(n);
    const section = document.createElement('section');
    section.id = chartId;
    section.className = 'samly-report-overview';
    section.setAttribute('aria-label', 'Profit and loss overview');
    const title = document.createElement('h2'); title.textContent = 'Your numbers, at a glance'; section.append(title);
    const description = document.createElement('p'); description.textContent = 'Revenue, costs and result for the generated report. ' + currency + ' · net of VAT.'; section.append(description);
    const items = [['Revenue', summary.revenue], ['Costs', summary.costs], ['Net result', summary.profit]];
    const max = Math.max(1, ...items.map(([,value]) => Math.abs(value)));
    for (const [label, value] of items) {
      const row = document.createElement('div'); row.className = 'samly-chart-row';
      const name = document.createElement('span'); name.textContent = label;
      const amount = document.createElement('strong'); amount.textContent = fmt(value);
      const track = document.createElement('div'); track.className = 'samly-chart-track'; track.setAttribute('aria-hidden', 'true');
      const bar = document.createElement('div'); bar.className = 'samly-chart-bar';
      bar.style.width = (Math.abs(value) / max * 50) + '%';
      bar.style.left = value < 0 ? (50 - Math.abs(value) / max * 50) + '%' : '50%';
      if (value < 0) bar.classList.add('samly-chart-negative');
      if (label === 'Costs') bar.classList.add('samly-chart-cost');
      track.append(bar); row.append(name, amount, track); section.append(row);
    }
    const note = document.createElement('p'); note.className = 'samly-chart-note';
    note.textContent = 'Based on the account rows below. Revenue is not the same as cash received. Currencies use the report’s conversion rates; compare the same company and dates.'; section.append(note);
    if (old) old.replaceWith(section); else result.before(section);
  }
  const observer = new MutationObserver(() => {
    if (!scheduled) { scheduled = true; requestAnimationFrame(update); }
  });
  observer.observe(document.getElementById('root'), { childList:true, subtree:true, characterData:true });
  update();
})();
