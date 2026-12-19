// ---------- Lab Town: each person's own achievements (admin, employee) ----------
  // Shows ONLY what the logged-in person did yesterday. A card with nothing to show is not drawn.
  // No targets, no "remaining", no comparison with others: the goal is a daily moment of pride.
  //   New patients   = customers this person registered
  //   Daily tally    = Daily Closing entered by this person
  //   Returning      = a patient this person billed last time came back (credit goes to the earlier biller)
  //   Packages       = packages sold on invoices this person saved
  //   Camps          = health camps this person was on (or entered)
  //   Inventory      = stock items this person updated
  // Revenue (final totals of invoices this person billed) is shown as a pop-up that settles into the top bar.
  // Sunday is a leave day: "yesterday" means the previous working day (Monday shows Saturday's work).
  // On Saturday the daily pop-up is replaced by ONE weekly report pop-up (Monday to Friday).
  // Needs sql/step10_lab_town.sql.

  // ---------- sound (loaded when the page opens, i.e. BEFORE login, so it is ready on time) ----------
  // The two small mp3 files are fetched and decoded as soon as this script loads. The login click unlocks audio
  // (browsers only allow sound after a tap), so the pop-up sound can start exactly with the pop-up.
  const LT_SOUND_FILES = { celebrate: 'assets/audio/lt-celebrate.mp3', card: 'assets/audio/lt-card.mp3', medal: 'assets/audio/lt-medal.mp3' };
  let ltCtx = null, ltBufs = {}, ltCur = null;
  const ltMuted = () => { try { return localStorage.getItem('labtown_sound') === 'off'; } catch (e) { return false; } };
  function ltSoundInit(){
    try{
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ltCtx = new AC();
      Object.keys(LT_SOUND_FILES).forEach(k => {
        fetch(LT_SOUND_FILES[k]).then(r => r.arrayBuffer())
          .then(b => new Promise((ok, no) => { const p = ltCtx.decodeAudioData(b, ok, no); if (p && p.catch) p.catch(no); }))
          .then(buf => { ltBufs[k] = buf; })
          .catch(() => { /* sound is a bonus: the page works without it */ });
      });
      const unlock = () => {
        if (!ltCtx) return;
        if (ltCtx.state === 'running'){ ['pointerdown', 'keydown', 'touchend', 'click'].forEach(ev => document.removeEventListener(ev, unlock, true)); return; }
        ltCtx.resume().catch(() => {});
      };
      ['pointerdown', 'keydown', 'touchend', 'click'].forEach(ev => document.addEventListener(ev, unlock, true));
    } catch (e) { ltCtx = null; }
  }
  function ltStopSound(){ try { if (ltCur) ltCur.stop(); } catch (e) { /* already ended */ } ltCur = null; }
  function ltPlay(name, vol){
    if (!ltCtx || !ltBufs[name] || ltMuted()) return;
    const asked = Date.now();
    const go = () => {
      if (ltCtx.state !== 'running' || Date.now() - asked > 600) return;   // never play late, out of sync
      const src = ltCtx.createBufferSource(), g = ltCtx.createGain();
      src.buffer = ltBufs[name]; g.gain.value = vol || 1; src.connect(g); g.connect(ltCtx.destination);
      if (name === 'celebrate'){ ltStopSound(); ltCur = src; }
      src.start(0);
    };
    if (ltCtx.state === 'running') go(); else ltCtx.resume().then(go).catch(() => {});
  }
  ltSoundInit();

  // ---------- icons (one consistent line-icon set) ----------
  const LT_ICON = {
    newPatients: '<circle cx="9" cy="8" r="3.6"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M18 7.5v6M15 10.5h6"/>',
    tally: '<rect x="4.5" y="4" width="15" height="17" rx="2.6"/><path d="M9 3.2h6v3.4H9z"/><path d="M8.6 13.6l2.5 2.5 4.4-5"/>',
    returning: '<path d="M20 12a8 8 0 1 1-2.4-5.7"/><path d="M20 3.8v4.6h-4.6"/><path d="M12 15.6s-3.2-2-3.2-4.2a1.8 1.8 0 0 1 3.2-1.1 1.8 1.8 0 0 1 3.2 1.1c0 2.2-3.2 4.2-3.2 4.2z"/>',
    packages: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5"/><path d="M12 12v9"/>',
    camps: '<path d="M2.5 20.5L12 4l9.5 16.5z"/><path d="M9.6 20.5L12 15.2l2.4 5.3"/>',
    inventory: '<path d="M12 3l9 4.5-9 4.5-9-4.5z"/><path d="M3 12l9 4.5 9-4.5"/><path d="M3 16.5L12 21l9-4.5"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 4v4.8h4.8"/>',
    soundOn: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/>',
    soundOff: '<path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11"/><path d="M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11"/><path d="M12 14v4M8.5 20.5h7"/>',
    flask: '<path d="M9 3h6M10 3v6L4.6 18.8a1.6 1.6 0 0 0 1.4 2.4h12a1.6 1.6 0 0 0 1.4-2.4L14 9V3"/><path d="M7.4 15h9.2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    sun: '<circle cx="12" cy="12" r="4.2"/><g class="lt-sun-rays"><path d="M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></g>',
    moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/><path class="lt-tw t1" d="M17 3.5v3M15.5 5h3"/><path class="lt-tw t2" d="M21 8.5v2M20 9.5h2"/>',
    levelUp: '<path d="M6 11l6-6 6 6"/><path d="M6 18l6-6 6 6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    heart: '<path d="M12 20.5s-8-4.8-8-10.4A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 8 2.5c0 5.6-8 10.4-8 10.4z"/>'
  };
  const ltIcon = (name, cls) => '<svg class="lt-svg' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' +
    (LT_ICON[name] || '').replace(/<(path|circle|rect)\b/g, '<$1 pathLength="1"') + '</svg>';
  const ltMedal = () => '<svg class="lt-medal-svg" viewBox="0 0 40 48" aria-hidden="true" focusable="false"><path class="rib a" d="M10 1h9l6 18h-9z"/><path class="rib b" d="M30 1h-9l-6 18h9z"/><circle class="disc" cx="20" cy="31" r="14"/><circle class="disc-in" cx="20" cy="31" r="10"/><path class="star" d="M20 24.5l1.9 4.3 4.6.4-3.5 3 1.1 4.5-4.1-2.4-4.1 2.4 1.1-4.5-3.5-3 4.6-.4z"/></svg>';
  const ltSparkle = (cls) => '<svg class="lt-spark ' + cls + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"/></svg>';

  // ---------- words ----------
  const LT_FOOTER = [
    ['Thank you, {n}!', 'Every patient you care for builds trust.'],
    ['Well done, {n}.', 'Small acts of care add up to big trust.'],
    ['{n}, your care', 'makes this lab feel like a family.'],
    ['Thank you', 'for showing up for our patients today.'],
    ['Quiet, careful work like yours', 'keeps people healthy.'],
    ['{n}, a patient felt calmer', 'because of you.'],
    ['Thank you for your patience', 'with every patient, {n}.'],
    ['Accuracy and kindness together:', 'that is what you bring.'],
    ['Every sample, every bill, every smile matters.', 'Thank you, {n}.'],
    ['Proud to have you on the team,', '{n}.'],
    ['Your steady work', 'is the heartbeat of this lab.'],
    ['Thank you, {n}.', "Someone's good news starts with your work."]
  ];
  const LT_FOOTER_SAT = [
    ['What a week, {n}!', 'Thank you for every patient you cared for.'],
    ['Week complete.', 'Rest well, {n}, you have earned it.'],
    ['Thank you for the whole week, {n}.', 'The lab is stronger because of you.'],
    ['Five days of care, one proud team.', 'Thank you, {n}.'],
    ['{n}, enjoy your rest.', 'We will build another good week together.'],
    ['A week of good work, done.', 'Thank you, {n}.']
  ];
  const LT_DAY_LINE = {
    0: "It's Sunday, a day to rest and recharge.",
    1: "It's Monday, a fresh start for the week.",
    2: "It's Tuesday, the week is finding its rhythm.",
    3: "It's Wednesday, halfway there and going strong.",
    4: "It's Thursday, the finish line is in sight.",
    5: "It's Friday. Last push of the week.",
    6: "It's Saturday. The week is wrapped, so rest well and come back fresh."
  };
  // same person + same day = same line (so returning to the tab never changes it), a new day brings a new line
  function ltPick(list, seed){ let h = 5381; for (let i = 0; i < seed.length; i++) h = ((h << 5) + h + seed.charCodeAt(i)) >>> 0; return list[h % list.length]; }
  function ltGreeting(first, T){
    const dow = ltDow(T);
    let hr = 12; try { hr = parseInt(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }), 10) % 24; } catch (e) { hr = new Date().getHours(); }
    const sal = hr >= 5 && hr < 12 ? 'Good morning' : hr < 17 && hr >= 12 ? 'Good afternoon' : hr >= 17 && hr < 21 ? 'Good evening' : 'Hello';
    const night = hr >= 17 || hr < 5;
    if (dow === 6) return { title: 'Thank you for the week, ' + first + '.', sub: LT_DAY_LINE[6], icon: 'heart' };
    return { title: sal + ', ' + first + '.', sub: LT_DAY_LINE[dow], icon: night ? 'moon' : 'sun' };
  }

  const LT_TARGETS = { newPatients: 6, tally: 6, returning: 3, packages: 3, camps: 2, inventoryDays: 6 };
  let ltTimers = [], ltBalloons = [], ltPapers = [], ltRaf = null, ltLoadedFor = '', ltBusy = false;

  // ---------- dates (India time) ----------
  const ltAddDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ltIstIso = (s) => new Date(s + 'T00:00:00+05:30').toISOString();
  const ltIstDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const ltDow = (s) => new Date(s + 'T00:00:00Z').getUTCDay();          // 0 = Sunday ... 6 = Saturday
  const ltDayName = (s) => new Date(s + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
  const ltNum = (v) => parseFloat(v) || 0;
  const ltMoney = (n) => '₹' + Math.round(n).toLocaleString('en-IN');
  const ltSide = (t) => (t === 'employee' ? 'employee' : 'admin');   // admin and boss ids live in the same table

  function ltMe(){
    const a = acctActor();
    return a && a.created_by_id ? { type: ltSide(a.created_by_type), id: String(a.created_by_id), name: a.created_by_name || '' } : null;
  }
  const ltIsMe = (me, type, id, name) => {
    if (id !== null && id !== undefined && String(id) !== '') return String(id) === me.id && (!type || ltSide(type) === me.type);
    // some older rows saved only the person's name
    return !!(name && me.name && String(name).trim().toLowerCase() === me.name.trim().toLowerCase());
  };

  async function ltPage(build){
    const out = [], size = 1000;
    for (let from = 0; ; from += size){
      const { data, error } = await build().range(from, from + size - 1);
      if (error) return { data: out, error };
      out.push(...(data || []));
      if (!data || data.length < size) break;
    }
    return { data: out };
  }

  // ---------- data ----------
  async function ltFetch(me){
    // Testing helper: in the browser console run  localStorage.setItem('labtown_test_today','1')  and reload,
    // then the dashboard shows TODAY's work instead of yesterday's. Remove it with localStorage.removeItem('labtown_test_today').
    let testToday = false;
    try { testToday = localStorage.getItem('labtown_test_today') === '1'; } catch (e) { testToday = false; }
    const T = testToday ? ltAddDays(acctToday(), 1) : acctToday();
    let Y = ltAddDays(T, -1);
    if (ltDow(Y) === 0) Y = ltAddDays(Y, -1);                  // Sunday is leave: look at Saturday instead
    const W0 = ltAddDays(Y, -6), M0 = ltAddDays(Y, -29);
    const weekly = ltDow(T) === 6;                             // Saturday: the weekly report day
    const monday = ltAddDays(Y, -((ltDow(Y) + 6) % 7));        // Monday of the week that Y belongs to
    const winStart = ltIstIso(W0), winEnd = ltIstIso(ltAddDays(T, 1));
    const days = {};
    for (let d = W0; d <= T; d = ltAddDays(d, 1)) days[d] = { revenue: 0, served: 0, newPatients: 0, returning: 0, packages: [], tally: 0, tallyOk: true, invItems: new Set() };
    const problems = [];
    const take = (res, label) => { if (res.error){ problems.push(label + ': ' + res.error.message); console.warn('Lab Town', label, res.error.message); } return res.data || []; };

    const [invRes, custRes, pkgRes, closeRes, invUpdRes, invSnapRes, campRes] = await Promise.all([
      ltPage(() => sb.from('ledger').select('customerId, invoiceNumber, invoiceDate, invoiceTotal, type, timestamp, created_by_type, created_by_id, created_by_name').gte('invoiceDate', W0).lte('invoiceDate', T).order('invoiceDate')),
      ltPage(() => sb.from('customers').select('id, dateAdded, created_by_type, created_by_id').eq('created_by_id', me.id).gte('dateAdded', winStart).lt('dateAdded', winEnd).order('dateAdded')),
      ltPage(() => sb.from('package_sales').select('package_name, sale_date, sold_by_type, sold_by_id').eq('sold_by_id', me.id).gte('sale_date', W0).lte('sale_date', T).order('sale_date')),
      ltPage(() => sb.from('account_closures').select('closureDate, employeeName, created_by_type, created_by_id, cashDifference, digitalDifference').gte('closureDate', W0).lte('closureDate', T).order('closureDate')),
      ltPage(() => sb.from('inventory_updates').select('item_name, updated_at').eq('updated_by_id', me.id).gte('updated_at', winStart).lt('updated_at', winEnd).order('updated_at')),
      ltPage(() => sb.from('inventory').select('id, item_name, updated_at, updated_by_type, updated_by_id').order('id')),
      ltPage(() => sb.from('health_camps').select('id, camp_date, location, reports_sent, staff, created_by_type, created_by_id').gte('camp_date', M0).lte('camp_date', T).order('camp_date'))
    ]);
    const invoices = take(invRes, 'invoices').filter(r => r.type !== 'AMOUNT_IN' && !String(r.invoiceNumber || '').startsWith('CASH-'));

    // revenue + patients served (invoices this person billed)
    invoices.forEach(r => {
      const d = days[String(r.invoiceDate).slice(0, 10)];
      if (d && ltIsMe(me, r.created_by_type, r.created_by_id, r.created_by_name)){ d.revenue += ltNum(r.invoiceTotal); d.served += 1; }
    });

    // returning patients: when a patient comes back, the person who billed the PREVIOUS visit gets the credit
    const validId = (c) => c && !['WALKIN', 'null', 'undefined', 'None'].includes(String(c));
    const patientIds = [...new Set(invoices.map(r => r.customerId).filter(validId))];
    let prior = [];
    for (let i = 0; i < patientIds.length; i += 60){
      const chunk = patientIds.slice(i, i + 60);
      const pr = await ltPage(() => sb.from('ledger').select('customerId, invoiceNumber, invoiceDate, type, timestamp, created_by_type, created_by_id, created_by_name').in('customerId', chunk).lt('invoiceDate', W0).order('invoiceDate'));
      prior = prior.concat(take(pr, 'earlier visits').filter(r => r.type !== 'AMOUNT_IN' && !String(r.invoiceNumber || '').startsWith('CASH-')));
    }
    const visits = {};   // patient -> { date: creator of that day's first invoice }
    invoices.concat(prior).forEach(r => {
      if (!validId(r.customerId)) return;
      const day = String(r.invoiceDate).slice(0, 10);
      const v = (visits[r.customerId] = visits[r.customerId] || {});
      const stamp = r.timestamp || '';
      if (!v[day] || stamp < v[day].stamp) v[day] = { stamp, type: r.created_by_type, id: r.created_by_id, name: r.created_by_name };
    });
    Object.values(visits).forEach(v => {
      const dates = Object.keys(v).sort();
      for (let i = 1; i < dates.length; i++){
        const prev = v[dates[i - 1]];
        if (days[dates[i]] && ltIsMe(me, prev.type, prev.id, prev.name)) days[dates[i]].returning += 1;
      }
    });

    take(custRes, 'new patients').forEach(r => { const d = days[ltIstDay(r.dateAdded)]; if (d) d.newPatients += 1; });
    take(pkgRes, 'packages').forEach(r => { const d = days[String(r.sale_date).slice(0, 10)]; if (d) d.packages.push(r.package_name || 'Package'); });
    take(closeRes, 'daily tally').forEach(r => {
      const mine = ltIsMe(me, r.created_by_type, r.created_by_id) || (r.employeeName && me.name && String(r.employeeName).trim().toLowerCase() === me.name.trim().toLowerCase());
      const d = days[String(r.closureDate).slice(0, 10)]; if (d && mine){ d.tally = 1; if (Math.abs(ltNum(r.cashDifference)) >= 0.01 || Math.abs(ltNum(r.digitalDifference)) >= 0.01) d.tallyOk = false; }
    });
    take(invUpdRes, 'inventory').forEach(r => { const d = days[ltIstDay(r.updated_at)]; if (d) d.invItems.add(r.item_name); });

    // my share of the company stock report: items I updated in the last 7 days / all items
    const snap = take(invSnapRes, 'stock list');
    const weekAgo = Date.now() - 7 * 86400000;
    const mineItems = snap.filter(r => ltIsMe(me, r.updated_by_type, r.updated_by_id) && r.updated_at && new Date(r.updated_at).getTime() >= weekAgo).length;
    const stock = { mine: mineItems, total: snap.length };

    // camps (last 30 days): credit for the people on the camp and for whoever entered it
    const camps = take(campRes, 'camps').filter(c =>
      ltIsMe(me, c.created_by_type, c.created_by_id) || (Array.isArray(c.staff) && c.staff.some(s => ltIsMe(me, s.type, s.id))));

    return { T, Y, W0, days, camps, stock, problems, weekly, monday, test: testToday };
  }

  function ltBuildModel(me, raw){
    const y = raw.days[raw.Y];
    const campsY = raw.camps.filter(c => String(c.camp_date).slice(0, 10) === raw.Y);
    // one builder for both views: yesterday's cards and the Saturday Monday-Friday cards
    const makeCards = (d, campsList, weekMode) => {
      const cards = [];
      if (d.newPatients) cards.push({ icon: 'newPatients', label: 'New patients', n: d.newPatients, text: 'welcomed into our lab family' });
      if (d.tally){
        if (weekMode) cards.push({ icon: 'tally', label: 'Daily tally', n: d.tally, suffix: d.tally === 1 ? ' day' : ' days', text: 'daily closings completed' });
        else cards.push({ icon: 'tally', label: 'Daily tally', word: d.tallyOk ? 'Matched' : 'Closed', text: d.tallyOk ? 'Cash and UPI matched, beautifully done' : 'Your day was closed and recorded with care' });
      }
      if (d.returning) cards.push({ icon: 'returning', label: 'Returning patients', n: d.returning, text: 'Patients you served before came back.', golden: true });
      if (d.packages.length){
        const names = [...new Set(d.packages)];
        cards.push({ icon: 'packages', label: 'Packages sold', n: d.packages.length, text: names.slice(0, 2).join(', ') + (names.length > 2 ? ' and more' : '') });
      }
      if (campsList.length){
        const c = campsList[0];
        cards.push({ icon: 'camps', label: 'Health camps', n: campsList.length, text: 'Camp at ' + c.location, extra: c.reports_sent ? c.reports_sent + ' reports sent to people' : '' });
      }
      if (d.inv){
        const share = raw.stock.total ? Math.round(raw.stock.mine / raw.stock.total * 100) : 0;
        cards.push({ icon: 'inventory', label: 'Inventory', n: d.inv, text: 'stock items updated',
          extra: raw.stock.mine ? 'You keep ' + share + '% of the company stock report up to date' : '' });
      }
      return cards;
    };
    const cards = makeCards({ newPatients: y.newPatients, tally: y.tally, tallyOk: y.tallyOk, returning: y.returning, packages: y.packages, inv: y.invItems.size }, campsY, false);

    // progress: the last 7 days towards Level 1 (a gentle bar, nothing shown about what is left)
    const week = { newPatients: 0, tally: 0, returning: 0, packages: 0, invDays: 0 };
    Object.keys(raw.days).filter(k => k <= raw.Y).forEach(k => {
      const d = raw.days[k];
      week.newPatients += d.newPatients; week.tally += d.tally; week.returning += d.returning; week.packages += d.packages.length;
      if (d.invItems.size) week.invDays += 1;
    });
    const parts = [
      Math.min(1, week.newPatients / LT_TARGETS.newPatients), Math.min(1, week.tally / LT_TARGETS.tally),
      Math.min(1, week.returning / LT_TARGETS.returning), Math.min(1, week.packages / LT_TARGETS.packages),
      Math.min(1, week.invDays / LT_TARGETS.inventoryDays)
    ];
    if (raw.camps.length) parts.push(Math.min(1, raw.camps.length / LT_TARGETS.camps));   // only for people who were on camps
    const progress = Math.round(parts.reduce((a, b) => a + b, 0) / parts.length * 100);
    // Monday to Friday summary for the Saturday report (only things that actually happened)
    const wk = { revenue: 0, bills: 0, newPatients: 0, returning: 0, packages: 0, tally: 0, stockItems: 0, camps: 0, best: null };
    let bestScore = 0;
    const wkPkgNames = [];
    for (let i = 0; i < 5; i++){
      const date = ltAddDays(raw.monday, i), d = raw.days[date];
      if (!d) continue;
      wk.revenue += d.revenue; wk.bills += d.served; wk.newPatients += d.newPatients; wk.returning += d.returning;
      wk.packages += d.packages.length; wkPkgNames.push(...d.packages); wk.tally += d.tally; wk.stockItems += d.invItems.size;
      const score = d.revenue || (d.newPatients + d.returning + d.packages.length + d.tally + d.invItems.size);
      if (score > bestScore){ bestScore = score; wk.best = { date, revenue: d.revenue }; }
    }
    const wkCamps = raw.camps.filter(c => { const cd = String(c.camp_date).slice(0, 10); return cd >= raw.monday && cd <= ltAddDays(raw.monday, 4); });
    wk.camps = wkCamps.length;
    wk.has = wk.revenue > 0 || wk.bills || wk.newPatients || wk.returning || wk.packages || wk.tally || wk.stockItems || wk.camps;
    const weekView = { revenue: wk.revenue, served: wk.bills, chipLabel: 'THIS WEEK YOU BROUGHT IN', popLine: 'This week, Monday to Friday, you brought in',
      cards: makeCards({ newPatients: wk.newPatients, tally: wk.tally, returning: wk.returning, packages: wkPkgNames, inv: wk.stockItems }, wkCamps, true) };
    // Sunday is leave, so on Monday "yesterday's" work is really Saturday's: say so
    const sat = ltDow(raw.T) === 1;
    const medals = ltBuildMedals(raw);
    return { cards, medals, revenue: y.revenue, served: y.served, weekView, progress, level1: parts.every(p => p >= 1), weekly: wk, test: !!raw.test, T: raw.T,
      lead: sat ? 'On Saturday' : 'Yesterday', chip: sat ? "SATURDAY'S ACHIEVEMENTS" : "YESTERDAY'S ACHIEVEMENTS",
      chipLabel: sat ? 'ON SATURDAY YOU BROUGHT IN' : 'YESTERDAY YOU BROUGHT IN', popLine: sat ? 'On Saturday you brought in' : 'Yesterday you brought in' };
  }

  // ---------- weekly medals (Monday to Saturday, today included) ----------
  const LT_MEDALS = [
    { id: 'newPatients', title: 'New patients', medal: 'Welcome Star', goal: 6, icon: 'newPatients', unit: 'patient' },
    { id: 'tally', title: 'Daily tally', medal: 'Perfect Closer', goal: 6, icon: 'tally', unit: 'day' },
    { id: 'returning', title: 'Returning patients', medal: 'Trusted Face', goal: 3, icon: 'returning', unit: 'patient' },
    { id: 'packages', title: 'Packages', medal: 'Health Guide', goal: 3, icon: 'packages', unit: 'package' },
    { id: 'camps', title: 'Health camps', medal: 'Community Hero', goal: 2, icon: 'camps', unit: 'camp', bonus: true },
    { id: 'inventory', title: 'Inventory', medal: 'Stock Keeper', goal: 6, icon: 'inventory', unit: 'day' }
  ];
  const ltPlural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  function ltMedalLine(m, n, left, weekOver){
    if (n >= m.goal){
      if (m.id === 'newPatients') return 'Great job! You welcomed ' + ltPlural(n, 'new patient') + '.';
      if (m.id === 'tally') return 'Well done! You closed every day this week.';
      if (m.id === 'returning') return 'Lovely! ' + ltPlural(n, 'patient') + ' came back to you.';
      if (m.id === 'packages') return 'Excellent! You helped ' + ltPlural(n, 'patient') + ' with packages.';
      if (m.id === 'camps') return 'Wonderful! You served the community in ' + ltPlural(n, 'camp') + '.';
      return 'Perfect! You kept the stock updated all week.';
    }
    if (weekOver) return 'You reached ' + n + ' of ' + m.goal + ' this week. A new week starts on Monday.';
    if (m.id === 'newPatients') return ltPlural(left, 'more patient') + ' to go. Greet them with a smile.';
    if (m.id === 'tally') return ltPlural(left, 'more day') + ' to close your tally.';
    if (m.id === 'returning') return ltPlural(left, 'more patient') + ' to come back. Be kind, and they will return.';
    if (m.id === 'packages') return ltPlural(left, 'more package') + ' to go. Tell patients about a package that helps them.';
    if (m.id === 'camps') return n ? 'Bonus: ' + ltPlural(left, 'more camp') + ' to earn this medal.' : 'Bonus: join a camp to earn this medal.';
    return ltPlural(left, 'more day') + ' to update the stock.';
  }
  function ltBuildMedals(raw){
    const T = raw.T, dow = ltDow(T);
    const monday = dow === 0 ? ltAddDays(T, -6) : ltAddDays(T, -(dow - 1));
    const dates = [0, 1, 2, 3, 4, 5].map(i => ltAddDays(monday, i));
    const D = (date) => raw.days[date] || null;
    const campsBy = {};
    raw.camps.forEach(c => { const k = String(c.camp_date).slice(0, 10); campsBy[k] = (campsBy[k] || 0) + 1; });
    const per = {
      newPatients: dates.map(d => D(d) ? D(d).newPatients : 0),
      tally: dates.map(d => D(d) ? D(d).tally : 0),
      returning: dates.map(d => D(d) ? D(d).returning : 0),
      packages: dates.map(d => D(d) ? D(d).packages.length : 0),
      camps: dates.map(d => campsBy[d] || 0),
      inventory: dates.map(d => D(d) && D(d).invItems.size ? 1 : 0)
    };
    const todayIdx = dates.indexOf(T);
    const list = LT_MEDALS.map(m => {
      const n = per[m.id].reduce((a, b) => a + b, 0);
      const done = n >= m.goal;
      const dots = dates.map((d, i) => ({ letter: 'MTWTFS'[i], state: per[m.id][i] > 0 ? 'done' : (d === T ? 'today' : 'idle') }));
      let today = null;
      if ((m.id === 'tally' || m.id === 'inventory') && todayIdx >= 0 && !done) today = { kind: m.id, done: per[m.id][todayIdx] > 0 };
      return { id: m.id, title: m.title, medal: m.medal, goal: m.goal, icon: m.icon, bonus: !!m.bonus, n, done, dots, today,
        line: ltMedalLine(m, n, Math.max(0, m.goal - n), dow === 0) };
    });
    const req = list.filter(m => !m.bonus);
    const earned = req.filter(m => m.done).length;
    return { list, monday, earned, required: req.length, ready: earned === req.length };
  }

  // ---------- celebration effects ----------
  function ltCanvas(){
    let c = document.getElementById('ltFxCanvas');
    if (!c){ c = document.createElement('canvas'); c.id = 'ltFxCanvas'; document.body.appendChild(c); }
    return c;
  }
  function ltBurst(x, y){
    const palette = ['#df7a37', '#f3c76a', '#f6b678', '#6f9b6a', '#c1573f', '#fff3e2'];
    for (let i = 0; i < 4; i++) ltBalloons.push({ x: x + (Math.random() - .5) * 90, y: y + (Math.random() - .5) * 25, vx: (Math.random() - .5) * 1.4, vy: -(1.6 + Math.random() * 1.7), r: 11 + Math.random() * 6, color: palette[Math.floor(Math.random() * palette.length)], alpha: 1 });
    for (let i = 0; i < 24; i++){ const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 5.2; ltPapers.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2.2, w: 6 + Math.random() * 6, h: 4 + Math.random() * 4, rot: Math.random() * Math.PI * 2, vRot: (Math.random() - .5) * .25, color: palette[Math.floor(Math.random() * palette.length)], life: 1 }); }
    if (!ltRaf) ltRaf = requestAnimationFrame(ltFrame);
  }
  function ltFrame(){
    const c = ltCanvas(), ctx = c.getContext('2d'), dpr = window.devicePixelRatio || 1;
    c.width = innerWidth * dpr; c.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, innerWidth, innerHeight);
    ltBalloons.forEach(b => { b.x += b.vx; b.y += b.vy; b.alpha -= .005; if (b.alpha > 0){ ctx.save(); ctx.globalAlpha = Math.max(0, b.alpha); ctx.fillStyle = b.color; ctx.beginPath(); ctx.ellipse(b.x, b.y, b.r * .85, b.r, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = 'rgba(15,23,42,.25)'; ctx.beginPath(); ctx.moveTo(b.x, b.y + b.r); ctx.lineTo(b.x + Math.sin(b.y * .05) * 5, b.y + b.r + 18); ctx.stroke(); ctx.restore(); } });
    ltBalloons = ltBalloons.filter(b => b.alpha > 0 && b.y > -40);
    ltPapers.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += .11; p.vx *= .99; p.rot += p.vRot; p.life -= .011; if (p.life > 0){ ctx.save(); ctx.globalAlpha = Math.max(0, p.life); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); } });
    ltPapers = ltPapers.filter(p => p.life > 0 && p.y < innerHeight + 30);
    if (ltBalloons.length || ltPapers.length) ltRaf = requestAnimationFrame(ltFrame); else ltRaf = null;
  }
  function ltCountUp(el, target, prefix, suffix, ms){
    const start = performance.now(), dur = ms || 850;
    const fmt = (v) => prefix + (prefix === '₹' ? Math.round(v).toLocaleString('en-IN') : Math.round(v)) + suffix;
    const tick = (now) => { const p = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(target * e); if (p < 1) requestAnimationFrame(tick); else el.textContent = fmt(target); };
    requestAnimationFrame(tick);
  }
  // ---------- big revenue pop-up (daily = yesterday, Saturday = Monday to Friday) ----------
  // Opens in the middle, counts up with balloons and sound, settles into the top-bar chip, then done() reveals the cards.
  const ltReduce = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function ltRevenuePop(root, v, mode, done){
    const chip = root.querySelector('#ltRevChip');
    if (ltReduce() || v.revenue <= 0){ if (chip) chip.classList.add('landed'); done(); return; }
    const ov = document.createElement('div');
    ov.className = 'lt-pop-overlay';
    ov.innerHTML = `<div class="lt-pop-card lt-rev-big"><div class="lt-rays"></div>
      ${ltSparkle('s1')}${ltSparkle('s2')}${ltSparkle('s3')}${ltSparkle('s4')}
      <small>${escapeHtml(v.popLine)}</small>
      <div class="lt-pop-num" role="img" aria-label="${ltMoney(v.revenue)}">₹0</div>
      <p>${v.served ? 'from <b>' + v.served + '</b> patient bill' + (v.served === 1 ? '' : 's') + ' you handled. ' : ''}Thank you for caring for every patient!</p></div>`;
    document.body.appendChild(ov);
    requestAnimationFrame(() => { ov.classList.add('on'); ltPlay('celebrate', .9); });
    const card = ov.querySelector('.lt-pop-card'), num = ov.querySelector('.lt-pop-num');
    const burst = (fx, fy) => { const r = card.getBoundingClientRect(); ltBurst(r.left + r.width * fx, r.top + r.height * fy); };
    setTimeout(() => { ltCountUp(num, v.revenue, '₹', '', 1700); burst(.5, .3); }, 450);
    setTimeout(() => { burst(.2, .5); burst(.8, .5); }, 1300);
    setTimeout(() => { burst(.5, .2); burst(.3, .7); burst(.7, .7); }, 2200);
    setTimeout(() => {                                   // fly to the top-bar chip
      const from = card.getBoundingClientRect(), to = chip ? chip.getBoundingClientRect() : from;
      const dx = (to.left + to.width / 2) - (from.left + from.width / 2), dy = (to.top + to.height / 2) - (from.top + from.height / 2);
      card.style.transition = 'transform .9s cubic-bezier(.5,0,.2,1), opacity .9s';
      card.style.transform = `translate(${dx}px, ${dy}px) scale(${Math.max(.12, to.width / from.width)})`;
      card.style.opacity = '0';
      ov.style.transition = 'opacity .9s'; ov.style.opacity = '0';
    }, 4300);
    setTimeout(() => { ov.remove(); if (chip) chip.classList.add('landed'); done(); }, 5300);
  }

  // ---------- drawing ----------
  function ltRevealCards(root, model, base){
    if (base === undefined) base = 250;
    ltTimers.forEach(clearTimeout); ltTimers = [];
    const cards = [...root.querySelectorAll('.lt-card')];
    const fill = root.querySelector('#ltFill'), val = root.querySelector('#ltProgressVal');
    const quiet = ltReduce();
    const lr = root.querySelector('.lt-root'); if (lr) lr.classList.add('lt-ready');   // headline words animate in once the cards start
    cards.forEach(c => {
      c.classList.remove('reveal');
      if (!c.dataset.word) c.querySelector('.lt-num').textContent = '0' + (c.dataset.suffix || '');
    });
    if (fill) fill.style.width = '0%';
    cards.forEach((card, i) => ltTimers.push(setTimeout(() => {
      card.classList.add('reveal');
      if (!card.dataset.word) ltCountUp(card.querySelector('.lt-num'), Number(card.dataset.n), '', card.dataset.suffix || '');
      if (!quiet) ltPlay('card', .6);
      const r = card.getBoundingClientRect(); ltBurst(r.left + r.width / 2, Math.max(70, r.top + r.height / 2));
    }, base + i * 360)));
    if (fill) ltTimers.push(setTimeout(() => { fill.style.width = model.progress + '%'; if (val) val.textContent = model.progress + '%'; }, base + cards.length * 360 + 200));
  }

  function ltRender(root, me, model, animate, mode){
    const old = document.querySelector('.lt-sheet-wrap'); if (old){ old.remove(); document.body.style.overflow = ''; }
    const first = (me.name || 'friend').trim().split(/\s+/)[0];
    const esc = escapeHtml;
    const wkMode = mode === 'weekly';
    const v = wkMode ? model.weekView : model;
    const words = (text) => text.split(' ').map((w, i) => `<span class="lt-w" style="--i:${i}">${esc(w)}</span>`).join(' ');
    const headline = (wkMode ? 'This week' : model.lead) + ', ' + first + ', you made a difference.';
    const cardsHtml = v.cards.map((c, i) => {
      const finalText = c.word ? c.word : c.n + (c.suffix || '');
      return `
      <article class="lt-card${c.golden ? ' golden' : ''}" data-n="${c.n || 0}" data-suffix="${esc(c.suffix || '')}"${c.word ? ' data-word="1"' : ''}>
        <div class="lt-card-top"><span class="lt-badge">${ltIcon(c.icon)}</span><span class="lt-label">${esc(c.label)}</span></div>
        <div class="lt-num${c.word ? ' lt-word' : ''}" role="img" aria-label="${esc(finalText)}">${c.word ? esc(c.word) + ltIcon('check', 'lt-tick') : '0' + esc(c.suffix || '')}</div>
        <span class="lt-text">${esc(c.text)}</span>${c.extra ? `<span class="lt-extra">${esc(c.extra)}</span>` : ''}
      </article>`;
    }).join('');
    const foot = model.progress >= 100 ? 'Level 1 reached. We are proud of you!' : model.progress >= 35 ? 'You are doing wonderfully this week.' : 'A lovely start. Every day adds up.';
    const line = ltPick(ltDow(model.T) === 6 ? LT_FOOTER_SAT : LT_FOOTER, me.type + me.id + model.T).map(s => s.replace(/\{n\}/g, first));
    const g = ltGreeting(first, model.T);
    const muted = ltMuted();
    const M = model.medals, seenNow = ltSeenMedals(me, model), hasNew = M.list.some(m => m.done && !seenNow.includes(m.id));
    const emptyHtml = `<div class="lt-empty"><div class="lt-empty-art ${g.icon}" aria-hidden="true">${ltIcon(g.icon)}</div>
        <h2 class="lt-empty-title">${esc(g.title)}</h2><p class="lt-empty-sub">${esc(g.sub)}</p></div>`;
    root.innerHTML = `<div class="lt-root${animate ? ' lt-play' : ''}">
      <header class="lt-hud"><div class="lt-hudLeft">
        ${model.level1 ? `<div class="lt-level">${ltIcon('flask', 'lt-brand-ico')}LV <span>1</span><span class="lt-hide-sm"> • Lab Town</span></div>` : `<div class="lt-brand">${ltIcon('flask', 'lt-brand-ico')}<span class="lt-hide-sm">Lab Town</span></div>`}
        ${model.test ? '<div class="lt-brand" style="border-color:#f2ce72;color:#f2ce72;">TEST MODE</div>' : ''}
        <button class="lt-levelup${M.ready ? ' ready' : ''}" type="button" id="ltLevelUp" aria-haspopup="dialog" aria-label="Level up. ${M.earned} of ${M.required} medals earned this week.">${ltIcon('levelUp')}<span class="lt-lu-text">Level up</span><span class="lt-lu-n">${M.earned}/${M.required}</span>${hasNew ? '<span class="lt-lu-dot"></span>' : ''}</button>
        <button class="lt-btn gold" type="button" id="ltReplay" aria-label="Replay">${ltIcon('replay')}<span class="lt-btn-text">Replay</span></button>
        <button class="lt-btn icon" type="button" id="ltSound" aria-pressed="${muted ? 'false' : 'true'}" aria-label="${muted ? 'Turn sound on' : 'Turn sound off'}">${ltIcon(muted ? 'soundOff' : 'soundOn')}</button></div>
        ${v.revenue > 0 ? `<div class="lt-point" id="ltRevChip"><small>${esc(wkMode ? v.chipLabel : model.chipLabel)}</small><strong>${ltMoney(v.revenue)}</strong></div>` : ''}
      </header>
      <main class="lt-dashboard">
        <div class="lt-ambient" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>
        <div class="lt-head"><div><div class="lt-kicker"><span class="lt-live"></span>LAB TOWN</div>
          <h1 class="lt-headline" aria-label="${esc(headline)}">${words(headline)}</h1>
          <p class="lt-subtitle">Here is the good you did. Thank you for caring for our patients.</p></div>
          <div><span class="lt-chip">${wkMode ? 'THIS WEEK (MON–FRI) ACHIEVEMENTS' : esc(model.chip)}</span></div></div>
        ${v.cards.length ? `<section class="lt-grid n${v.cards.length}">${cardsHtml}</section>` : emptyHtml}
        ${model.progress > 0 ? `<section class="lt-progress">
          <div class="lt-progress-meta"><span>This week's journey</span><span class="lt-progress-value" id="ltProgressVal">0%</span></div>
          <div class="lt-track"><div class="lt-fill" id="ltFill"></div></div>
          <div class="lt-progress-foot">${esc(foot)}</div></section>` : ''}
        <div class="lt-welcome"><span class="lt-trophy">${ltIcon('trophy')}</span><p><strong>${esc(line[0])}</strong> ${esc(line[1])}</p></div>
      </main></div>`;

    const play = (withPop) => {
      if (!withPop){ ltRevealCards(root, model, 250); return; }
      // revenue pop-up first; the cards pop out one by one only after it has settled into the top bar
      if (v.revenue > 0){ ltTimers.forEach(clearTimeout); ltTimers = []; root.querySelectorAll('.lt-card').forEach(c => c.classList.remove('reveal')); ltRevenuePop(root, v, mode, () => ltRevealCards(root, model, 200)); }
      else ltRevealCards(root, model, 250);
    };
    root.querySelector('#ltReplay').addEventListener('click', () => {
      if (document.querySelector('.lt-pop-overlay')) return;       // pop-up still playing
      const chip = root.querySelector('#ltRevChip'); if (chip) chip.classList.remove('landed');
      play(true);
    });
    const luBtn = root.querySelector('#ltLevelUp');
    luBtn.addEventListener('click', () => ltOpenMedals(me, model, luBtn));
    const sndBtn = root.querySelector('#ltSound');
    sndBtn.addEventListener('click', () => {
      const off = !ltMuted();
      try { localStorage.setItem('labtown_sound', off ? 'off' : 'on'); } catch (e) { /* private mode: lasts for this visit only */ }
      if (off) ltStopSound(); else ltPlay('card', .6);
      sndBtn.innerHTML = ltIcon(off ? 'soundOff' : 'soundOn');
      sndBtn.setAttribute('aria-pressed', off ? 'false' : 'true');
      sndBtn.setAttribute('aria-label', off ? 'Turn sound on' : 'Turn sound off');
    });
    if (animate){ play(true); }
    else {                                            // coming back to this tab: show everything at once, quietly
      root.querySelectorAll('.lt-card').forEach(c => { c.classList.add('reveal'); if (!c.dataset.word) c.querySelector('.lt-num').textContent = c.dataset.n + (c.dataset.suffix || ''); });
      const fill = root.querySelector('#ltFill'); if (fill){ fill.style.width = model.progress + '%'; root.querySelector('#ltProgressVal').textContent = model.progress + '%'; }
      const chip = root.querySelector('#ltRevChip'); if (chip) chip.classList.add('landed');
    }
  }

  // ---------- weekly medals sheet ----------
  const ltSeenKey = (me, model) => 'labtown_medals_' + me.type + '_' + me.id + '_' + model.medals.monday;
  function ltSeenMedals(me, model){ try { return JSON.parse(localStorage.getItem(ltSeenKey(me, model)) || '[]'); } catch (e) { return []; } }
  function ltCloseMedals(quick){
    const w = document.querySelector('.lt-sheet-wrap');
    if (!w || w._closing) return;
    w._closing = true;
    document.removeEventListener('keydown', w._key);
    document.body.style.overflow = w._prevOverflow || '';
    const done = () => { w.remove(); if (!quick && w._opener) w._opener.focus(); };
    if (quick){ done(); return; }
    w.querySelector('.lt-sheet').classList.remove('on'); w.querySelector('.lt-sheet-bd').classList.remove('on');
    setTimeout(done, 450);
  }
  // guide the person to the right page, nothing is entered from the dashboard itself
  function ltGoTo(kind){
    const root = ltRoot(), wrap = root && root.closest('.dash-wrap');
    const btn = wrap && wrap.querySelector('.tab-btn[data-tab="' + (kind === 'tally' ? 'accounts' : 'inventory') + '"]');
    if (!btn) return;
    btn.click();
    if (kind === 'tally'){
      const sub = document.querySelector('#tab-accounts .subtab-btn[data-subtab="closing"]'); if (sub) sub.click();
      setTimeout(() => { const f = document.getElementById('acctActualCash'); if (f){ f.scrollIntoView({ block: 'center' }); f.focus(); } }, 250);
    }
  }
  function ltOpenMedals(me, model, opener){
    if (document.querySelector('.lt-sheet-wrap')) return;
    const esc = escapeHtml, M = model.medals, reduce = ltReduce();
    const seen = ltSeenMedals(me, model);
    const fresh = M.list.filter(m => m.done && !seen.includes(m.id)).map(m => m.id);
    const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const okRow = (t) => `<div class="lt-mtoday ok">${ltIcon('check')}<span>${esc(t)}</span></div>`;
    const guideRow = (t, b, k) => `<div class="lt-mtoday"><span>${esc(t)}</span><button type="button" class="lt-gobtn" data-go="${k}">${esc(b)}</button></div>`;
    const cards = M.list.map(m => {
      const isNew = fresh.includes(m.id) && !reduce, pct = Math.min(100, Math.round(m.n / m.goal * 100));
      let today = '';
      if (m.today && m.today.kind === 'tally') today = m.today.done ? okRow('Done for today. Well done!') : guideRow("Enter today's cash balance and bank balance to achieve this card.", 'Enter balance', 'tally');
      if (m.today && m.today.kind === 'inventory') today = m.today.done ? okRow('Done for today. Great!') : guideRow("Update any 1 stock item today to achieve today's goal.", 'Update stock', 'inventory');
      const dots = m.dots.map(d => `<span class="lt-dot ${d.state}">${d.letter}</span>`).join('');
      const dotsLabel = m.dots.map((d, i) => dayNames[i] + (d.state === 'done' ? ' done' : '')).join(', ');
      return `<article class="lt-mcard${m.done && !isNew ? ' done' : ''}" data-id="${m.id}">
        <div class="lt-mtop">
          <div class="lt-ring" data-pct="${pct}"><svg viewBox="0 0 72 72" aria-hidden="true"><circle class="rt" cx="36" cy="36" r="30"/><circle class="rf" cx="36" cy="36" r="30" pathLength="100"/></svg>
            <span class="lt-ring-t" role="img" aria-label="${m.n} of ${m.goal}"><b>${m.n}</b><i>of ${m.goal}</i></span></div>
          <div class="lt-minfo"><div class="lt-mtitle">${esc(m.title)}${m.bonus ? '<span class="lt-tag">Bonus</span>' : ''}</div>
            <div class="lt-mmedal">${ltMedal()}<span>${esc(m.medal)}</span></div></div>
        </div>
        <p class="lt-mline">${esc(m.line)}</p>
        <div class="lt-mdots" role="img" aria-label="${esc(dotsLabel)}">${dots}</div>${today}
      </article>`;
    }).join('');
    const wrap = document.createElement('div');
    wrap.className = 'lt-root lt-sheet-wrap';
    wrap.innerHTML = `<div class="lt-sheet-bd"></div>
      <section class="lt-sheet" role="dialog" aria-modal="true" aria-labelledby="ltSheetTitle">
        <div class="lt-sheet-head"><div><h2 class="lt-sheet-title" id="ltSheetTitle">My weekly medals</h2><p class="lt-sheet-sub">This week, Monday to Saturday</p></div>
          <button class="lt-sheet-x" type="button" aria-label="Close">${ltIcon('close')}</button></div>
        <div class="lt-sheet-sum"><b>${M.earned} of ${M.required} medals</b><div class="lt-sum-track"><div class="lt-sum-fill" data-pct="${Math.round(M.earned / M.required * 100)}"></div></div></div>
        <div class="lt-mgrid">${cards}</div>
        <p class="lt-sheet-foot">${M.ready ? '<b>All ' + M.required + ' medals earned this week.</b> Level 2 is coming soon.' : 'Earn all ' + M.required + ' medals to be ready for the next level. The camp medal is a bonus.'}</p>
      </section>`;
    wrap._opener = opener; wrap._prevOverflow = document.body.style.overflow;
    document.body.appendChild(wrap);
    document.body.style.overflow = 'hidden';
    const sheet = wrap.querySelector('.lt-sheet'), xBtn = wrap.querySelector('.lt-sheet-x');
    requestAnimationFrame(() => { wrap.querySelector('.lt-sheet-bd').classList.add('on'); sheet.classList.add('on'); });
    xBtn.focus({ preventScroll: true });
    setTimeout(() => {                                    // rings and the summary bar fill after the sheet is up
      wrap.querySelectorAll('.lt-ring').forEach(r => { const pct = Number(r.dataset.pct); if (pct > 0){ r.classList.add('go'); r.style.setProperty('--fill', pct); } });
      const f = wrap.querySelector('.lt-sum-fill'); f.style.width = f.dataset.pct + '%';
    }, reduce ? 0 : 450);
    // medals earned since the last visit pop one by one
    if (!reduce) fresh.forEach((id, i) => setTimeout(() => {
      const card = wrap.querySelector('[data-id="' + id + '"]'); if (!card) return;
      card.classList.add('done', 'pop'); ltPlay('medal', .9);
      const r = card.querySelector('.lt-medal-svg').getBoundingClientRect(); ltBurst(r.left + r.width / 2, r.top + r.height / 2);
    }, 1100 + i * 850));
    if (!model.test){ try { localStorage.setItem(ltSeenKey(me, model), JSON.stringify([...new Set(seen.concat(fresh))])); } catch (e) { /* private mode: the pop-up may repeat, harmless */ } }
    if (opener){ const dot = opener.querySelector('.lt-lu-dot'); if (dot) dot.remove(); }
    wrap._key = (e) => {
      if (e.key === 'Escape'){ ltCloseMedals(); return; }
      if (e.key !== 'Tab') return;
      const f = [...sheet.querySelectorAll('button')]; if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', wrap._key);
    xBtn.addEventListener('click', () => ltCloseMedals());
    wrap.querySelector('.lt-sheet-bd').addEventListener('click', () => ltCloseMedals());
    wrap.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g){ ltCloseMedals(true); ltGoTo(g.dataset.go); } });
  }

  function ltRoot(){ return document.getElementById(currentAdmin ? 'labTownRootAdmin' : 'labTownRootEmp'); }

  async function labTownLoad(){
    const root = ltRoot();
    const me = ltMe();
    if (!root || !me || ltBusy) return;
    if (currentAdmin && appIsBoss){            // the boss view is designed later
      const nm = (me.name || '').trim().split(/\s+/)[0] || 'Boss';
      root.innerHTML = `<div class="lt-root"><main class="lt-dashboard"><div class="lt-head"><div><div class="lt-kicker">LAB TOWN</div>
        <h1 class="lt-headline">Welcome, ${escapeHtml(nm)}.</h1><p class="lt-subtitle">Thank you for guiding our lab.</p></div></div></main></div>`;
      return;
    }
    ltBusy = true;
    if (!root.firstChild) root.innerHTML = '<div class="lt-loading">Preparing your day…</div>';
    try{
      const raw = await ltFetch(me);
      const model = ltBuildModel(me, raw);
      // the big reveal plays once a day on this device; coming back to the tab later is calm
      const key = 'labtown_seen_' + me.type + '_' + me.id + '_' + raw.T;
      const wkKey = 'labtown_week_' + me.type + '_' + me.id + '_' + raw.T;
      let seen = false, seenWeek = false;
      // preview (test) mode never touches the real "already shown today" flags
      if (!raw.test){ try { seen = localStorage.getItem(key) === '1'; seenWeek = localStorage.getItem(wkKey) === '1'; } catch (e) { seen = false; seenWeek = false; } }
      const weeklyMode = raw.weekly && model.weekly.has;                  // Saturday: the whole page is the Monday-Friday report
      ltRender(root, me, model, weeklyMode ? !seenWeek : !seen, weeklyMode ? 'weekly' : 'daily');
      if (!raw.test){ try { localStorage.setItem(key, '1'); if (weeklyMode) localStorage.setItem(wkKey, '1'); } catch (e) { /* private mode: replays each visit, harmless */ } }
    } catch (e){
      console.error('Lab Town failed', e);
      root.innerHTML = '<div class="lt-loading">We could not load your day right now. Please refresh.</div>';
    }
    ltBusy = false;
  }
