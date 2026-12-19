// ---------- Attendance: Auto check-in, heartbeat, timers and dashboard ----------

const ATT_STALE_MS = 14 * 3600 * 1000;
const ATT_LIMIT_MS = 4 * 3600 * 1000;
const ATT_SNOOZE_MS = 30 * 60 * 1000;
const ATT_HEARTBEAT_MS = 5 * 60 * 1000;
const ATT_OFFLINE_MS = 10 * 60 * 1000;
const ATT_DASH_REFRESH_MS = 60 * 1000;
const ATT_CLOCK_REFRESH_MS = 1000;

let attActor = null;
let attSession = null;
let attGateMode = null;
let attGateActions = { primary: null, secondary: null };
let attNextReminderAt = 0;

// Resume / session-start state
const ATT_RESUME_KEY = 'attResumePending';   // sessionStorage: a refresh on the Resume screen shows Resume again
let attOpts = {};              // { source: 'login' | 'restore' } of the current attendance run
let attPendingRow = null;      // open row waiting for the user to press RESUME (not counted/heartbeated yet)
let attAwaitingResume = false;
let attSettleFn = null;        // resolves the promise returned by attInit
let attRunId = 0;

let attHeartbeatHandle = null;
let attWatchHandle = null;
let attDashHandle = null;
let attClockHandle = null;

const ATT_SESSION_COLS = 'id, check_in, last_seen, idle_logout_at';
const ATT_SAVE_FAIL = 'Could not save. Check your connection and try again.';

// ---------- Formatting ----------

function attFmtTime(v) {
  return new Date(v).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit'
  });
}

function attFmtDateTime(v) {
  const d = new Date(v);
  return formatDMY(d) + ' ' + attFmtTime(d);
}

