// ---------- Staff Advances (emergency fund) ----------
  // Money an admin/employee takes from the company and returns later. It is NOT a profit/loss item.
  //   Taken    = expenses with category "Staff Advance" / "EMERGENCY FUND"      (cash/UPI goes out)
  //   Returned = amount-in with category "Staff Advance Returned"               (cash/UPI comes back)
  //   Balance owed = Taken - Returned, per person.
  // Admin/boss take an advance directly. An employee sends a request, an admin approves it.
  // Needs sql/step4_staff_advances.sql.

  const ADV_OUT_CATS = ['Staff Advance', 'EMERGENCY FUND'];
  const ADV_IN_CAT = 'Staff Advance Returned';
  let advData = { out: [], inn: [], pending: [], employees: [] };

  async function advPage(build){
    const out = [], size = 1000;
    for (let from = 0; ; from += size){
      const { data, error } = await build().range(from, from + size - 1);
      if (error) return { data: out, error };
      out.push(...(data || []));
      if (!data || data.length < size) break;
    }
    return { data: out };
  }

  const advKey = (r) => (r.person_name || '').trim().toLowerCase();
  const advMoney = (n) => acctFmt(parseFloat(n) || 0);

  function advSummarize(outRows, inRows){
    const people = {};
    const touch = (r) => {
      const k = advKey(r) || '(no person)';
      return people[k] = people[k] || { name: (r.person_name || '(no person)').trim(), type: r.person_type || '', id: r.person_id || '', taken: 0, returned: 0, last: '' };
    };
    outRows.forEach(r => { const p = touch(r); p.taken += parseFloat(r.amount) || 0; if (r.date > p.last) p.last = r.date; });
    inRows.forEach(r => { const p = touch(r); p.returned += parseFloat(r.customerPaidAmount) || 0; if (r.invoiceDate > p.last) p.last = r.invoiceDate; });
    return Object.values(people).sort((a, b) => (b.taken - b.returned) - (a.taken - a.returned));
  }

  async function advLoadData(onlyPersonId){
    const msg = [];
    const outQ = () => { let q = sb.from('expenses').select('id,date,category,description,amount,source,person_type,person_id,person_name').in('category', ADV_OUT_CATS).order('date', { ascending: false }).order('id'); if (onlyPersonId) q = q.eq('person_id', onlyPersonId); return q; };
    const inQ = () => { let q = sb.from('ledger').select('id,invoiceDate,customerName,customerPaidAmount,customerPaymentMode,person_type,person_id,person_name').eq('type', 'AMOUNT_IN').eq('category', ADV_IN_CAT).order('invoiceDate', { ascending: false }).order('id'); if (onlyPersonId) q = q.eq('person_id', onlyPersonId); return q; };
    const reqQ = () => { let q = sb.from('advance_requests').select('*').order('created_at', { ascending: false }); if (onlyPersonId) q = q.eq('person_id', onlyPersonId); return q; };
    const [o, i, r] = await Promise.all([advPage(outQ), advPage(inQ), advPage(reqQ)]);
    [o, i, r].forEach(x => { if (x.error) msg.push(x.error.message); });
    advData.out = o.data; advData.inn = i.data; advData.requests = r.data;
    advData.pending = r.data.filter(x => x.status === 'pending');
    return msg;
  }

  // ---------- small modal builder (no extra HTML needed) ----------
  function advEnsureModal(id, title, bodyHtml){
    let el = document.getElementById(id);
    if (el) el.remove();
    el = document.createElement('div');
    el.className = 'modal-overlay'; el.id = id;
    el.innerHTML = `<div class="modal-card"><div class="modal-title">${title}</div><div class="msg" id="${id}Msg"></div>${bodyHtml}
      <div class="modal-actions"><button class="btn ghost" type="button" id="${id}Cancel">Cancel</button><button class="btn moss" type="button" id="${id}Save">Save</button></div></div>`;
    document.body.appendChild(el);
    document.getElementById(id + 'Cancel').addEventListener('click', () => closeModal(id));
    return el;
  }
  const advModePills = (id) => `<div class="mode-pills" id="${id}"><button type="button" class="mode-pill selected" data-mode="Cash">Cash</button><button type="button" class="mode-pill" data-mode="UPI">UPI</button><button type="button" class="mode-pill" data-mode="Bank">Bank</button></div>`;

  // =====================================================================
  //  ADMIN SCREEN
  // =====================================================================
  async function advAdminLoad(){
    const root = document.getElementById('advAdminRoot');
    if (!root) return;
    root.innerHTML = '<p class="hint">Loading…</p>';
    const problems = await advLoadData();
    const empRes = await sb.from('employees').select('id,name,username').limit(500);
    advData.employees = empRes.data || [];
    if (problems.length){
      root.innerHTML = `<div class="panel"><p class="hint" style="color:var(--red);">Could not load: ${escapeHtml(problems.join(' | '))}<br>Run <b>step4_staff_advances.sql</b> in Supabase first.</p></div>`;
      return;
    }
    const people = advSummarize(advData.out, advData.inn);
    const totalOwed = people.reduce((a, p) => a + (p.taken - p.returned), 0);

    const rows = people.map(p => {
      const bal = p.taken - p.returned;
      return `<tr><td>${escapeHtml(p.name)}${p.type ? ` <span class="cust-meta">(${escapeHtml(p.type)})</span>` : ''}</td>
        <td>${advMoney(p.taken)}</td><td>${advMoney(p.returned)}</td>
        <td style="font-weight:700; color:${bal > 0.009 ? 'var(--red)' : 'var(--moss)'};">${advMoney(bal)}</td>
        <td class="cust-meta">${escapeHtml(p.last || '—')}</td>
        <td>${bal > 0.009 ? `<button class="btn moss btn-sm adv-return-btn" data-name="${escapeHtml(p.name)}" data-bal="${bal.toFixed(2)}">Record return</button>` : ''}</td></tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">No advances recorded yet.</td></tr>';

    const pendingRows = advData.pending.map(r => `<tr data-req="${r.id}">
        <td class="cust-meta">${escapeHtml((r.created_at || '').slice(0, 10))}</td><td>${escapeHtml(r.person_name)}</td>
        <td>${advMoney(r.amount)}</td><td>${escapeHtml(r.reason || '')}</td>
        <td><select class="field-select adv-req-mode"><option>Cash</option><option>UPI</option><option>Bank</option></select></td>
        <td><button class="btn moss btn-sm adv-approve">Approve</button> <button class="btn ghost btn-sm adv-reject">Reject</button></td></tr>`).join('');

    root.innerHTML = `
      <div class="panel">
        <div class="panel-title">Staff advances (emergency fund)</div>
        <p class="hint">Money taken from the company and returned later. It is <b>not</b> an expense, so it never reduces profit. Admins record their own advance directly; employee requests wait here for approval.</p>
        <div class="msg" id="advMsg"></div>
        <button class="btn moss" id="advGiveBtn">+ Give / take advance</button>
        <div class="stat-row" style="margin:14px 0;"><div class="stat-card"><div class="stat-value">${advMoney(totalOwed)}</div><div class="stat-label">Total still owed to the company</div></div></div>
        <div class="table-wrap"><table class="cust-table"><thead><tr><th>Person</th><th>Taken</th><th>Returned</th><th>Balance owed</th><th>Last activity</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </div>
      ${advData.pending.length ? `<div class="panel"><div class="panel-title">Waiting for approval (${advData.pending.length})</div>
        <div class="table-wrap"><table class="cust-table"><thead><tr><th>Requested</th><th>Employee</th><th>Amount</th><th>Reason</th><th>Pay via</th><th></th></tr></thead><tbody>${pendingRows}</tbody></table></div></div>` : ''}
      <div class="panel">
        <div class="panel-title">History</div>
        <div class="field" style="max-width:260px;"><label>Person</label><select class="field-select" id="advHistFilter"><option value="">Everyone</option>${people.map(p => `<option>${escapeHtml(p.name)}</option>`).join('')}</select></div>
        <div class="table-wrap"><table class="cust-table"><thead><tr><th>Date</th><th>Person</th><th>What</th><th>Amount</th><th>Mode</th><th>Note</th></tr></thead><tbody id="advHistBody"></tbody></table></div>
      </div>`;

    const renderHist = () => {
      const f = document.getElementById('advHistFilter').value.toLowerCase();
      const items = [
        ...advData.out.map(r => ({ d: r.date, who: r.person_name || '(no person)', what: 'Taken', amt: r.amount, mode: r.source, note: r.description || '' })),
        ...advData.inn.map(r => ({ d: r.invoiceDate, who: r.person_name || '(no person)', what: 'Returned', amt: r.customerPaidAmount, mode: r.customerPaymentMode, note: r.customerName || '' }))
      ].filter(x => !f || x.who.toLowerCase() === f).sort((a, b) => String(b.d).localeCompare(String(a.d))).slice(0, 200);
      document.getElementById('advHistBody').innerHTML = items.map(x => `<tr><td class="cust-meta">${escapeHtml(x.d || '')}</td><td>${escapeHtml(x.who)}</td>
        <td style="color:${x.what === 'Taken' ? 'var(--red)' : 'var(--moss)'};">${x.what}</td><td>${advMoney(x.amt)}</td><td class="cust-meta">${escapeHtml(x.mode || '')}</td><td class="cust-meta">${escapeHtml(x.note)}</td></tr>`).join('')
        || '<tr><td colspan="6" class="empty">Nothing yet.</td></tr>';
    };
    renderHist();
    document.getElementById('advHistFilter').addEventListener('change', renderHist);
    document.getElementById('advGiveBtn').addEventListener('click', () => advOpenGiveModal(people));
    root.querySelectorAll('.adv-return-btn').forEach(b => b.addEventListener('click', () => advOpenReturnModal(people, b.dataset.name, b.dataset.bal)));
    root.querySelectorAll('.adv-approve').forEach(b => b.addEventListener('click', () => advDecide(b.closest('tr'), true, b)));
    root.querySelectorAll('.adv-reject').forEach(b => b.addEventListener('click', () => advDecide(b.closest('tr'), false, b)));
  }

  // who can an advance be recorded for?  -> [{name,type,id}]
  function advPersonChoices(people){
    const me = acctActor();
    const list = [];
    const seen = new Set();
    const add = (name, type, id) => { const k = (name || '').trim().toLowerCase(); if (!k || seen.has(k)) return; seen.add(k); list.push({ name: name.trim(), type, id: id ? String(id) : '' }); };
    if (me.created_by_name) add(me.created_by_name, me.created_by_type, me.created_by_id);
    people.forEach(p => add(p.name === '(no person)' ? '' : p.name, p.type || 'admin', p.id));
    advData.employees.forEach(e => add(e.name || e.username, 'employee', e.id));
    return list;
  }

  function advOpenGiveModal(people){
    const choices = advPersonChoices(people);
    advEnsureModal('advGiveModal', 'Give / take advance', `
      <div class="field"><label>Person</label><select class="field-select" id="advGivePerson">${choices.map((c, i) => `<option value="${i}">${escapeHtml(c.name)} (${escapeHtml(c.type)})</option>`).join('')}<option value="__new__">+ Someone else…</option></select></div>
      <div class="field" id="advGiveNewWrap" style="display:none;"><label>Name</label><input id="advGiveNew" type="text" /></div>
      <div class="field"><label>Date</label><input id="advGiveDate" type="date" /></div>
      <div class="field"><label>Amount (₹)</label><input id="advGiveAmount" type="number" /></div>
      <div class="field"><label>Reason / note</label><input id="advGiveReason" type="text" placeholder="e.g. emergency" /></div>
      <div class="field"><label>Paid via</label>${advModePills('advGiveMode')}</div>
      <p class="hint">Recorded straight away (no approval). The money leaves Cash/Bank now and shows as owed until it is returned.</p>`);
    document.getElementById('advGiveDate').value = acctToday();
    document.querySelectorAll('#advGiveMode .mode-pill').forEach(p => p.addEventListener('click', () => { document.querySelectorAll('#advGiveMode .mode-pill').forEach(x => x.classList.remove('selected')); p.classList.add('selected'); }));
    document.getElementById('advGivePerson').addEventListener('change', e => { document.getElementById('advGiveNewWrap').style.display = e.target.value === '__new__' ? 'block' : 'none'; });
    document.getElementById('advGiveModalSave').addEventListener('click', async () => {
      const msgEl = document.getElementById('advGiveModalMsg'), btn = document.getElementById('advGiveModalSave');
      const sel = document.getElementById('advGivePerson').value;
      const person = sel === '__new__' ? { name: document.getElementById('advGiveNew').value.trim(), type: 'admin', id: '' } : choices[parseInt(sel, 10)];
      const amount = parseFloat(document.getElementById('advGiveAmount').value);
      if (!person || !person.name){ showMsg(msgEl, 'Choose or type the person.', 'err'); return; }
      if (isNaN(amount) || amount <= 0){ showMsg(msgEl, 'Enter a valid amount.', 'err'); return; }
      btn.disabled = true;
      const reason = document.getElementById('advGiveReason').value.trim();
      const { error } = await sb.from('expenses').insert({
        date: document.getElementById('advGiveDate').value || acctToday(), category: 'Staff Advance',
        description: `Advance - ${person.name}${reason ? ' - ' + reason : ''}`, amount,
        source: getSelectedMode('advGiveMode') || 'Cash', added_by: 'admin',
        person_type: person.type, person_id: person.id || null, person_name: person.name, ...acctActor()
      });
      if (error){ btn.disabled = false; showMsg(msgEl, 'Could not save: ' + error.message, 'err'); return; }
      closeModal('advGiveModal');
      await advAdminLoad(); await acctLoadBalances();
    });
    openModal('advGiveModal');
  }

  function advOpenReturnModal(people, name, balance){
    const p = people.find(x => x.name === name) || { name, type: 'admin', id: '' };
    advEnsureModal('advReturnModal', 'Record return - ' + escapeHtml(name), `
      <div class="field"><label>Date</label><input id="advRetDate" type="date" /></div>
      <div class="field"><label>Amount returned (₹)</label><input id="advRetAmount" type="number" /></div>
      <div class="field"><label>Note (optional)</label><input id="advRetNote" type="text" /></div>
      <div class="field"><label>Received via</label>${advModePills('advRetMode')}</div>
      <p class="hint">Balance owed now: ${advMoney(balance)}. This is money coming back, not income, so profit is not affected.</p>`);
    document.getElementById('advRetDate').value = acctToday();
    document.getElementById('advRetAmount').value = balance;
    document.querySelectorAll('#advRetMode .mode-pill').forEach(x => x.addEventListener('click', () => { document.querySelectorAll('#advRetMode .mode-pill').forEach(y => y.classList.remove('selected')); x.classList.add('selected'); }));
    document.getElementById('advReturnModalSave').addEventListener('click', async () => {
      const msgEl = document.getElementById('advReturnModalMsg'), btn = document.getElementById('advReturnModalSave');
      const amount = parseFloat(document.getElementById('advRetAmount').value);
      if (isNaN(amount) || amount <= 0){ showMsg(msgEl, 'Enter a valid amount.', 'err'); return; }
      if (amount > parseFloat(balance) + 0.009){ showMsg(msgEl, `That is more than the balance owed (${advMoney(balance)}).`, 'err'); return; }
      btn.disabled = true;
      const note = document.getElementById('advRetNote').value.trim();
      const { error } = await sb.from('ledger').insert({
        category: ADV_IN_CAT, invoiceNumber: `CASH-${Date.now()}`, invoiceDate: document.getElementById('advRetDate').value || acctToday(),
        customerId: null, customerName: `Advance returned - ${name}${note ? ' - ' + note : ''}`, b2bName: '',
        customerPaymentMode: getSelectedMode('advRetMode') || 'Cash', paymentType: 'Full', invoiceTotal: 0, grandTotal: amount,
        customerPaidAmount: amount, balanceDue: 0, paidAmountToB2B: 0, discount: 0, otherCharges: 0, testsCount: 0, type: 'AMOUNT_IN',
        person_type: p.type || 'admin', person_id: p.id || null, person_name: name, ...acctActor()
      });
      if (error){ btn.disabled = false; showMsg(msgEl, 'Could not save: ' + error.message, 'err'); return; }
      closeModal('advReturnModal');
      await advAdminLoad(); await acctLoadBalances();
    });
    openModal('advReturnModal');
  }

  async function advDecide(tr, approve, btn){
    const id = tr.dataset.req;
    const req = advData.pending.find(r => r.id === id);
    if (!req) return;
    tr.querySelectorAll('button').forEach(b => b.disabled = true);
    const me = acctActor();
    const base = { status: approve ? 'approved' : 'rejected', decided_by_name: me.created_by_name || null, decided_at: new Date().toISOString() };
    // claim the request first: if someone else already decided it, nothing is updated and we stop
    const { data: claimed, error: cErr } = await sb.from('advance_requests').update(base).eq('id', id).eq('status', 'pending').select('id');
    if (cErr || !claimed || !claimed.length){ showMsg(document.getElementById('advMsg'), cErr ? cErr.message : 'This request was already decided.', 'err'); await advAdminLoad(); return; }
    if (approve){
      const mode = tr.querySelector('.adv-req-mode').value;
      const { data: exp, error: eErr } = await sb.from('expenses').insert({
        date: acctToday(), category: 'Staff Advance', description: `Advance - ${req.person_name}${req.reason ? ' - ' + req.reason : ''}`,
        amount: req.amount, source: mode, added_by: 'admin',
        person_type: req.person_type, person_id: req.person_id, person_name: req.person_name, ...me
      }).select('id').single();
      if (eErr){
        await sb.from('advance_requests').update({ status: 'pending', decided_by_name: null, decided_at: null }).eq('id', id); // undo
        showMsg(document.getElementById('advMsg'), 'Could not record the advance: ' + eErr.message, 'err'); await advAdminLoad(); return;
      }
      await sb.from('advance_requests').update({ expense_id: exp.id }).eq('id', id);
    }
    await advAdminLoad(); await acctLoadBalances();
  }

  // =====================================================================
  //  EMPLOYEE SCREEN  (own balance + request an advance)
  // =====================================================================
  async function advEmployeeLoad(){
    const root = document.getElementById('advEmpRoot');
    if (!root || !currentEmployee) return;
    root.innerHTML = '<p class="hint">Loading…</p>';
    const myId = String(currentEmployee.id);
    const problems = await advLoadData(myId);
    if (problems.length){ root.innerHTML = `<div class="panel"><p class="hint" style="color:var(--red);">Could not load: ${escapeHtml(problems.join(' | '))}</p></div>`; return; }
    const taken = advData.out.reduce((a, r) => a + (parseFloat(r.amount) || 0), 0);
    const returned = advData.inn.reduce((a, r) => a + (parseFloat(r.customerPaidAmount) || 0), 0);
    const reqRows = advData.requests.map(r => `<tr><td class="cust-meta">${escapeHtml((r.created_at || '').slice(0, 10))}</td><td>${advMoney(r.amount)}</td><td>${escapeHtml(r.reason || '')}</td>
      <td style="color:${r.status === 'approved' ? 'var(--moss)' : r.status === 'rejected' ? 'var(--red)' : 'var(--amber)'};">${r.status === 'pending' ? 'Waiting for approval' : r.status}</td></tr>`).join('')
      || '<tr><td colspan="4" class="empty">No requests yet.</td></tr>';
    root.innerHTML = `
      <div class="panel"><div class="panel-title">My advance</div>
        <div class="stat-row"><div class="stat-card"><div class="stat-value">${advMoney(taken)}</div><div class="stat-label">Taken</div></div>
          <div class="stat-card"><div class="stat-value">${advMoney(returned)}</div><div class="stat-label">Returned</div></div>
          <div class="stat-card"><div class="stat-value">${advMoney(taken - returned)}</div><div class="stat-label">Still to return</div></div></div></div>
      <div class="panel"><div class="panel-title">Request an advance</div>
        <div class="msg" id="advEmpMsg"></div>
        <div class="field" style="max-width:200px;"><label>Amount (₹)</label><input id="advEmpAmount" type="number" /></div>
        <div class="field"><label>Reason</label><input id="advEmpReason" type="text" placeholder="Why do you need it?" /></div>
        <button class="btn moss" id="advEmpSend">Send request</button>
        <p class="hint">An admin has to approve it. You will see the status below.</p></div>
      <div class="panel"><div class="panel-title">My requests</div>
        <div class="table-wrap"><table class="cust-table"><thead><tr><th>Date</th><th>Amount</th><th>Reason</th><th>Status</th></tr></thead><tbody>${reqRows}</tbody></table></div></div>`;
    document.getElementById('advEmpSend').addEventListener('click', async () => {
      const btn = document.getElementById('advEmpSend'), msgEl = document.getElementById('advEmpMsg');
      const amount = parseFloat(document.getElementById('advEmpAmount').value);
      if (isNaN(amount) || amount <= 0){ showMsg(msgEl, 'Enter a valid amount.', 'err'); return; }
      btn.disabled = true; // no double sending
      const { error } = await sb.from('advance_requests').insert({
        person_type: 'employee', person_id: myId, person_name: currentEmployee.name || currentEmployee.username,
        amount, reason: document.getElementById('advEmpReason').value.trim() || null, status: 'pending'
      });
      if (error){ btn.disabled = false; showMsg(msgEl, 'Could not send: ' + error.message, 'err'); return; }
      await advEmployeeLoad();
    });
  }
