// ---------- Categories (shared by Expenses and Amount-In) ----------
  // Stored in the Supabase `categories` table (see sql/step2_categories.sql), never in localStorage.
  // kind = 'expense' | 'amount_in'. Defaults below are always offered; anything a user adds is saved
  // to the table, so every employee/admin on any device sees it.
  const CAT_DEFAULTS = {
    expense: ['Rent','Electricity (EB Bill)','Salary','Recharge','Water Can',
      'Interest on EMI','SRM Settlement','Home Collection Charge','Supplies','Maintenance','Misc','Other'],
    amount_in: ['Manual Cash Input','Owner Investment','Loan Received','Refund Received','Other']
  };

  async function catLoad(kind){
    const defaults = CAT_DEFAULTS[kind] || [];
    const lower = new Set(defaults.map(d => d.toLowerCase()));
    let names = [];
    const { data, error } = await sb.from('categories').select('name').eq('kind', kind).order('name').limit(1000);
    if (!error && data){
      names = data.map(r => (r.name || '').trim());
    } else if (kind === 'expense'){
      // categories table not created yet: fall back to categories already used in expenses
      const { data: used } = await sb.from('expenses').select('category').limit(5000);
      names = (used || []).map(r => (r.category || '').trim());
    }
    const custom = Array.from(new Set(names.filter(n => n && !lower.has(n.toLowerCase())))).sort();
    return [...defaults, ...custom];
  }

  async function catPopulateSelect(selectEl, kind, opts){
    const { withNew = true, selected } = opts || {};
    const names = await catLoad(kind);
    const prev = selected !== undefined ? selected : selectEl.value;
    selectEl.innerHTML = names.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')
      + (withNew ? '<option value="__new__">+ New category…</option>' : '');
    if (names.includes(prev) || (withNew && prev === '__new__')) selectEl.value = prev;
  }

  // Saves a new category (no-op if it already exists, ignoring upper/lower case).
  // Returns { name } on success or { error }.
  async function catAdd(kind, rawName){
    const name = (rawName || '').trim().replace(/\s+/g, ' ');
    if (!name) return { error: { message: 'Enter a category name.' } };
    const existing = (await catLoad(kind)).find(n => n.toLowerCase() === name.toLowerCase());
    if (existing) return { name: existing };
    const { error } = await sb.from('categories').insert({ kind, name, ...acctActor() });
    if (error && error.code !== '23505') return { error };
    return { name };
  }