function attFmtDur(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function attActorCol() {
  return attActor.kind === 'admin' ? 'admin_id' : 'employee_id';
}

// ---------- Database operations ----------

// All open rows of this person, newest first. Normally there is one; older extras are cleaned up by attRun.
async function attFetchOpenSession() {
  const { data, error } = await sb
    .from('checkins')
    .select(ATT_SESSION_COLS)
    .eq(attActorCol(), attActor.id)
    .is('check_out', null)
    .order('check_in', { ascending: false })
    .limit(20);

  if (error) return { error };

  const rows = data || [];

  return {
    session: rows.length ? rows[0] : null,
    extras: rows.slice(1)
  };
}

async function attPunchIn() {
  if (!attActor) return { ok: false };

  const nowIso = new Date().toISOString();

  const row = {
    actor_name: attActor.name,
    check_in: nowIso,
    last_seen: nowIso
  };

  row[attActorCol()] = attActor.id;

  const { data, error } = await sb
    .from('checkins')
    .insert(row)
    .select(ATT_SESSION_COLS)
    .single();

  if (error && error.code === '23505') {
    // Another tab/device just created the open row (one open row per person is enforced by the database).
    const again = await attFetchOpenSession();

    if (again.session) {
      attSession = again.session;
      attAfterSessionChange();
      return { ok: true, existing: true };
    }
  }

  if (error || !data) {
    console.error('Attendance check-in failed:', error);
    return { ok: false, error };
  }

  attSession = data;
  attAfterSessionChange();

  return { ok: true };
}

async function attPunchOut() {
  if (!attSession) return { ok: false };

  const out = new Date();

  const durationSec = Math.round(
    (out.getTime() - new Date(attSession.check_in).getTime()) / 1000
  );

  const { error } = await sb
    .from('checkins')
    .update({
      check_out: out.toISOString(),
      duration_seconds: durationSec,
      last_seen: out.toISOString(),
      idle_logout_at: null
    })
    .eq('id', attSession.id);

  if (error) {
    console.error('Attendance check-out failed:', error);
    return { ok: false, error };
  }

  attSession = null;
  attAfterSessionChange();
  attLogoutAfterCheckout();

  return { ok: true };
}

// ---------- Checkout ----------

function attLogoutAfterCheckout() {
  if (
    !attActor ||
    (attActor.kind !== 'employee' && attActor.kind !== 'admin')
  ) {
    return;
  }

  attShowGate('bye');

  setTimeout(() => {
    doLogout();
  }, 1500);
}

// ---------- Close previous attendance ----------

// Closes any open row as "forgot to check out": check_out = its last recorded last_seen.
async function attCloseRow(row) {
  if (!row) return { ok: false };

  const ci = new Date(row.check_in).getTime();

  const ls = row.last_seen
    ? new Date(row.last_seen).getTime()
    : 0;

  const closeAt = new Date(ls > ci ? ls : ci);

  const durationSec = Math.round(
    (closeAt.getTime() - ci) / 1000
  );

  const { error } = await sb
    .from('checkins')
    .update({
      check_out: closeAt.toISOString(),
      duration_seconds: durationSec,
      forgot_checkout: true,
      idle_logout_at: null
    })
    .eq('id', row.id);

  if (error) {
    console.error('Could not close previous attendance:', error);
    return { ok: false, error };
  }

  return { ok: true };
}

async function attCloseStale() {
  if (!attSession) return { ok: false };

  const r = await attCloseRow(attSession);

  if (r.ok) attSession = null;

  return r;
}

// ---------- Heartbeat: Supabase update every 5 minutes ----------

async function attHeartbeat() {
  // No heartbeat while the Resume screen is waiting: last_seen must keep the real last activity time.
  if (!attSession || attAwaitingResume) return;

  try {
    const { error } = await sb
      .from('checkins')
      .update({
        last_seen: new Date().toISOString()
      })
      .eq('id', attSession.id);

    if (error) {
      console.error('Attendance heartbeat failed:', error);
    }
  } catch (e) {
    console.error('Attendance heartbeat error:', e);
  }
}

async function attMarkIdleLogout() {
  if (!attSession) return;

  try {
    await sb
      .from('checkins')
      .update({
        idle_logout_at: new Date().toISOString()
      })
      .eq('id', attSession.id);
  } catch (e) {
    console.error('Could not mark idle logout:', e);
  }
}

// ---------- Attendance gate ----------

function attShowGate(mode, extra) {
  const attGate = document.getElementById('attGate');
  const attGateTitle = document.getElementById('attGateTitle');
  const attGateText = document.getElementById('attGateText');
  const attGatePrimary = document.getElementById('attGatePrimary');
  const attGateSecondary = document.getElementById('attGateSecondary');
  const attGateMsg = document.getElementById('attGateMsg');

  if (
    !attGate ||
    !attGateTitle ||
    !attGateText ||
    !attGatePrimary ||
    !attGateSecondary ||
    !attGateMsg
  ) {
    console.error('Attendance gate elements are missing.');
    return;
  }

  attGateMode = mode;

  const name = attActor ? attActor.name : '';
  const elapsed = attSession
    ? Date.now() - new Date(attSession.check_in).getTime()
    : 0;

  let cfg;

  if (mode === 'resume') {
    cfg = {
      title: '',
      text: '',
      p: ['RESUME', attGateResume],
      s: ['', null]
    };

  } else if (mode === 'bye') {
    cfg = {
      title: 'Checked out',
      text: `Thanks ${name}. You are checked out. Logging you out now...`,
      p: ['', null],
      s: ['', null]
    };

  } else {
    cfg = {
      title: "Couldn't load attendance",
      text: extra || 'Check your internet connection and try again.',
      p: ['Retry', attGateRetry],
      s: ['Log out', attGateLogout]
    };
  }

  attGateTitle.textContent = cfg.title;
  attGateText.textContent = cfg.text;

  attGatePrimary.textContent = cfg.p[0];
  attGateSecondary.textContent = cfg.s[0];

  attGateActions = {
    primary: cfg.p[1],
    secondary: cfg.s[1]
  };

  attGateMsg.textContent = '';

  attGatePrimary.disabled = false;
  attGateSecondary.disabled = false;

  const showButtons = mode !== 'bye' && mode !== 'resume';

  attGatePrimary.style.display = mode === 'bye' ? 'none' : '';
  attGateSecondary.style.display = showButtons ? '' : 'none';

  // Resume screen: one large RESUME button, nothing else.
  const box = attGate.querySelector('.att-box');
  if (box) box.classList.toggle('att-box-resume', mode === 'resume');
  attGate.setAttribute('aria-label', mode === 'resume' ? 'Resume your session' : '');
  if (mode === 'resume') {
    attGatePrimary.setAttribute('aria-label', 'Resume');
    attGateSecondary.style.display = 'none';
  }

  attGate.style.display = 'flex';
}

function attHideGate() {
  const previousMode = attGateMode;

  attGateMode = null;
  attGateActions = { primary: null, secondary: null };

  const attGate = document.getElementById('attGate');

  if (attGate) {
    attGate.style.display = 'none';
  }

  if (
    previousMode &&
    typeof taskOnGateClosed === 'function'
  ) {
    taskOnGateClosed(previousMode);
  }
}

let attGateBusy = false;

async function attRunGate(which) {
  const fn = attGateActions[which];

  if (!fn) return;

  const primary = document.getElementById('attGatePrimary');
  const secondary = document.getElementById('attGateSecondary');
  const msg = document.getElementById('attGateMsg');

  if (attGateBusy) return;      // ignore repeated clicks while a database call is running
  attGateBusy = true;

  if (primary) { primary.disabled = true; primary.classList.add('att-loading'); }
  if (secondary) secondary.disabled = true;
  if (msg) msg.textContent = '';

  try {
    await fn();
  } catch (e) {
    console.error('Attendance gate action failed:', e);
    if (msg) {
      msg.textContent = 'Something went wrong. Please try again.';
    }
  }

  attGateBusy = false;

  if (primary) primary.classList.remove('att-loading');

  if (attGateMode) {
    if (primary) primary.disabled = false;
    if (secondary && attGateMode !== 'resume') secondary.disabled = false;
  }
}

// Attach gate buttons once.
const attGatePrimaryButton = document.getElementById('attGatePrimary');
const attGateSecondaryButton = document.getElementById('attGateSecondary');

if (attGatePrimaryButton) {
  attGatePrimaryButton.addEventListener('click', () => {
    attRunGate('primary');
  });
}

if (attGateSecondaryButton) {
  attGateSecondaryButton.addEventListener('click', () => {
    attRunGate('secondary');
  });
}

// ---------- Gate actions ----------

// RESUME: continue the SAME open row. Only last_seen (and the idle-logout flag) change.
async function attGateResume() {
  const row = attPendingRow;
  const msg = document.getElementById('attGateMsg');

  if (!row) return;

  const { data, error } = await sb
    .from('checkins')
    .update({
      last_seen: new Date().toISOString(),
      idle_logout_at: null
    })
    .eq('id', row.id)
    .is('check_out', null)
    .select(ATT_SESSION_COLS)
    .maybeSingle();

  if (error) {
    console.error('Resume failed:', error);
    if (msg) msg.textContent = ATT_SAVE_FAIL;
    return;                       // stay on the Resume screen
  }

  if (!data) {
    // The row was closed elsewhere in the meantime: decide again from the database.
    await attRun(attActor, attOpts);
    return;
  }

  attPendingRow = null;
  attAwaitingResume = false;
  attClearResumePending();

  attSession = data;
  attHideGate();
  attAfterSessionChange();       // counter + heartbeat continue from the original check_in
  attSettle(true);
}

async function attGateRetry() {
  if (attActor) await attRun(attActor, attOpts);
}

async function attGateLogout() {
  await doLogout();
}

// ---------- Admin timer: UI-only, no Supabase request per second ----------

function attRenderAdminWidget() {
  const timer = document.getElementById('admTimer');
  const statusTag = document.getElementById('admStatusTag');
  const statusText = document.getElementById('admStatusText');
  const punchBtn = document.getElementById('admPunchBtn');

  if (!timer || !statusTag || !statusText || !punchBtn) {
    return;
  }

  if (attSession) {
    const elapsed =
      Date.now() - new Date(attSession.check_in).getTime();

    timer.textContent = formatElapsed(elapsed);
    timer.classList.remove('idle');

    statusTag.classList.add('active');
    statusText.textContent = 'On shift';

    punchBtn.textContent = 'Check Out';
    punchBtn.className = 'punch-btn out';

  } else {
    timer.textContent = '00:00:00';
    timer.classList.add('idle');

    statusTag.classList.remove('active');
    statusText.textContent = 'Off shift';

    punchBtn.textContent = 'Check In';
    punchBtn.className = 'punch-btn in';
  }
}

function attStartAdminClock() {
  if (attClockHandle) {
    clearInterval(attClockHandle);
    attClockHandle = null;
  }

  attRenderAdminWidget();

  if (!attActor || attActor.kind !== 'admin' || !attSession) {
    return;
  }

  attClockHandle = setInterval(() => {
    if (
      attActor &&
      attActor.kind === 'admin' &&
      attSession
    ) {
      attRenderAdminWidget();
    } else {
      clearInterval(attClockHandle);
      attClockHandle = null;
      attRenderAdminWidget();
    }
  }, ATT_CLOCK_REFRESH_MS);
}

// ---------- Admin manual Check In / Check Out ----------

function attAttachAdminPunchButton() {
  const punchBtn = document.getElementById('admPunchBtn');

  if (!punchBtn || punchBtn.dataset.attendanceBound === 'true') {
    return;
  }

  punchBtn.dataset.attendanceBound = 'true';

  punchBtn.addEventListener('click', async () => {
    punchBtn.disabled = true;

    try {
      if (!attSession) {
        const result = await attPunchIn();

        if (!result.ok) {
          alert(ATT_SAVE_FAIL);
        }
      } else {
        const result = await attPunchOut();

        if (!result.ok) {
          alert(ATT_SAVE_FAIL);
        }
      }
    } catch (e) {
      console.error('Admin attendance button error:', e);
      alert(ATT_SAVE_FAIL);
    }

    punchBtn.disabled = false;
  });
}

// ---------- Session lifecycle ----------

function attAfterSessionChange() {
  if (attActor && attActor.kind === 'employee') {
    openSession = attSession;

    try {
      renderTimer();
    } catch (e) {
      // Employee screen may not be ready.
    }
  }

  if (attActor && attActor.kind === 'admin') {
    attAttachAdminPunchButton();
    attStartAdminClock();
    attLoadDashboard();
  }

  if (attHeartbeatHandle) {
    clearInterval(attHeartbeatHandle);
    attHeartbeatHandle = null;
  }

  if (attSession) {
    attHeartbeatHandle = setInterval(
      attHeartbeat,
      ATT_HEARTBEAT_MS
    );
  }

  attNextReminderAt = 0;
}

// Checkout reminder is intentionally disabled.
function attWatchTick() {
  return;
}

// ---------- Main attendance initialization ----------

function attReadResumePending() {
  try { return sessionStorage.getItem(ATT_RESUME_KEY) === '1'; } catch (e) { return false; }
}

function attClearResumePending() {
  try { sessionStorage.removeItem(ATT_RESUME_KEY); } catch (e) { /* ignore */ }
}

function attSettle(ok) {
  const fn = attSettleFn;
  attSettleFn = null;
  if (fn) fn(ok);
}

// Returns a promise that resolves when attendance is settled and the portal may open:
//   true  = attendance running (auto check-in, Resume pressed, or silent continue after refresh)
//   false = the user is being logged out (stale session after a refresh)
// opts.source: 'login' (just typed the password) or 'restore' (browser refresh restored the session).
function attInit(actor, opts) {
  return new Promise(resolve => {
    if (attSettleFn) attSettleFn(false);
    attSettleFn = resolve;
    attRun(actor, opts || {});
  });
}

// Updates last_seen of a row the user is already working in (refresh restore). Never blocks.
async function attTouch(row) {
  try {
    const { data, error } = await sb
      .from('checkins')
      .update({ last_seen: new Date().toISOString(), idle_logout_at: null })
      .eq('id', row.id)
      .is('check_out', null)
      .select(ATT_SESSION_COLS)
      .maybeSingle();

    if (error) return { row };               // keep working on the row we have
    if (!data) return { closed: true };      // somebody closed it
    return { row: data };
  } catch (e) {
    return { row };
  }
}

async function attRun(actor, opts) {
  const resumePending = attReadResumePending();

  attStop();

  attActor = actor;
  attOpts = opts || {};

  const runId = ++attRunId;
  const superseded = () => runId !== attRunId || attActor !== actor;
  const fail = () => attShowGate('error', ATT_SAVE_FAIL);

  // A refresh while the Resume screen was showing is still "just logged in".
  const fromLogin = attOpts.source === 'login' || resumePending;

  // Boss: no attendance row, no counter, no heartbeat, no Resume.
  if (actor.kind === 'boss') {
    const wrap = document.getElementById('admClockWrap');

    if (wrap) {
      wrap.style.display = 'none';
    }

    attLoadDashboard();
    attStartDashRefresh();
    attSettle(true);

    return;
  }

  const res = await attFetchOpenSession();

  if (superseded()) return;

  if (res.error) {
    fail();
    return;
  }

  // Never leave an older open row behind (only the newest one is the real session).
  for (const extra of res.extras) {
    const c = await attCloseRow(extra);

    if (superseded()) return;

    if (!c.ok) {
      fail();
      return;
    }
  }

  let row = res.session;

  // No open row: automatic check-in. The portal opens only after the insert succeeded.
  const punchInAndSettle = async () => {
    const r = await attPunchIn();

    if (superseded()) return;

    if (!r.ok) {
      fail();
      return;
    }

    attSettle(true);
  };

  if (!row) {
    await punchInAndSettle();
    return;
  }

  // Gap is measured from last_seen, not check_in.
  const lastSeen = new Date(row.last_seen || row.check_in).getTime();

  if (!Number.isFinite(lastSeen)) {
    fail();
    return;
  }

  const gap = Math.max(0, Date.now() - lastSeen);

  // Case A: 30 minutes or less.
  if (gap <= ATT_SNOOZE_MS) {
    if (fromLogin) {
      // Resume screen. Nothing is counted or heartbeated until RESUME is pressed.
      attPendingRow = row;
      attAwaitingResume = true;

      try { sessionStorage.setItem(ATT_RESUME_KEY, '1'); } catch (e) { /* ignore */ }

      attShowGate('resume');
      return;
    }

    // Browser refresh inside the portal: silently continue the same row.
    const t = await attTouch(row);

    if (superseded()) return;

    if (t.closed) {
      await punchInAndSettle();
      return;
    }

    attSession = t.row;
    attAfterSessionChange();
    attSettle(true);
    return;
  }

  // Case B and C: close the previous row first (check_out = its last_seen, forgot_checkout = true).
  const closed = await attCloseRow(row);

  if (superseded()) return;

  if (!closed.ok) {
    fail();                     // never create a new row while the old one is still open
    return;
  }

  attSession = null;
  attAfterSessionChange();

  // Case C after a refresh (more than 4 hours): the old session is not trusted, fresh credentials needed.
  if (gap > ATT_LIMIT_MS && !fromLogin) {
    attSettle(false);
    await doLogout();
    return;
  }

  // Case B (and Case C right after typing the password): new row, portal opens directly.
  await punchInAndSettle();
}

// ---------- Dashboard refresh ----------

function attStartDashRefresh() {
  if (attDashHandle) {
    clearInterval(attDashHandle);
    attDashHandle = null;
  }

  attDashHandle = setInterval(() => {
    const panel = document.getElementById('tab-admin-dashboard');

    if (panel && panel.classList.contains('active')) {
      attLoadDashboard();
    }
  }, ATT_DASH_REFRESH_MS);
}

// ---------- Stop all attendance timers ----------

function attStop() {
  [
    attHeartbeatHandle,
    attWatchHandle,
    attDashHandle,
    attClockHandle
  ].forEach(h => {
    if (h) clearInterval(h);
  });

  attHeartbeatHandle = null;
  attWatchHandle = null;
  attDashHandle = null;
  attClockHandle = null;

  attPendingRow = null;
  attAwaitingResume = false;
  attClearResumePending();

  attHideGate();

  attActor = null;
  attSession = null;
}

// When user returns to the tab, send a heartbeat.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    attHeartbeat();
  }
});

