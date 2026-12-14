// ---------- Add Amount (manual cash-in) ----------
  document.getElementById('addAmountCategory').addEventListener('change', (e) => {
    document.getElementById('addAmountNewCategoryWrap').style.display = e.target.value === '__new__' ? 'block' : 'none';
  });

  let editingAmountInId = null;

  // Edit an existing Amount-In row from Admin > Ledger (category, details, amount, mode, date)
  async function openAmountInEditModal(entry){
    editingAmountInId = entry._ledgerId;
    document.getElementById('addAmountTitle').textContent = 'Edit Amount';
    document.getElementById('addAmountValue').value = entry.paid || 0;
    document.getElementById('addAmountNewCategory').value = '';
    document.getElementById('addAmountNewCategoryWrap').style.display = 'none';
    const sel = document.getElementById('addAmountCategory');
    await catPopulateSelect(sel, 'amount_in', { withNew: true, selected: entry.category || '' });
    if (!entry.category) sel.selectedIndex = 0;   // old entry without a category: pick one
    catRefreshHint(sel);
    document.getElementById('addAmountReason').value = (entry.customer && entry.customer !== entry.category) ? entry.customer : '';
    document.getElementById('addAmountDate').value = entry.date || acctToday();
    ledgerSelectModePill('addAmountModePills', entry.mode || 'Cash');
    clearMsg(document.getElementById('addAmountMsg'));
    openModal('addAmountModal');
  }

  document.getElementById('ledgerAddAmountBtn').addEventListener('click', async () => {
    editingAmountInId = null;
    document.getElementById('addAmountTitle').textContent = 'Add Amount';
    document.getElementById('addAmountValue').value = '';
    document.getElementById('addAmountReason').value = '';
    document.getElementById('addAmountNewCategory').value = '';
    document.getElementById('addAmountNewCategoryWrap').style.display = 'none';
    await catPopulateSelect(document.getElementById('addAmountCategory'), 'amount_in', { withNew: true, selected: 'Manual Cash Input' });
    document.getElementById('addAmountDate').value = acctToday();
    clearMsg(document.getElementById('addAmountMsg'));
    openModal('addAmountModal');
  });
  document.getElementById('addAmountCancelBtn').addEventListener('click', () => closeModal('addAmountModal'));

  document.getElementById('addAmountSaveBtn').addEventListener('click', async () => {
    const msgEl = document.getElementById('addAmountMsg');
    const amount = parseFloat(document.getElementById('addAmountValue').value);
    const categorySelect = document.getElementById('addAmountCategory').value;
    let category = categorySelect === '__new__' ? document.getElementById('addAmountNewCategory').value.trim() : categorySelect;
    const details = document.getElementById('addAmountReason').value.trim();
    const mode = getSelectedMode('addAmountModePills');
    const dateVal = document.getElementById('addAmountDate').value || acctToday();

    if (isNaN(amount) || amount <= 0){
      showMsg(msgEl, 'Enter a valid amount.', 'err');
      return;
    }

    if (categorySelect === '__new__' && !category){
      showMsg(msgEl, 'Enter a name for the new category.', 'err');
      return;
    }
    if (category === 'Other' && !details){
      showMsg(msgEl, 'Details are required when category is "Other".', 'err');
      return;
    }
    if (categorySelect === '__new__'){
      const added = await catAdd('amount_in', category);
      if (added.error){ showMsg(msgEl, 'Could not save category: ' + added.error.message, 'err'); return; }
      category = added.name;
    }
    const reason = details || category;

    const record = {
      category,
      invoiceNumber: `CASH-${Date.now()}`,
      invoiceDate: dateVal,
      customerId: null,
      customerName: reason,
      b2bName: '',
      customerPaymentMode: mode,
      paymentType: 'Full',
      invoiceTotal: 0,
      grandTotal: amount,
      customerPaidAmount: amount,
      balanceDue: 0,
      paidAmountToB2B: 0,
      discount: 0,
      otherCharges: 0,
      testsCount: 0,
      type: 'AMOUNT_IN'
    };
    let error;
    if (editingAmountInId){
      ({ error } = await sb.from('ledger').update({
        category, customerName: reason, customerPaymentMode: mode, invoiceDate: dateVal,
        customerPaidAmount: amount, grandTotal: amount
      }).eq('id', editingAmountInId));
    } else {
      ({ error } = await sb.from('ledger').insert({ ...record, ...acctActor() }));
    }
    if (error){ showMsg(msgEl, 'Could not save: ' + error.message, 'err'); return; }

    editingAmountInId = null;
    closeModal('addAmountModal');
    await acctLoadLedgerAll();
    await acctLoadBalances();
  });
