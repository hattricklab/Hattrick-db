// ---------- Deposit / Withdraw (Cash <-> Bank transfer) ----------
  let editingTransferId = null;

  async function openTransferEditModal(entry){
    const { data: t, error } = await sb.from('cash_transfers').select('*').eq('id', entry._transferId).single();
    if (error || !t){ alert('Could not open this entry: ' + (error ? error.message : 'not found')); return; }
    editingTransferId = t.id;
    document.getElementById('transferModalTitle').textContent = 'Edit Deposit / Withdraw';
    document.getElementById('transferValue').value = t.amount;
    document.getElementById('transferNote').value = t.note || '';
    document.getElementById('transferDate').value = t.date;
    ledgerSelectModePill('transferDirectionPills', t.direction);
    clearMsg(document.getElementById('transferMsg'));
    openModal('transferModal');
  }

  document.getElementById('ledgerTransferBtn').addEventListener('click', () => {
    editingTransferId = null;
    document.getElementById('transferModalTitle').textContent = 'Deposit / Withdraw';
    document.getElementById('transferValue').value = '';
    document.getElementById('transferNote').value = '';
    document.getElementById('transferDate').value = acctToday();
    clearMsg(document.getElementById('transferMsg'));
    openModal('transferModal');
  });
  document.getElementById('transferCancelBtn').addEventListener('click', () => closeModal('transferModal'));

  document.getElementById('transferSaveBtn').addEventListener('click', async () => {
    const msgEl = document.getElementById('transferMsg');
    const amount = parseFloat(document.getElementById('transferValue').value);
    const note = document.getElementById('transferNote').value.trim();
    const direction = getSelectedMode('transferDirectionPills');
    const dateVal = document.getElementById('transferDate').value || acctToday();

    if (isNaN(amount) || amount <= 0){
      showMsg(msgEl, 'Enter a valid amount.', 'err');
      return;
    }

    const { error } = editingTransferId
      ? await sb.from('cash_transfers').update({ date: dateVal, direction, amount, note: note || null }).eq('id', editingTransferId)
      : await sb.from('cash_transfers').insert({ date: dateVal, direction, amount, note: note || null, ...acctActor() });
    if (error){ showMsg(msgEl, 'Could not save: ' + error.message, 'err'); return; }

    editingTransferId = null;
    closeModal('transferModal');
    await acctLoadLedgerAll();
    await acctLoadBalances();
  });