// ---------- Admin dashboard: leave information ----------

async function attLeaveLine() {
  try {
    const { data, error } = await sb.rpc('leave_today');

    if (error || !data || !data.length) {
      return '';
    }

    const part = p =>
      p === 'half_am'
        ? 'morning off'
        : (p === 'half_pm' ? 'afternoon off' : 'on leave');

    return `
      <div class="att-leave-line">
        On leave today:
        ${data.map(l =>
          escapeHtml(l.employee_name) + ' (' + part(l.day_part) + ')'
        ).join(', ')}
      </div>
    `;

  } catch (e) {
    return '';
  }
}

// ---------- Admin dashboard: on shift now ----------

async function attLoadDashboard() {
  const body = document.getElementById('attDashBody');

  if (!body) return;

  const { data, error } = await sb
    .from('checkins')
    .select(
      'id, check_in, last_seen, idle_logout_at, actor_name, employee_id, admin_id, employees(name, username)'
    )
    .is('check_out', null)
    .order('check_in', { ascending: true });

  if (error) {
    body.innerHTML =
      '<div class="empty">Could not load attendance.</div>';
    return;
  }

  const leaveHtml = await attLeaveLine();

  if (!data || data.length === 0) {
    body.innerHTML =
      '<div class="empty">Nobody is checked in right now.</div>' +
      leaveHtml;
    return;
  }

  const now = Date.now();

  const rows = data.map(r => {
    const emp = r.employees || {};

    const name =
      r.actor_name ||
      emp.name ||
      emp.username ||
      'Unknown';

    const elapsed =
      now - new Date(r.check_in).getTime();

    const lastSeen =
      new Date(r.last_seen || r.check_in).getTime();

    const offline =
      now - lastSeen > ATT_OFFLINE_MS;

    let level = 'ok';
    let badge = 'Active';

    if (elapsed > ATT_STALE_MS) {
      level = 'red';
      badge =
        `Forgot to check out? (since ${attFmtDateTime(r.check_in)})`;

    } else if (elapsed >= ATT_LIMIT_MS) {
      level = 'red';
      badge = 'Not checked out (4h+)';

    } else if (offline) {
      level = 'amber';
      badge = 'Offline';
    }

    const notes = [];

    if (offline) {
      notes.push(`Last seen ${attFmtTime(lastSeen)}`);
    }

    if (r.idle_logout_at) {
      notes.push(`Idle logout at ${attFmtTime(r.idle_logout_at)}`);
    }

    return {
      name,
      kind: r.admin_id ? 'Admin' : 'Employee',
      checkedIn: attFmtTime(r.check_in),
      hours: attFmtDur(elapsed),
      level,
      badge,
      notes: notes.join(' · '),
      rank: level === 'red' ? 0 : (level === 'amber' ? 1 : 2)
    };

  }).sort((a, b) => a.rank - b.rank);

  body.innerHTML = leaveHtml + rows.map(r => `
    <div class="att-row">
      <div>
        <div class="att-name">
          ${escapeHtml(r.name)}
          <span class="att-kind">${r.kind}</span>
        </div>

        <div class="att-sub">
          In at ${r.checkedIn} · ${r.hours}
          ${r.notes ? ' · ' + escapeHtml(r.notes) : ''}
        </div>
      </div>

      <span class="att-badge ${r.level}">
        ${escapeHtml(r.badge)}
      </span>
    </div>
  `).join('');
}

// ---------- Dashboard refresh button ----------

const attDashRefreshBtn =
  document.getElementById('attDashRefresh');

if (attDashRefreshBtn) {
  attDashRefreshBtn.addEventListener(
    'click',
    attLoadDashboard
  );
}
