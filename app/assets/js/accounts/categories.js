// ---------- Categories (shared by Expenses and Amount-In) ----------
  // Stored in the Supabase `categories` table (see sql/step2_categories.sql), never in localStorage.
  // kind = 'expense' | 'amount_in'. Defaults below are always offered; anything a user adds is saved
  // to the table, so every employee/admin on any device sees it.
  const CAT_DEFAULTS = {
    expense: ['Rent','Electricity (EB Bill)','Salary','Recharge','Water Can',
      'Interest on EMI','SRM Settlement','Home Collection Charge','Supplies','Maintenance','Misc','Other'],
    amount_in: ['Manual Cash Input','Owner Investment','Loan Received','Refund Received','Other']
  };

  // "What goes in this category" help line, shown under the dropdown (filled by catLoadRows).
  const catHintMap = {};
  function catRefreshHint(selectEl){
    if (!selectEl) return;
    let el = selectEl._hintEl;
    if (!el){
      el = document.createElement('div');
      el.className = 'hint cat-hint';
      el.style.cssText = 'margin-top:6px; font-size:12px; line-height:1.4; max-width:340px;';
      selectEl.insertAdjacentElement('afterend', el);
      selectEl._hintEl = el;
    }
    el.textContent = selectEl.value === '__new__'
      ? 'Check the list first. Add a new category only if nothing fits, and give it a short, clear name.'
      : (catHintMap[(selectEl._catKind || 'expense') + '|' + String(selectEl.value).toLowerCase()] || '');
  }

  // Rows = [{name, group_name, hint}], standard + custom, in display order.
  async function catLoadRows(kind){
    const defaults = CAT_DEFAULTS[kind] || [];
    let res = await sb.from('categories').select('name, group_name, sort_order, hint').eq('kind', kind)
      .order('sort_order', { ascending: true }).order('name').limit(1000);
    if (res.error) res = await sb.from('categories').select('name, group_name, sort_order').eq('kind', kind)
      .order('sort_order', { ascending: true }).order('name').limit(1000);      // hint column not added yet
    if (res.error) res = await sb.from('categories').select('name').eq('kind', kind).order('name').limit(1000); // older table
    let rows = [];
    if (!res.error && res.data){
      rows = res.data.map(r => ({ name: (r.name || '').trim(), group_name: r.group_name || '', hint: r.hint || '' })).filter(r => r.name);
      rows.forEach(r => { catHintMap[kind + '|' + r.name.toLowerCase()] = r.hint; });
    } else if (kind === 'expense'){
      // categories table not created yet: fall back to categories already used in expenses
      const { data: used } = await sb.from('expenses').select('category').limit(5000);
      rows = Array.from(new Set((used || []).map(r => (r.category || '').trim()).filter(Boolean))).sort().map(n => ({ name: n, group_name: '' }));
    }
    const have = new Set(rows.map(r => r.name.toLowerCase()));
    // the table is the source of truth once it is filled; the built-in list is only a fallback
    if (rows.length < 5) defaults.forEach(d => { if (!have.has(d.toLowerCase())){ rows.push({ name: d, group_name: '' }); have.add(d.toLowerCase()); } });
    return rows;
  }

  async function catLoad(kind){ return (await catLoadRows(kind)).map(r => r.name); }

  async function catPopulateSelect(selectEl, kind, opts){
    const { withNew = true, selected } = opts || {};
    const rows = await catLoadRows(kind);
    const names = rows.map(r => r.name);
    const prev = selected !== undefined ? selected : selectEl.value;
    const groups = [];
    rows.forEach(r => {
      const g = r.group_name || 'Other / New';
      let grp = groups.find(x => x.g === g);
      if (!grp){ grp = { g, items: [] }; groups.push(grp); }
      grp.items.push(r.name);
    });
    const label = g => g.replace(/^[0-9A-Z]\.\s*/, ''); // "4. Premises" -> "Premises"
    selectEl.innerHTML = groups.map(grp =>
      `<optgroup label="${escapeHtml(label(grp.g))}">` +
      grp.items.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('') + '</optgroup>'
    ).join('') + (withNew ? '<option value="__new__">+ New category…</option>' : '');
    if (names.includes(prev) || (withNew && prev === '__new__')) selectEl.value = prev;
    selectEl._catKind = kind;
    if (!selectEl._hintWired){ selectEl.addEventListener('change', () => catRefreshHint(selectEl)); selectEl._hintWired = true; }
    catRefreshHint(selectEl);
  }

  // Saves a new category (no-op if it already exists, ignoring upper/lower case).
  // New custom categories start as "normal expense" / "not income" and are flagged for the admin
  // to review in P&L -> Category settings. Returns { name } on success or { error }.
  async function catAdd(kind, rawName){
    const name = (rawName || '').trim().replace(/\s+/g, ' ');
    if (!name) return { error: { message: 'Enter a category name.' } };
    const existing = (await catLoad(kind)).find(n => n.toLowerCase() === name.toLowerCase());
    if (existing) return { name: existing };
    const base = { kind, name, ...acctActor() };
    let { error } = await sb.from('categories').insert({
      ...base, pnl_type: kind === 'expense' ? 'opex' : 'exclude', group_name: 'New (needs review)', needs_review: true
    });
    if (error && error.code !== '23505') ({ error } = await sb.from('categories').insert(base)); // step3 columns not there yet
    if (error && error.code !== '23505') return { error };
    return { name };
  }
