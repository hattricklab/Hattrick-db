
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

async function attFetchOpenSession() {
  const { data, error } = await sb
    .from('checkins')
    .select(ATT_SESSION_COLS)
    .eq(attActorCol(), attActor.id)
    .is('check_out', null)
    .order('check_in', { ascending: false })
    .limit(1);

  if (error) return { error };

  return {
    session: data && data.length ? data[0] : null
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

async function attCloseStale() {
  if (!attSession) return { ok: false };

  const ci = new Date(attSession.check_in).getTime();

  const ls = attSession.last_seen
    ? new Date(attSession.last_seen).getTime()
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
    .eq('id', attSession.id);

  if (error) {
    console.error('Could not close previous attendance:', error);
    return { ok: false, error };
  }

  attSession = null;

  return { ok: true };
}

// ---------- Heartbeat: Supabase update every 5 minutes ----------

async function attHeartbeat() {
  if (!attSession) return;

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

  if (mode === 'checkin') {
    cfg = {
      title: 'Check in to start',
      text: `Hello ${name}. You must check in before you can use the app.`,
      p: ['Check In', attGateCheckIn],
      s: ['Log out', attGateLogout]
    };

  } else if (mode === 'stale') {
    cfg = {
      title: "You didn't check out last time",
      text: 'Your previous attendance will be marked as forgot to check out and a fresh check-in will be created.',
      p: ['Mark it & Check In', attGateStale],
      s: ['Log out', attGateLogout]
    };

  } else if (mode === 'notice') {
    cfg = {
      title: 'Session timed out',
      text: `You were logged out at ${attFmtTime(attSession.idle_logout_at)} because of inactivity. You are still checked in since ${attFmtTime(attSession.check_in)}.`,
      p: ['Continue', attGateNotice],
      s: ['Check out now', attGateCheckOut]
    };

  } else if (mode === 'reminder') {
    cfg = {
      title: 'Time to check out?',
      text: `You have been checked in for ${attFmtDur(elapsed)}.`,
      p: ['Check out now', attGateCheckOut],
      s: ['Remind me in 30 min', attGateSnooze]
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

  const showButtons = mode !== 'bye';

  attGatePrimary.style.display = showButtons ? '' : 'none';
  attGateSecondary.style.display = showButtons ? '' : 'none';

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

async function attRunGate(which) {
  const fn = attGateActions[which];

  if (!fn) return;

  const primary = document.getElementById('attGatePrimary');
  const secondary = document.getElementById('attGateSecondary');
  const msg = document.getElementById('attGateMsg');

  if (primary) primary.disabled = true;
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

  if (attGateMode) {
    if (primary) primary.disabled = false;
    if (secondary) secondary.disabled = false;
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

async function attGateCheckIn() {
  const r = await attPunchIn();

  if (!r.ok) {
    const msg = document.getElementById('attGateMsg');
    if (msg) msg.textContent = ATT_SAVE_FAIL;
    return;
  }

  attHideGate();
}

async function attGateStale() {
  const c = await attCloseStale();

  if (!c.ok) {
    const msg = document.getElementById('attGateMsg');
    if (msg) msg.textContent = ATT_SAVE_FAIL;
    return;
  }

  const r = await attPunchIn();

  if (!r.ok) {
    const msg = document.getElementById('attGateMsg');
    if (msg) msg.textContent = ATT_SAVE_FAIL;
    attAfterSessionChange();
    return;
  }

  attHideGate();
}

async function attGateNotice() {
  if (!attSession) return;

  const { error } = await sb
    .from('checkins')
    .update({ idle_logout_at: null })
    .eq('id', attSession.id);

  if (error) {
    const msg = document.getElementById('attGateMsg');
    if (msg) msg.textContent = ATT_SAVE_FAIL;
    return;
  }

  attSession.idle_logout_at = null;
  attHideGate();
}

async function attGateCheckOut() {
  const r = await attPunchOut();

  if (!r.ok) {
    const msg = document.getElementById('attGateMsg');
    if (msg) msg.textContent = ATT_SAVE_FAIL;
  }
}

async function attGateSnooze() {
  attNextReminderAt = Date.now() + ATT_SNOOZE_MS;
  attHideGate();
}

async function attGateRetry() {
  if (attActor) await attInit(attActor);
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

async function attInit(actor) {
  attStop();

  attActor = actor;

  if (actor.kind === 'boss') {
    const wrap = document.getElementById('admClockWrap');

    if (wrap) {
      wrap.style.display = 'none';
    }

    attLoadDashboard();
    attStartDashRefresh();

    return;
  }

  const res = await attFetchOpenSession();

  if (res.error) {
    attShowGate('error', ATT_SAVE_FAIL);
    return;
  }

  attSession = res.session;

  attAfterSessionChange();

  // Employee and Admin both automatically check in.
  if (!attSession) {
    const result = await attPunchIn();

    if (!result.ok) {
      attShowGate('error', ATT_SAVE_FAIL);
    }

    return;
  }

  // Gap is measured from last_seen, not check_in.
  const lastSeen = new Date(
    attSession.last_seen || attSession.check_in
  ).getTime();

  if (!Number.isFinite(lastSeen)) {
    attShowGate('error', ATT_SAVE_FAIL);
    return;
  }

  const gap = Math.max(0, Date.now() - lastSeen);

  // More than 4 hours: close old row and require fresh login.
  if (gap > ATT_LIMIT_MS) {
    const closed = await attCloseStale();

    if (!closed.ok) {
      attShowGate('error', ATT_SAVE_FAIL);
      return;
    }

    attAfterSessionChange();
    await doLogout();

    return;
  }

  // More than 30 minutes and up to 4 hours:
  // close old row and automatically create a new row.
  if (gap > ATT_SNOOZE_MS) {
    const closed = await attCloseStale();

    if (!closed.ok) {
      attShowGate('error', ATT_SAVE_FAIL);
      return;
    }

    attAfterSessionChange();

    const result = await attPunchIn();

    if (!result.ok) {
      attShowGate('error', ATT_SAVE_FAIL);
      return;
    }

    return;
  }

  // 30 minutes or less: continue the existing row.
  if (attSession.idle_logout_at) {
    attShowGate('notice');
  }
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
