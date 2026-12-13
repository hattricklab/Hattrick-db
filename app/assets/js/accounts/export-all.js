// ---------- Export COMPLETE accounts as one Excel workbook (many sheets) ----------
  // Summary, P&L by month, Ledger, Expenses, Expense by category, Pending invoices,
  // Payments collected, Cash transfers, Closing history, Categories.
  // (The old "Export CSV" button stays as it is: it is the backup file the importer reads.)

  async function xlFetchAll(table, orderCol){
    const out = [], size = 1000;                       // Supabase returns max 1000 rows per request, so page through
    for (let from = 0; ; from += size){
      const { data, error } = await sb.from(table).select('*').order(orderCol || 'id', { ascending: true }).range(from, from + size - 1);
      if (error) return { data: out, error };
      out.push(...(data || []));
      if (!data || data.length < size) break;
    }
    return { data: out };
  }

  function xlDate(s){
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : (s || '');
  }
  const xlN = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : +n.toFixed(2); };
  const xlTreatName = { cogs: 'Direct cost (COGS)', opex: 'Operating expense', exclude: 'Not in P&L', income: 'Other income' };

  function xlSheet(aoa, opts){
    const { dateCols = [], moneyCols = [], widths = [] } = opts || {};
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    for (let r = 1; r < aoa.length; r++){
      dateCols.forEach(c => { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === 'd') cell.z = 'dd/mm/yyyy'; });
      moneyCols.forEach(c => { const cell = ws[XLSX.utils.encode_cell({ r, c })]; if (cell && cell.t === 'n') cell.z = '#,##0.00'; });
    }
    ws['!cols'] = widths.map(w => ({ wch: w }));
    return ws;
  }

  function xlPnlAoa(){
    const d = pnlLastData;
    if (!d || !d.monthKeys.length) return [['No profit & loss data yet']];
    const mk = d.monthKeys, M = d.months;
    const tot = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const line = (label, fn) => { const v = mk.map(k => xlN(fn(M[k]))); return [label, ...v, xlN(v.reduce((a, b) => a + b, 0))]; };
    const blank = (label) => [label, ...mk.map(() => ''), ''];
    const rows = [['Line item', ...mk.map(pnlFormatMonth), 'Total']];
    rows.push(line('Sales (final invoice amount)', m => m.sales));
    rows.push(line('Cost of Goods Sold', m => tot(m.cogsByCategory)));
    d.cogsGroups.forEach(g => { rows.push(blank('   ' + g.group)); g.cats.forEach(c => rows.push(line('      ' + c, m => m.cogsByCategory[c] || 0))); });
    rows.push(line('GROSS PROFIT', m => m.sales - tot(m.cogsByCategory)));
    rows.push(blank('Operating Expenses'));
    d.expGroups.forEach(g => { rows.push(blank('   ' + g.group)); g.cats.forEach(c => rows.push(line('      ' + c, m => m.expByCategory[c] || 0))); });
    rows.push(line('Total Operating Expenses', m => tot(m.expByCategory)));
    if (d.incomeCats.length){
      rows.push(line('Other Income', m => tot(m.incomeByCategory)));
      d.incomeCats.forEach(c => rows.push(line('      ' + c, m => m.incomeByCategory[c] || 0)));
    }
    rows.push(line('NET PROFIT', m => m.sales - tot(m.cogsByCategory) - tot(m.expByCategory) + tot(m.incomeByCategory)));
    rows.push(line('Outstanding (unpaid balance of that month\'s invoices)', m => m.outstanding));
    if (d.exclExp.length || d.exclIn.length){
      rows.push(blank(''));
      rows.push(blank('NOT COUNTED IN PROFIT (money movements)'));
      d.exclExp.forEach(c => rows.push(line('      ' + c + ' (paid out)', m => m.excludedExp[c] || 0)));
      d.exclIn.forEach(c => rows.push(line('      ' + c + ' (received)', m => m.excludedIn[c] || 0)));
    }
    return rows;
  }

  document.getElementById('ledgerExportAllBtn').addEventListener('click', async () => {
    const btn = document.getElementById('ledgerExportAllBtn');
    const msgEl = document.getElementById('ledgerImportMsg');
    if (typeof XLSX === 'undefined'){ showMsg(msgEl, 'Excel library could not load. Check the internet connection and reload.', 'err'); return; }
    btn.disabled = true;
    showMsg(msgEl, 'Preparing full accounts export…', 'ok');
    try{
      await acctLoadLedgerAll();   // fresh ledger rows + clearances
      await acctLoadBalances();    // fresh cash / bank balances
      await pnlLoad();             // fresh P&L numbers + category rules

      const problems = [];
      const get = async (table, col) => { const r = await xlFetchAll(table, col); if (r.error) problems.push(table + ': ' + r.error.message); return r.data; };
      const [expenses, transfers, closures, categories] = await Promise.all([
        get('expenses', 'date'), get('cash_transfers', 'date'), get('account_closures', 'closureDate'), get('categories', 'name')
      ]);

      const rows = ledgerAllRows.slice();
      const withM = rows.map(r => ({ r, m: ledgerRowMetrics(r) }));
      const custByInvoice = {};
      rows.forEach(r => { if (r.type === 'INVOICE') custByInvoice[r.invoiceNumber] = r.customer; });
      const info = (kind, cat) => (pnlCatMap[kind + '|' + pnlNormalizeCat(cat)] || {});
      const stamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
      const who = (typeof acctActor === 'function' ? acctActor() : {});

      // ---- Summary ----
      const invRows = withM.filter(x => x.r.type === 'INVOICE');
      const sales = invRows.reduce((a, x) => a + xlN(x.r.total), 0);
      const atBilling = invRows.reduce((a, x) => a + xlN(x.r.paid), 0);
      const collectedLater = acctAllClearances.reduce((a, c) => a + xlN(c.amount), 0);
      const pendingTotal = invRows.reduce((a, x) => a + x.m.pending, 0);
      const amountIn = rows.filter(r => r.type === 'AMOUNT_IN').reduce((a, r) => a + xlN(r.paid), 0);
      const expTotal = expenses.reduce((a, e) => a + xlN(e.amount), 0);
      const expNotPnl = expenses.filter(e => pnlClassify('expense', e.category || 'Misc') === 'exclude').reduce((a, e) => a + xlN(e.amount), 0);
      const summary = [
        ['HATTRICK DIAGNOSTIC LAB — COMPLETE ACCOUNTS EXPORT', ''],
        ['Generated (IST)', stamp],
        ['Exported by', (who.created_by_name || '—') + (who.created_by_type ? ' (' + who.created_by_type + ')' : '')],
        ['', ''],
        ['BALANCES NOW', ''],
        ['Cash balance', xlN(acctCashBalanceVal)],
        ['Bank / UPI balance', xlN(acctDigitalBalanceVal)],
        ['Opening cash (set by admin)', xlN(ledgerOpeningCashVal)],
        ['Opening bank (set by admin)', xlN(ledgerOpeningBankVal)],
        ['', ''],
        ['ALL-TIME TOTALS', ''],
        ['Sales (final invoice amounts)', xlN(sales)],
        ['Collected at billing', xlN(atBilling)],
        ['Collected later (pending payments cleared)', xlN(collectedLater)],
        ['Still pending from customers', xlN(pendingTotal)],
        ['Manual amount-in entries', xlN(amountIn)],
        ['Expenses paid (all)', xlN(expTotal)],
        ['   of which NOT in P&L (advances, owner, capital...)', xlN(expNotPnl)],
        ['', ''],
        ['ROWS EXPORTED', ''],
        ['Ledger rows', rows.length], ['Expense rows', expenses.length], ['Payments collected', acctAllClearances.length],
        ['Cash transfers', transfers.length], ['Closing reports', closures.length],
        ['', ''],
        ['SHEETS', 'Summary · P&L by Month · Ledger · Expenses · Expense by Category · Pending Invoices · Payments Collected · Cash Transfers · Closing History · Categories'],
        ['Note', 'Sales = final amount after discount, including other charges. Money movements (advances, drawings, loan principal, capital purchases, refunds) are not profit or loss.']
      ];
      if (problems.length) summary.push(['Could not load', problems.join(' | ')]);

      // ---- Ledger ----
      const ledgerAoa = [['Date','Type','Invoice / Ref','Customer / Reason','Category','Patient ID','Mode','Final Total','Discount','Other Charges','Received','Pending','Expense','Credit','Debit','Holding','Created By','Role']];
      withM.forEach(({ r, m }) => ledgerAoa.push([
        xlDate(r.date), r.type, r.invoiceNumber, r.customer || '', r.category || '', r.patientId || '', r.mode || '',
        r.type === 'INVOICE' ? xlN(r.total) : '', r.type === 'INVOICE' ? xlN(r.discount) : '', r.type === 'INVOICE' ? xlN(r.otherCharges) : '',
        xlN(r.paid), m.pending ? xlN(m.pending) : 0, xlN(m.expenseAmt), xlN(m.credit), xlN(m.debit), xlN(m.holding), r.byName || '', r.byType || ''
      ]));

      // ---- Expenses + by category ----
      const expAoa = [['Date','Category','Group','Counts in P&L as','Description','Paid via','Amount','Added by','Role']];
      const byCat = {};
      expenses.forEach(e => {
        const cat = (e.category || 'Misc').trim() || 'Misc';
        const kindName = xlTreatName[pnlClassify('expense', cat)];
        const grp = (info('expense', cat).group_name || '').replace(/^[0-9A-Z]\.\s*/, '');
        expAoa.push([xlDate(e.date), cat, grp, kindName, e.description || '', e.source || 'Cash', xlN(e.amount), e.created_by_name || e.added_by || '', e.created_by_type || '']);
        const k = cat.toLowerCase();
        byCat[k] = byCat[k] || { cat, grp, kindName, total: 0, count: 0 };
        byCat[k].total += xlN(e.amount); byCat[k].count += 1;
      });
      const catAoa = [['Category','Group','Counts in P&L as','Entries','Total paid']];
      Object.values(byCat).sort((a, b) => b.total - a.total).forEach(c => catAoa.push([c.cat, c.grp, c.kindName, c.count, xlN(c.total)]));

      // ---- Pending invoices ----
      const today = acctToday();
      const pendAoa = [['Invoice date','Invoice','Customer','Final Total','Received at billing','Collected later','Pending','Days pending']];
      invRows.filter(x => x.m.pending > 0.009).sort((a, b) => String(a.r.date).localeCompare(String(b.r.date))).forEach(({ r, m }) => {
        const days = Math.round((Date.parse(today) - Date.parse(String(r.date).slice(0, 10))) / 86400000);
        pendAoa.push([xlDate(r.date), r.invoiceNumber, r.customer || '', xlN(r.total), xlN(r.paid), xlN(r.clearedAmt), xlN(m.pending), isNaN(days) ? '' : days]);
      });

      // ---- Payments collected ----
      const payAoa = [['Date','Invoice','Customer','Amount','Mode','Collected by']];
      acctAllClearances.slice().sort((a, b) => String(a.clearedDate).localeCompare(String(b.clearedDate))).forEach(c =>
        payAoa.push([xlDate(c.clearedDate), c.invoiceNumber, custByInvoice[c.invoiceNumber] || '', xlN(c.amount), c.paymentMode || '', c.created_by_name || '']));

      // ---- Transfers / closings / categories ----
      const trAoa = [['Date','Direction','Amount','Note','Entered by']];
      transfers.forEach(t => trAoa.push([xlDate(t.date), t.direction === 'deposit' ? 'Deposit (Cash → Bank)' : 'Withdraw (Bank → Cash)', xlN(t.amount), t.note || '', t.created_by_name || '']));
      const clAoa = [['Date','Employee','Calculated cash','Actual cash','Cash difference','Calculated UPI','Actual UPI','UPI difference']];
      closures.forEach(c => clAoa.push([xlDate(c.closureDate), c.employeeName || '', xlN(c.calculatedCash), xlN(c.actualCash), xlN(c.cashDifference), xlN(c.calculatedDigital), xlN(c.actualDigital), xlN(c.digitalDifference)]));
      const cgAoa = [['Type','Category','Group','Counts in P&L as','Needs review']];
      categories.slice().sort((a, b) => String(a.kind).localeCompare(String(b.kind)) || (a.sort_order ?? 999) - (b.sort_order ?? 999)).forEach(c =>
        cgAoa.push([c.kind === 'expense' ? 'Expense' : 'Amount-in', c.name, (c.group_name || '').replace(/^[0-9A-Z]\.\s*/, ''), xlTreatName[c.pnl_type] || '', c.needs_review ? 'Yes' : '']));

      // ---- Build workbook ----
      const pnlAoa = xlPnlAoa();
      const pnlMoney = Array.from({ length: pnlAoa[0].length - 1 }, (_, i) => i + 1);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, xlSheet(summary, { widths: [48, 60], moneyCols: [1] }), 'Summary');
      XLSX.utils.book_append_sheet(wb, xlSheet(pnlAoa, { widths: [52, ...pnlMoney.map(() => 14)], moneyCols: pnlMoney }), 'P&L by Month');
      XLSX.utils.book_append_sheet(wb, xlSheet(ledgerAoa, { dateCols: [0], moneyCols: [7,8,9,10,11,12,13,14,15], widths: [11,11,24,32,22,10,9,12,10,12,12,12,12,12,12,12,18,9] }), 'Ledger');
      XLSX.utils.book_append_sheet(wb, xlSheet(expAoa, { dateCols: [0], moneyCols: [6], widths: [11,24,26,18,40,10,12,18,9] }), 'Expenses');
      XLSX.utils.book_append_sheet(wb, xlSheet(catAoa, { moneyCols: [4], widths: [30,26,18,9,14] }), 'Expense by Category');
      XLSX.utils.book_append_sheet(wb, xlSheet(pendAoa, { dateCols: [0], moneyCols: [3,4,5,6], widths: [12,24,30,12,16,14,12,12] }), 'Pending Invoices');
      XLSX.utils.book_append_sheet(wb, xlSheet(payAoa, { dateCols: [0], moneyCols: [3], widths: [11,24,30,12,9,18] }), 'Payments Collected');
      XLSX.utils.book_append_sheet(wb, xlSheet(trAoa, { dateCols: [0], moneyCols: [2], widths: [11,24,12,40,18] }), 'Cash Transfers');
      XLSX.utils.book_append_sheet(wb, xlSheet(clAoa, { dateCols: [0], moneyCols: [2,3,4,5,6,7], widths: [11,20,15,13,15,14,12,14] }), 'Closing History');
      XLSX.utils.book_append_sheet(wb, xlSheet(cgAoa, { widths: [11,36,28,20,12] }), 'Categories');

      XLSX.writeFile(wb, `Hattrick_Accounts_${acctToday()}.xlsx`, { cellDates: true });
      showMsg(msgEl, `Exported ${rows.length} ledger rows, ${expenses.length} expenses and the P&L to Excel.` + (problems.length ? ' Some data could not load: ' + problems.join(' | ') : ''), problems.length ? 'err' : 'ok');
    } catch(e){
      showMsg(msgEl, 'Export failed: ' + e.message, 'err');
    }
    btn.disabled = false;
  });
