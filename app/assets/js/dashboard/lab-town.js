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
    const winStart = ltIstIso(W0), winEnd = ltIstIso(T);
    const days = {};
    for (let d = W0; d <= Y; d = ltAddDays(d, 1)) days[d] = { revenue: 0, served: 0, newPatients: 0, returning: 0, packages: [], tally: 0, invItems: new Set() };
    const problems = [];
    const take = (res, label) => { if (res.error){ problems.push(label + ': ' + res.error.message); console.warn('Lab Town', label, res.error.message); } return res.data || []; };

    const [invRes, custRes, pkgRes, closeRes, invUpdRes, invSnapRes, campRes] = await Promise.all([
      ltPage(() => sb.from('ledger').select('customerId, invoiceNumber, invoiceDate, invoiceTotal, type, timestamp, created_by_type, created_by_id, created_by_name').gte('invoiceDate', W0).lte('invoiceDate', Y).order('invoiceDate')),
      ltPage(() => sb.from('customers').select('id, dateAdded, created_by_type, created_by_id').eq('created_by_id', me.id).gte('dateAdded', winStart).lt('dateAdded', winEnd).order('dateAdded')),
      ltPage(() => sb.from('package_sales').select('package_name, sale_date, sold_by_type, sold_by_id').eq('sold_by_id', me.id).gte('sale_date', W0).lte('sale_date', Y).order('sale_date')),
      ltPage(() => sb.from('account_closures').select('closureDate, employeeName, created_by_type, created_by_id').gte('closureDate', W0).lte('closureDate', Y).order('closureDate')),
      ltPage(() => sb.from('inventory_updates').select('item_name, updated_at').eq('updated_by_id', me.id).gte('updated_at', winStart).lt('updated_at', winEnd).order('updated_at')),
      ltPage(() => sb.from('inventory').select('id, item_name, updated_at, updated_by_type, updated_by_id').order('id')),
      ltPage(() => sb.from('health_camps').select('id, camp_date, location, reports_sent, staff, created_by_type, created_by_id').gte('camp_date', M0).lte('camp_date', Y).order('camp_date'))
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
      const d = days[String(r.closureDate).slice(0, 10)]; if (d && mine) d.tally = 1;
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
    const cards = [];
    if (y.newPatients) cards.push({ icon: '↗', label: 'New patients', n: y.newPatients, text: 'welcomed into our lab family' });
    if (y.tally) cards.push({ icon: '✓', label: 'Daily tally', n: 1, text: 'Cash and account balance entered with care' });
    if (y.returning) cards.push({ icon: '✦', label: 'Returning patients', n: y.returning, text: 'Welcome back! They returned because of your care', golden: true, suffix: ' ✨' });
    if (y.packages.length){
      const names = [...new Set(y.packages)];
      cards.push({ icon: '✚', label: 'Packages sold', n: y.packages.length, text: names.slice(0, 2).join(', ') + (names.length > 2 ? ' and more' : '') });
    }
    if (campsY.length){
      const c = campsY[0];
      cards.push({ icon: '⌂', label: 'Health camps', n: campsY.length, text: 'Camp at ' + c.location, extra: c.reports_sent ? c.reports_sent + ' reports sent to people' : '' });
    }
    if (y.invItems.size){
      const share = raw.stock.total ? Math.round(raw.stock.mine / raw.stock.total * 100) : 0;
      cards.push({ icon: '▤', label: 'Inventory', n: y.invItems.size, text: 'stock items updated',
        extra: raw.stock.mine ? 'You keep ' + share + '% of the company stock report up to date' : '' });
    }

    // progress: the last 7 days towards Level 1 (a gentle bar, nothing shown about what is left)
    const week = { newPatients: 0, tally: 0, returning: 0, packages: 0, invDays: 0 };
    Object.values(raw.days).forEach(d => {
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
    for (let i = 0; i < 5; i++){
      const date = ltAddDays(raw.monday, i), d = raw.days[date];
      if (!d) continue;
      wk.revenue += d.revenue; wk.bills += d.served; wk.newPatients += d.newPatients; wk.returning += d.returning;
      wk.packages += d.packages.length; wk.tally += d.tally; wk.stockItems += d.invItems.size;
      const score = d.revenue || (d.newPatients + d.returning + d.packages.length + d.tally + d.invItems.size);
      if (score > bestScore){ bestScore = score; wk.best = { date, revenue: d.revenue }; }
    }
    wk.camps = raw.camps.filter(c => { const cd = String(c.camp_date).slice(0, 10); return cd >= raw.monday && cd <= ltAddDays(raw.monday, 4); }).length;
    wk.has = wk.revenue > 0 || wk.bills || wk.newPatients || wk.returning || wk.packages || wk.tally || wk.stockItems || wk.camps;
    return { cards, revenue: y.revenue, served: y.served, progress, level1: parts.every(p => p >= 1), weekly: wk, test: !!raw.test };
  }

  // ---------- celebration effects ----------
  function ltCanvas(){
    let c = document.getElementById('ltFxCanvas');
    if (!c){ c = document.createElement('canvas'); c.id = 'ltFxCanvas'; document.body.appendChild(c); }
    return c;
  }
  function ltBurst(x, y){
    const palette = ['#059669', '#d97706', '#f59e0b', '#10b981', '#ec4899', '#3b82f6'];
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
  function ltCountUp(el, target, prefix, suffix){
    const start = performance.now(), dur = 850;
    const fmt = (v) => prefix + (prefix === '₹' ? Math.round(v).toLocaleString('en-IN') : Math.round(v)) + suffix;
    const tick = (now) => { const p = Math.min(1, (now - start) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(target * e); if (p < 1) requestAnimationFrame(tick); else el.textContent = fmt(target); };
    requestAnimationFrame(tick);
  }
  function ltToast(msg){
    let t = document.getElementById('ltToast');
    if (!t){ t = document.createElement('div'); t.id = 'ltToast'; document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2300);
  }

  // ---------- revenue pop-up: opens in the middle, then settles into its place in the top bar ----------
  function ltRevenuePop(root, model, first){
    const chip = root.querySelector('#ltRevChip');
    if (!chip || model.revenue <= 0) return;
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce){ chip.classList.add('landed'); return; }
    const ov = document.createElement('div');
    ov.className = 'lt-pop-overlay';
    ov.innerHTML = `<div class="lt-pop-card"><small>Yesterday you brought in</small><div class="lt-pop-num">₹0</div>
      <p>${model.served ? 'from <b>' + model.served + '</b> patient bill' + (model.served === 1 ? '' : 's') + ' you handled. ' : ''}Thank you for caring for every patient!</p></div>`;
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add('on'));
    const card = ov.querySelector('.lt-pop-card'), num = ov.querySelector('.lt-pop-num');
    setTimeout(() => { ltCountUp(num, model.revenue, '₹', ''); const r = card.getBoundingClientRect(); ltBurst(r.left + r.width / 2, r.top + r.height / 3); }, 450);
    setTimeout(() => {                                   // fly to the top-bar chip
      const from = card.getBoundingClientRect(), to = chip.getBoundingClientRect();
      const dx = (to.left + to.width / 2) - (from.left + from.width / 2), dy = (to.top + to.height / 2) - (from.top + from.height / 2);
      card.style.transition = 'transform .9s cubic-bezier(.5,0,.2,1), opacity .9s';
      card.style.transform = `translate(${dx}px, ${dy}px) scale(${Math.max(.15, to.width / from.width)})`;
      card.style.opacity = '.0';
      ov.style.transition = 'opacity .9s'; ov.style.opacity = '0';
    }, 3300);
    setTimeout(() => { ov.remove(); chip.classList.add('landed'); }, 4300);
  }

  // ---------- Saturday: one weekly report pop-up (Monday to Friday) ----------
  function ltWeeklyPop(root, model, name){
    const w = model.weekly;
    const first = (name || 'friend').trim().split(/\s+/)[0];
    const lines = [];
    if (w.revenue > 0) lines.push(['₹', w.revenue, 'billed by you' + (w.bills ? ' across ' + w.bills + ' bill' + (w.bills === 1 ? '' : 's') : '')]);
    else if (w.bills) lines.push(['', w.bills, 'bills handled']);
    if (w.newPatients) lines.push(['', w.newPatients, 'new patients welcomed']);
    if (w.returning) lines.push(['', w.returning, 'patients came back because of your care']);
    if (w.packages) lines.push(['', w.packages, 'packages sold']);
    if (w.tally) lines.push(['', w.tally, 'daily tally entr' + (w.tally === 1 ? 'y' : 'ies')]);
    if (w.stockItems) lines.push(['', w.stockItems, 'stock items updated']);
    if (w.camps) lines.push(['', w.camps, 'health camp' + (w.camps === 1 ? '' : 's')]);
    const ov = document.createElement('div');
    ov.className = 'lt-pop-overlay';
    ov.innerHTML = `<div class="lt-pop-card lt-week-card"><small>Your week, ${escapeHtml(first)}</small>
      <div class="lt-week-title">Monday to Friday</div>
      <div class="lt-week-list">${lines.map((l, i) => `<div class="lt-week-row"><span class="lt-week-n" data-i="${i}" data-prefix="${l[0]}" data-target="${l[1]}">${l[0]}0</span><span>${escapeHtml(l[2])}</span></div>`).join('')}</div>
      ${w.best && w.best.revenue > 0 ? `<p class="lt-week-best">⭐ Your best day was <b>${ltDayName(w.best.date)}</b>: ${ltMoney(w.best.revenue)}</p>` : (w.best ? `<p class="lt-week-best">⭐ Your best day was <b>${ltDayName(w.best.date)}</b></p>` : '')}
      <p>${model.level1 ? '🏆 Level 1 reached this week. We are proud of you!' : 'Thank you for giving us your week. Rest well, you earned it!'}</p>
      <button class="lt-btn gold" type="button" id="ltWeekClose" style="margin-top:14px;">Thank you ✨</button></div>`;
    document.body.appendChild(ov);
    requestAnimationFrame(() => ov.classList.add('on'));
    setTimeout(() => {
      ov.querySelectorAll('.lt-week-n').forEach(el => ltCountUp(el, Number(el.dataset.target), el.dataset.prefix, ''));
      const r = ov.querySelector('.lt-pop-card').getBoundingClientRect(); ltBurst(r.left + r.width / 2, r.top + 60); ltBurst(r.left + r.width * .2, r.top + 120); ltBurst(r.left + r.width * .8, r.top + 120);
    }, 500);
    ov.querySelector('#ltWeekClose').addEventListener('click', () => { ov.classList.remove('on'); setTimeout(() => ov.remove(), 500); });
  }

  // ---------- drawing ----------
  function ltRevealCards(root, model){
    ltTimers.forEach(clearTimeout); ltTimers = [];
    const cards = [...root.querySelectorAll('.lt-card')];
    const fill = root.querySelector('#ltFill'), val = root.querySelector('#ltProgressVal');
    cards.forEach(c => { c.classList.remove('reveal'); c.querySelector('.lt-num').textContent = '0'; });
    if (fill) fill.style.width = '0%';
    cards.forEach((card, i) => ltTimers.push(setTimeout(() => {
      card.classList.add('reveal');
      ltCountUp(card.querySelector('.lt-num'), Number(card.dataset.n), '', card.dataset.suffix || '');
      const r = card.getBoundingClientRect(); ltBurst(r.left + r.width / 2, Math.max(70, r.top + r.height / 2));
    }, 250 + i * 360)));
    if (fill) ltTimers.push(setTimeout(() => { fill.style.width = model.progress + '%'; if (val) val.textContent = model.progress + '%'; }, 250 + cards.length * 360 + 200));
  }

  function ltRender(root, me, model, animate, mode){
    const first = (me.name || 'friend').trim().split(/\s+/)[0];
    const esc = escapeHtml;
    const cardsHtml = model.cards.map(c => `
      <article class="lt-card${c.golden ? ' golden' : ''}" data-n="${c.n}" data-suffix="${esc(c.suffix || '')}">
        <div class="lt-icon">${c.icon}</div><small>${esc(c.label)}</small><div class="lt-num">0</div>
        <span class="lt-text">${esc(c.text)}</span>${c.extra ? `<span class="lt-extra">${esc(c.extra)}</span>` : ''}
      </article>`).join('');
    const foot = model.progress >= 100 ? 'Level 1 reached. We are proud of you!' : model.progress >= 35 ? 'You are doing wonderfully this week.' : 'A lovely start. Every day adds up.';
    root.innerHTML = `<div class="lt-root">
      <header class="lt-hud"><div class="lt-hudLeft">
        ${model.level1 ? '<div class="lt-level">LV <span>1</span> • <span>Lab Town</span></div>' : '<div class="lt-brand">Lab Town</div>'}
        ${model.test ? '<div class="lt-brand" style="border-color:#f2ce72;color:#f2ce72;">TEST MODE</div>' : ''}
        <button class="lt-btn gold" type="button" id="ltReplay">↻ Replay</button></div>
        ${model.revenue > 0 ? `<div class="lt-point" id="ltRevChip"><small>YESTERDAY YOU BROUGHT IN</small><strong>${ltMoney(model.revenue)}</strong></div>` : ''}
      </header>
      <main class="lt-dashboard">
        <div class="lt-head"><div><div class="lt-kicker">LAB TOWN • YOUR DAY</div>
          <h1 class="lt-headline">Yesterday, ${esc(first)}, you made a difference.</h1>
          <p class="lt-subtitle">Here is the good you did. Thank you for caring for our patients.</p></div>
          <div><span class="lt-chip">YESTERDAY'S ACHIEVEMENTS</span></div></div>
        ${model.cards.length
          ? `<section class="lt-grid">${cardsHtml}</section>`
          : `<div class="lt-empty"><b>A fresh page ☀️</b>There is nothing to show for yesterday, and that is perfectly fine.<br>Today is a new chance to shine.</div>`}
        ${model.progress > 0 ? `<section class="lt-progress">
          <div class="lt-progress-meta"><span>THIS WEEK'S JOURNEY</span><span class="lt-progress-value" id="ltProgressVal">0%</span></div>
          <div class="lt-track"><div class="lt-fill" id="ltFill"></div></div>
          <div class="lt-progress-foot">${esc(foot)}</div></section>` : ''}
        <div class="lt-welcome"><div><strong>🏆 Thank you, ${esc(first)}!</strong> Every patient you care for builds trust.</div>
          <button class="lt-btn" type="button" id="ltCelebrate">Celebrate again ✨</button></div>
      </main></div>`;

    const play = (withPop) => {
      ltRevealCards(root, model);
      if (!withPop) return;
      if (mode === 'weekly'){ const chip = root.querySelector('#ltRevChip'); if (chip) chip.classList.add('landed'); ltWeeklyPop(root, model, me.name); }
      else ltRevenuePop(root, model, true);
    };
    root.querySelector('#ltReplay').addEventListener('click', () => {
      const chip = root.querySelector('#ltRevChip'); if (chip) chip.classList.remove('landed');
      play(true);
    });
    root.querySelector('#ltCelebrate').addEventListener('click', () => {
      const r = root.querySelector('.lt-dashboard').getBoundingClientRect(); ltBurst(r.left + r.width / 2, r.top + 120); ltToast('A big salute to your contribution!');
    });
    if (animate){ play(true); }
    else {                                            // coming back to this tab: show everything at once, quietly
      root.querySelectorAll('.lt-card').forEach(c => { c.classList.add('reveal'); c.querySelector('.lt-num').textContent = c.dataset.n + (c.dataset.suffix || ''); });
      const fill = root.querySelector('#ltFill'); if (fill){ fill.style.width = model.progress + '%'; root.querySelector('#ltProgressVal').textContent = model.progress + '%'; }
      const chip = root.querySelector('#ltRevChip'); if (chip) chip.classList.add('landed');
    }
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
      const showWeekly = raw.weekly && model.weekly.has && !seenWeek;     // Saturday: one weekly pop-up instead of the daily one
      ltRender(root, me, model, showWeekly || !seen, showWeekly ? 'weekly' : 'daily');
      if (!raw.test){ try { localStorage.setItem(key, '1'); if (showWeekly) localStorage.setItem(wkKey, '1'); } catch (e) { /* private mode: replays each visit, harmless */ } }
    } catch (e){
      console.error('Lab Town failed', e);
      root.innerHTML = '<div class="lt-loading">We could not load your day right now. Please refresh.</div>';
    }
    ltBusy = false;
  }
