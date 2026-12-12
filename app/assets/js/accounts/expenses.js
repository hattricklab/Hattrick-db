// ---------- Expenses ----------
  async function expRefreshEmployeeCategoryOptions(){
    await catPopulateSelect(document.getElementById('expCategory'), 'expense', { withNew: true });
  }

  document.getElementById('expCategory').addEventListener('change', (e) => {
    document.getElementById('expNewCategoryWrap').style.display = e.target.value === '__new__' ? 'block' : 'none';
  });

  async function expLoad(){
    await expRefreshEmployeeCategoryOptions();
    let expQuery = sb.from('expenses').select('*');
    if (!currentAdmin) expQuery = expQuery.neq('added_by', 'admin');   // employees do not see admin-entered rows
    const { data, error } = await expQuery.order('date', { ascending: false }).limit(100);
    const body = document.getElementById('expTableBody');
    if (error || !data || data.length === 0){
      body.innerHTML = '<tr><td colspan="5" class="empty">No expenses recorded yet.</td></tr>';
      return;
    }
    body.innerHTML = data.map(e => `
      <tr>
        <td class="cust-meta">${escapeHtml(e.date)}</td>
        <td class="cust-meta">${escapeHtml(e.category)}</td>
        <td>${escapeHtml(e.description)}</td>
        <td style="color:var(--red); font-weight:600;">${acctFmt(e.amount)}</td>
        <td class="cust-meta">${escapeHtml(e.source || 'Cash')}</td>
        <td style="text-align:right;"><button class="emp-del exp-del" data-id="${e.id}">Remove</button></td>
      </tr>`).join('');

    body.querySelectorAll('.exp-del').forEach(btn => {
      btn.addEventListener('click', () => {
        showConfirm('Remove this expense?', async () => {
          await sb.from('expenses').delete().eq('id', btn.dataset.id);
          await expLoad();
          await acctLoadBalances();
        }, 'Remove');
      });
    });
  }

  document.getElementById('expAddBtn').addEventListener('click', async () => {
    const date = document.getElementById('expDate').value || acctToday();
    const categorySelect = document.getElementById('expCategory').value;
    let category = categorySelect === '__new__' ? document.getElementById('expNewCategory').value.trim() : categorySelect;
    const description = document.getElementById('expDescription').value.trim();
    const amount = parseFloat(document.getElementById('expAmount').value);
    const source = document.getElementById('expSource').value;

    if (isNaN(amount) || amount <= 0){
      showMsg(document.getElementById('expMsg'), 'Enter a valid amount.', 'err');
      return;
    }
    if (categorySelect === '__new__' && !category){
      showMsg(document.getElementById('expMsg'), 'Enter a name for the new category.', 'err');
      return;
    }
    if (category === 'Other' && !description){
      showMsg(document.getElementById('expMsg'), 'Description is required when category is "Other".', 'err');
      return;
    }

    if (categorySelect === '__new__'){
      const added = await catAdd('expense', category);
      if (added.error){ showMsg(document.getElementById('expMsg'), 'Could not save category: ' + added.error.message, 'err'); return; }
      category = added.name;
    }

    const { error } = await sb.from('expenses').insert({ date, category, description, amount, source, added_by: currentAdmin ? 'admin' : 'employee', ...acctActor() });
    if (error){
      showMsg(document.getElementById('expMsg'), error.message, 'err');
      return;
    }

    showMsg(document.getElementById('expMsg'), 'Expense added.', 'ok');
    document.getElementById('expDescription').value = '';
    document.getElementById('expAmount').value = '';
    document.getElementById('expNewCategory').value = '';
    document.getElementById('expNewCategoryWrap').style.display = 'none';
    await catPopulateSelect(document.getElementById('expCategory'), 'expense', { withNew: true, selected: category });
    await expLoad();
    await acctLoadBalances();
  });
