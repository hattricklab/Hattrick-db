// ---------- Admin: Profit & Loss — Excel-style grid (months as columns) ----------
  const PNL_MONTH_NAMES_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const PNL_COGS_CATEGORIES = ['SRM Settlement', 'Home Collection Charge'];
  const PNL_CATEGORY_ORDER = ['Rent','Electricity (EB Bill)','Salary','Recharge','Water Can','Interest on EMI',
    'SRM Settlement','Home Collection Charge','Supplies','Maintenance','Misc','Other'];

  // Normalizes for comparison only (trims + collapses spaces + lowercases) so
  // "srm settlement", " SRM Settlement", "SRM  Settlement" etc. all still
  // correctly count as Cost of Goods Sold instead of silently falling into
  // regular Expenses. The ORIGINAL casing is still what gets displayed.
  function pnlNormalizeCat(str){
    return String(str || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }
  const PNL_COGS_NORMALIZED = PNL_COGS_CATEGORIES.map(pnlNormalizeCat);

  function pnlIsCogsCategory(cat){
    return PNL_COGS_NORMALIZED.includes(pnlNormalizeCat(cat));
  }

  // Accepts "YYYY-MM-DD" (normal) or "DD/MM/YYYY" (older CSV-imported rows)
  // and always returns a "YYYY-MM" grouping key, or null if unparseable.
  function pnlMonthKey(dateStr){
    if (!dateStr) return null;
    const s = String(dateStr).trim();
    if (/^\d{4}-\d{2}/.test(s)) return s.slice(0, 7);
    const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}`;
    return null;
  }

  function pnlFormatMonth(key){
    const [y, mo] = key.split('-');
    return `${PNL_MONTH_NAMES_SHORT[parseInt(mo, 10) - 1]}-${y.slice(2)}`;
  }

  function pnlSortCategories(cats){
    const known = PNL_CATEGORY_ORDER.filter(c => cats.includes(c));
    const unknown = cats.filter(c => !PNL_CATEGORY_ORDER.includes(c)).sort();
    return [...known, ...unknown];
  }

  // ---- Category rules come from the Supabase `categories` table (pnl_type + group). ----
  // pnl_type: cogs | opex | exclude (not a profit/loss item) | income (amount-in only)
  let pnlCatMap = {};
  let pnlLastData = null; // numbers behind the table; used by the Excel export
  async function pnlLoadCategoryMap(){
    pnlCatMap = {};
    const { data, error } = await sb.from('categories').select('kind, name, group_name, pnl_type, sort_order, needs_review').limit(3000);
    if (error || !data) return false;
    data.forEach(c => { pnlCatMap[c.kind + '|' + pnlNormalizeCat(c.name)] = c; });
    return true;
  }
  function pnlClassify(kind, cat){
    const hit = pnlCatMap[kind + '|' + pnlNormalizeCat(cat)];
    if (hit && hit.pnl_type) return hit.pnl_type;
    if (kind === 'amount_in') return 'exclude';
    return pnlIsCogsCategory(cat) ? 'cogs' : 'opex'; // older behaviour if the type is not set
  }
  // [{group, cats:[...]}] ordered like the Category settings (sort_order), groups kept together
  function pnlGroupCats(kind, cats){
    const info = c => pnlCatMap[kind + '|' + pnlNormalizeCat(c)] || {};
    const groups = {};
    cats.forEach(c => {
      const i = info(c);
      const g = i.group_name || 'Other / New';
      (groups[g] = groups[g] || { group: g, order: 9999, cats: [] });
      groups[g].order = Math.min(groups[g].order, i.sort_order != null ? i.sort_order : 9999);
      groups[g].cats.push(c);
    });
    return Object.values(groups).sort((a, b) => a.order - b.order).map(g => ({
      group: g.group.replace(/^[0-9A-Z]\.\s*/, ''),
      cats: g.cats.sort((a, b) => (info(a).sort_order ?? 9999) - (info(b).sort_order ?? 9999) || a.localeCompare(b))
    }));
  }

  async function pnlLoad(){
    const thead = document.getElementById('pnlTableHead');
    const tbody = document.getElementById('pnlTableBody');
    if (!tbody) return;
    tbody.innerHTML = '<tr><td class="empty">Loading…</td></tr>';

    await pnlLoadCategoryMap();
    const ledgerCols = 'invoiceDate, invoiceNumber, invoiceTotal, discount, otherCharges, customerPaidAmount, type';
    let ledgerRes = await sb.from('ledger').select(ledgerCols + ', category').limit(5000);
    if (ledgerRes.error) ledgerRes = await sb.from('ledger').select(ledgerCols).limit(5000); // category column not added yet
    const [{ data: expRows }, { data: clearanceRows }] = await Promise.all([
      sb.from('expenses').select('date, category, amount').limit(5000),
      sb.from('payment_clearances').select('invoiceNumber, amount').limit(5000)
    ]);
    const invRows = ledgerRes.data;

    // Sum of payments already collected against each invoice's original
    // balanceDue (payment_clearances is a separate table, never rolled back
    // into ledger.balanceDue itself — without this, Outstanding would keep
    // counting invoices that were actually paid off later).
    const clearedByInvoice = {};
    (clearanceRows || []).forEach(c => {
      const amt = parseFloat(c.amount) || 0;
      clearedByInvoice[c.invoiceNumber] = (clearedByInvoice[c.invoiceNumber] || 0) + amt;
    });

    const months = {};
    const ensureMonth = (key) => months[key] || (months[key] = {
      sales: 0, outstanding: 0, cogsByCategory: {}, expByCategory: {},
      incomeByCategory: {}, excludedExp: {}, excludedIn: {}
    });

    (invRows || []).forEach(r => {
      const key = pnlMonthKey(r.invoiceDate);
      if (!key) return;
      const m = ensureMonth(key);
      if (r.type === 'AMOUNT_IN'){
        // Money put in by hand: only categories marked "income" reach the P&L (Other Income);
        // capital, loans, advance returns etc. are shown below the P&L, never as profit.
        const amtIn = parseFloat(r.customerPaidAmount) || 0;
        const catIn = (r.category || '').trim() || 'Uncategorised';
        const bucketIn = pnlClassify('amount_in', catIn) === 'income' ? m.incomeByCategory : m.excludedIn;
        bucketIn[catIn] = (bucketIn[catIn] || 0) + amtIn;
        return;
      }
      if (r.type && r.type !== 'INVOICE') return; // transfers etc. are never sales
      // The stored grandTotal column has been found to be unreliable on
      // some rows (sometimes = invoiceTotal, sometimes = amount paid,
      // sometimes 0) — so Sales is computed fresh here instead of trusted
      // from that column.

// NEW FIXED CODE (Direct Base Total Calculation):
      const invoiceTotal = parseFloat(r.invoiceTotal) || 0; // Already Discount subtract aana final total
      // invoiceTotal is the FINAL amount: already after discount and already includes other charges.
      // So Sales = invoiceTotal only (adding otherCharges again would count them twice).
      const trueGrandTotal = Math.max(0, invoiceTotal);
      m.sales += trueGrandTotal;


      const paidAmount = parseFloat(r.customerPaidAmount) || 0;
      const trueBalanceDue = Math.max(0, trueGrandTotal - paidAmount);
      const cleared = clearedByInvoice[r.invoiceNumber] || 0;
      m.outstanding += Math.max(0, trueBalanceDue - cleared);
    });

    (expRows || []).forEach(r => {
      const key = pnlMonthKey(r.date);
      if (!key) return;
      const m = ensureMonth(key);
      const amt = parseFloat(r.amount) || 0;
      const catDisplay = (r.category || 'Misc').trim() || 'Misc';
      const kindOfCat = pnlClassify('expense', catDisplay);
      const bucket = kindOfCat === 'cogs' ? m.cogsByCategory : (kindOfCat === 'exclude' ? m.excludedExp : m.expByCategory);
      bucket[catDisplay] = (bucket[catDisplay] || 0) + amt;
    });

    const monthKeys = Object.keys(months).sort(); // oldest → newest, left to right, like the sheet

    if (monthKeys.length === 0){
      thead.innerHTML = '<tr><th>Income</th></tr>';
      tbody.innerHTML = '<tr><td class="empty">No data yet — add some invoices or expenses first.</td></tr>';
      return;
    }

    // Only show category rows that actually have data in at least one shown month.
    const allCogsCats = new Set();
    const allExpCats = new Set();
    monthKeys.forEach(k => {
      Object.keys(months[k].cogsByCategory).forEach(c => allCogsCats.add(c));
      Object.keys(months[k].expByCategory).forEach(c => allExpCats.add(c));
    });
    const cogsGroups = pnlGroupCats('expense', [...allCogsCats]);
    const expGroups = pnlGroupCats('expense', [...allExpCats]);
    const allIncomeCats = new Set(), allExclExp = new Set(), allExclIn = new Set();
    monthKeys.forEach(k => {
      Object.keys(months[k].incomeByCategory).forEach(c => allIncomeCats.add(c));
      Object.keys(months[k].excludedExp).forEach(c => allExclExp.add(c));
      Object.keys(months[k].excludedIn).forEach(c => allExclIn.add(c));
    });
    const sumOf = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const groupRow = (label) => `<tr class="pnl-row-sub"><td colspan="${monthKeys.length + 1}" style="font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-dim); padding-top:10px;">${escapeHtml(label)}</td></tr>`;

    pnlLastData = { monthKeys, months, cogsGroups, expGroups, incomeCats: [...allIncomeCats].sort(), exclExp: [...allExclExp].sort(), exclIn: [...allExclIn].sort() };

    const currentMonthKey = pnlMonthKey(acctToday());

    // ---------- Header ----------
    thead.innerHTML = `<tr><th>Income</th>${monthKeys.map(k =>
      `<th class="${k === currentMonthKey ? 'pnl-current-month' : ''}">${pnlFormatMonth(k)}</th>`
    ).join('')}</tr>`;

    // ---------- Body ----------
    const rupee = (n) => n ? acctFmt(n) : '<span class="pnl-zero">–</span>';
    // cat given -> the number is clickable and opens the Ledger filtered to that category + month
    const cell = (fn, cat) => monthKeys.map(k => {
      const v = fn(months[k]);
      const clickable = cat && cat !== 'Uncategorised' && Math.abs(v) > 0.009;
      return `<td class="${k === currentMonthKey ? 'pnl-current-month' : ''}"${clickable ? ` data-cat="${escapeHtml(cat)}" data-month="${k}" title="Click to see these entries" style="cursor:pointer; text-decoration:underline dotted;"` : ''}>${rupee(v)}</td>`;
    }).join('');

    const rows = [];

    rows.push(`<tr class="pnl-row-highlight"><td>Sales</td>${cell(m => m.sales)}</tr>`);

    rows.push(`<tr class="pnl-row-highlight"><td>Cost of Goods Sold</td>${cell(m => Object.values(m.cogsByCategory).reduce((a,b)=>a+b,0))}</tr>`);
    cogsGroups.forEach(g => {
      rows.push(groupRow(g.group));
      g.cats.forEach(cat => rows.push(`<tr class="pnl-row-sub"><td>${escapeHtml(cat)}</td>${cell(m => m.cogsByCategory[cat] || 0, cat)}</tr>`));
    });

    rows.push(`<tr class="pnl-row-highlight pnl-row-bold"><td>Gross Profit (Sales − COGS)</td>${cell(m => {
      const cogsTotal = Object.values(m.cogsByCategory).reduce((a,b)=>a+b,0);
      return m.sales - cogsTotal;
    })}</tr>`);

    rows.push(`<tr class="pnl-row-section"><td>Expenses</td>${monthKeys.map(() => '<td></td>').join('')}</tr>`);
    expGroups.forEach(g => {
      rows.push(groupRow(g.group));
      g.cats.forEach(cat => rows.push(`<tr class="pnl-row-sub"><td>${escapeHtml(cat)}</td>${cell(m => m.expByCategory[cat] || 0, cat)}</tr>`));
    });

    rows.push(`<tr class="pnl-row-danger pnl-row-bold"><td>Total Expenses</td>${cell(m => Object.values(m.expByCategory).reduce((a,b)=>a+b,0))}</tr>`);

    if (allIncomeCats.size){
      rows.push(`<tr class="pnl-row-highlight"><td>Other Income</td>${cell(m => sumOf(m.incomeByCategory))}</tr>`);
      [...allIncomeCats].sort().forEach(cat => {
        rows.push(`<tr class="pnl-row-sub"><td>${escapeHtml(cat)}</td>${cell(m => m.incomeByCategory[cat] || 0, cat)}</tr>`);
      });
    }

    rows.push(`<tr class="pnl-row-net pnl-row-bold"><td>Net Profit</td>${monthKeys.map(k => {
      const m = months[k];
      const net = m.sales - sumOf(m.cogsByCategory) - sumOf(m.expByCategory) + sumOf(m.incomeByCategory);
      const cls = k === currentMonthKey ? 'pnl-current-month' : '';
      return `<td class="${cls}" style="color:${net >= 0 ? 'var(--moss)' : 'var(--red)'}; font-weight:700;">${acctFmt(net)}</td>`;
    }).join('')}</tr>`);

    rows.push(`<tr class="pnl-row-outstanding"><td>Outstanding</td>${cell(m => m.outstanding)}</tr>`);

    // Money that moved but is NOT profit or loss — shown so nothing is hidden.
    if (allExclExp.size || allExclIn.size){
      rows.push(`<tr class="pnl-row-section"><td>Not counted in profit (money movements)</td>${monthKeys.map(() => '<td></td>').join('')}</tr>`);
      [...allExclExp].sort().forEach(cat => {
        rows.push(`<tr class="pnl-row-sub"><td>${escapeHtml(cat)} <span style="opacity:.6;">(paid out)</span></td>${cell(m => m.excludedExp[cat] || 0, cat)}</tr>`);
      });
      [...allExclIn].sort().forEach(cat => {
        rows.push(`<tr class="pnl-row-sub"><td>${escapeHtml(cat)} <span style="opacity:.6;">(received)</span></td>${cell(m => m.excludedIn[cat] || 0, cat)}</tr>`);
      });
    }

    tbody.innerHTML = rows.join('');
    tbody.querySelectorAll('td[data-cat]').forEach(td => td.addEventListener('click', () => {
      if (typeof ledgerJumpTo === 'function') ledgerJumpTo({ category: td.dataset.cat, month: td.dataset.month });
    }));
    pnlRenderCategoryPanel();
  }

  // ---- Category settings: admin decides how each category counts in the P&L ----
  async function pnlRenderCategoryPanel(){
    const box = document.getElementById('pnlCategoryPanel');
    if (!box) return;
    const { data, error } = await sb.from('categories').select('id, kind, name, group_name, pnl_type, sort_order, needs_review, is_system, locked').order('kind').order('sort_order').order('name').limit(3000);
    if (error || !data || !data.length || !data.some(c => c.pnl_type)){
      box.innerHTML = '<p class="hint">Category settings appear after the Step 3 SQL is run.</p>';
      return;
    }
    // categories staff added (needs review) go to the TOP so the admin sees them straight away
    const ordered = data.map((c, i) => ({ c, i }))
      .sort((x, y) => x.c.kind.localeCompare(y.c.kind) || (y.c.needs_review ? 1 : 0) - (x.c.needs_review ? 1 : 0) || x.i - y.i).map(x => x.c);
    const reviewCount = data.filter(c => c.needs_review).length;

    // names used by entries but not present in the list (e.g. typed before the list existed)
    const known = new Set(data.map(c => c.kind + '|' + pnlNormalizeCat(c.name)));
    const [{ data: usedExp }, { data: usedIn }] = await Promise.all([
      sb.from('expenses').select('category, date').limit(5000),
      sb.from('ledger').select('category, invoiceDate').eq('type', 'AMOUNT_IN').limit(5000)
    ]);
    const missing = [];
    const seenMissing = new Set();
    const addMissing = (kind, rows) => (rows || []).forEach(r => {
      const n = (r.category || '').trim(); const k = kind + '|' + pnlNormalizeCat(n);
      if (n && !known.has(k) && !seenMissing.has(k)){ seenMissing.add(k); missing.push({ kind, name: n }); }
    });
    addMissing('expense', usedExp); addMissing('amount_in', usedIn);
    // how many entries use each category, and when it was last used
    const usage = {};
    const countUse = (kind, rows, dateKey) => (rows || []).forEach(r => {
      const n = (r.category || '').trim(); if (!n) return;
      const k = kind + '|' + pnlNormalizeCat(n);
      const u = usage[k] = usage[k] || { n: 0, last: '' };
      u.n += 1; if ((r[dateKey] || '') > u.last) u.last = r[dateKey] || '';
    });
    countUse('expense', usedExp, 'date'); countUse('amount_in', usedIn, 'invoiceDate');
    const useText = (c) => {
      const u = usage[c.kind + '|' + pnlNormalizeCat(c.name)];
      if (!u) return '<span class="cust-meta">no entries</span>';
      const d = u.last ? new Date(u.last).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';
      return `<span class="cust-meta">${u.n} entr${u.n === 1 ? 'y' : 'ies'}${d ? ' · last ' + d : ''}</span>`;
    };

    const opts = (kind, cur) => (kind === 'expense'
      ? [['cogs','Direct cost (COGS)'],['opex','Operating expense'],['exclude','Not in P&L']]
      : [['income','Other income'],['exclude','Not income']]
    ).map(([v, l]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${l}</option>`).join('');
    const isBoss = (typeof appIsBoss !== 'undefined' && appIsBoss);
    const block = (kind, title) => `
      <div class="panel-title" style="margin:18px 0 8px;">${title}
        <button class="btn ghost btn-sm pnl-cat-merge" data-kind="${kind}" style="margin-left:12px;">Merge ticked…</button></div>
      <table class="cust-table"><tbody>${ordered.filter(c => c.kind === kind).map(c => `
        <tr><td>${(!c.locked && (!c.is_system || isBoss)) ? `<input type="checkbox" class="pnl-cat-pick" data-kind="${c.kind}" data-name="${escapeHtml(c.name)}" data-type="${c.pnl_type || ''}" style="margin-right:8px;">` : ''}${escapeHtml(c.name)}${c.locked ? ' <span class="cust-meta" title="Used by the app itself">🔒</span>' : ''}${c.needs_review ? ' <span style="color:var(--red); font-size:11px;">● needs review</span>' : ''}<br>${useText(c)}</td>
        <td class="cust-meta">${escapeHtml((c.group_name || '').replace(/^[0-9A-Z]\.\s*/, ''))}</td>
        <td><select class="field-select pnl-cat-type" data-id="${c.id}">${opts(kind, c.pnl_type)}</select></td>
 <td><button class="btn ghost btn-sm pnl-cat-view" data-name="${escapeHtml(c.name)}">View entries</button> ${c.needs_review ? `<button class="btn moss btn-sm pnl-cat-ok" data-id="${c.id}">Mark OK</button> ` : ''}${(c.locked || (c.is_system && !isBoss)) ? '' : `<button class="btn ghost btn-sm pnl-cat-rename" data-kind="${c.kind}" data-name="${escapeHtml(c.name)}">Rename</button>`}</td></tr>`).join('')}
      </tbody></table>`;
    box.innerHTML = `<div class="panel-title" style="margin-top:28px;">Category settings — how each category counts in Profit &amp; Loss</div>
      <p class="hint">New categories added by staff start as "Operating expense" / "Not income" and are marked for review. <b>Rename</b> changes the name on every linked entry. Tick two or more and press <b>Merge</b> to make them one category. 🔒 = used by the app itself, cannot be changed.</p>
      ${reviewCount ? `<p class="hint" style="color:var(--red); font-weight:600;">● ${reviewCount} categor${reviewCount === 1 ? 'y needs' : 'ies need'} review. They are at the top of each list below; use Rename to give a clear name.</p>` : ''}
      ${missing.length ? `<div class="panel-title" style="margin:18px 0 8px;">Used in entries but not in the list yet</div>
        <table class="cust-table"><tbody>${missing.map(m => `<tr><td>${escapeHtml(m.name)} <span class="cust-meta">(${m.kind === 'expense' ? 'expense' : 'amount-in'})</span></td>
          <td><button class="btn moss btn-sm pnl-cat-register" data-kind="${m.kind}" data-name="${escapeHtml(m.name)}">Add to list</button></td></tr>`).join('')}</tbody></table>` : ''}
      ${block('expense', 'Expense categories')}${block('amount_in', 'Amount-in categories')}`;
    // Merge: tick two or more categories, give ONE name (an existing one or a new one)
    box.querySelectorAll('.pnl-cat-merge').forEach(btn => {
      btn.addEventListener('click', async () => {
        const kind = btn.dataset.kind;
        const picked = [...box.querySelectorAll('.pnl-cat-pick')].filter(x => x.dataset.kind === kind && x.checked);
        if (picked.length < 2){ alert('Tick at least two categories to merge.'); return; }
        const names = picked.map(x => x.dataset.name);
        const types = [...new Set(picked.map(x => x.dataset.type))];
        const typed = prompt('Merge these into ONE category:\n• ' + names.join('\n• ') + '\n\nName of the merged category (one of these, or a new name):', names[0]);
        if (typed === null) return;
        const newName = typed.trim();
        if (!newName) return;
        let warn = '';
        if (types.length > 1) warn = '\n\n⚠ These have different P&L types. The merged category will count as "' + picked[0].dataset.type + '" (the first ticked), so profit can change.';
        if (!confirm('Merge ' + names.length + ' categories into "' + newName + '"?\nEvery entry using them will show the new name. Amounts do not change.' + warn)) return;
        btn.disabled = true;
        const { data, error: mgErr } = await sb.rpc('merge_categories', { p_kind: kind, p_olds: names, p_new: newName, p_pnl_type: picked[0].dataset.type || null, p_by: (acctActor().created_by_name || null) });
        if (mgErr){ btn.disabled = false; alert('Could not merge: ' + mgErr.message); return; }
        alert('Merged ' + data.merged + ' categories into "' + data.name + '". ' + data.entries + ' entries updated.');
        pnlLoad();
        if (typeof catReviewCheck === 'function') catReviewCheck();
      });
    });
    box.querySelectorAll('.pnl-cat-view').forEach(btn => btn.addEventListener('click', () => {
      if (typeof ledgerJumpTo === 'function') ledgerJumpTo({ category: btn.dataset.name });
    }));
    box.querySelectorAll('.pnl-cat-ok').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: okErr } = await sb.from('categories').update({ needs_review: false }).eq('id', btn.dataset.id);
        if (okErr){ btn.disabled = false; alert('Could not save: ' + okErr.message); return; }
        pnlLoad();
        if (typeof catReviewCheck === 'function') catReviewCheck();
      });
    });
    box.querySelectorAll('.pnl-cat-register').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const { error: regErr } = await sb.from('categories').insert({
          kind: btn.dataset.kind, name: btn.dataset.name, pnl_type: btn.dataset.kind === 'expense' ? 'opex' : 'exclude',
          group_name: 'New (needs review)', needs_review: true, ...acctActor()
        });
        if (regErr && regErr.code !== '23505'){ btn.disabled = false; alert('Could not add: ' + regErr.message); return; }
        pnlLoad();
      });
    });
    // Rename / merge: renames the category AND every entry using it in one safe step (database function)
    box.querySelectorAll('.pnl-cat-rename').forEach(btn => {
      btn.addEventListener('click', async () => {
        const oldName = btn.dataset.name, kind = btn.dataset.kind;
        const typed = prompt('Rename "' + oldName + '" to:\n(Type an existing category name to merge into it.)', oldName);
        if (typed === null) return;
        const newName = typed.trim();
        if (!newName || newName === oldName) return;
        if (!confirm('Change "' + oldName + '" to "' + newName + '"?\nEvery entry using it will show the new name. Amounts do not change.')) return;
        btn.disabled = true;
        const { data, error: rnErr } = await sb.rpc('rename_category', { p_kind: kind, p_old: oldName, p_new: newName, p_by: (acctActor().created_by_name || null) });
        if (rnErr){ btn.disabled = false; alert('Could not rename: ' + rnErr.message); return; }
        alert((data && data.merged ? 'Merged into "' + data.name + '". ' : 'Renamed to "' + data.name + '". ') + (data ? data.entries : 0) + ' entries updated.');
        pnlLoad();
        if (typeof catReviewCheck === 'function') catReviewCheck();
      });
    });
    box.querySelectorAll('.pnl-cat-type').forEach(sel => {
      sel.addEventListener('change', async () => {
        const { error: upErr } = await sb.from('categories').update({ pnl_type: sel.value, needs_review: false }).eq('id', sel.dataset.id);
        if (upErr){ alert('Could not save: ' + upErr.message); return; }
        pnlLoad();
        if (typeof catReviewCheck === 'function') catReviewCheck();
      });
    });
  }
