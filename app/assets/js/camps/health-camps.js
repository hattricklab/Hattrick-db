// ---------- Health Camps (admin / boss) ----------
  // Each camp is saved in Supabase (health_camps). The people on the camp, and whoever enters it,
  // get a "Health camps" achievement on their Lab Town dashboard the next day.
  // Needs sql/step10_lab_town.sql.

  async function campsStaffChoices(){
    const me = acctActor();
    const list = [];
    const seen = new Set();
    const add = (type, id, name) => { const k = type + '|' + id; if (!id || seen.has(k)) return; seen.add(k); list.push({ type, id: String(id), name: name || '' }); };
    const emp = await sb.from('employees').select('id, name, username, active').limit(500);
    (emp.data || []).filter(e => e.active !== false).forEach(e => add('employee', e.id, e.name || e.username));
    if (appIsBoss){
      const adm = await sb.rpc('boss_list_users');
      (adm.data || []).filter(u => u.kind === 'admin' && u.active !== false).forEach(u => add('admin', u.id, u.name || u.username));
    }
    if (me.created_by_id) add('admin', me.created_by_id, me.created_by_name);   // yourself (an admin is always in the list)
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function campsLoad(){
    const box = document.getElementById('campStaffBox');
    const body = document.getElementById('campTableBody');
    if (!box || !body) return;
    const staff = await campsStaffChoices();
    const checked = new Set([...box.querySelectorAll('input:checked')].map(i => i.value));
    box.innerHTML = staff.map(s => `<label style="display:inline-flex; align-items:center; gap:6px; margin:4px 14px 4px 0; font-size:13px;">
      <input type="checkbox" value="${escapeHtml(s.type + '|' + s.id)}" data-name="${escapeHtml(s.name)}" ${checked.has(s.type + '|' + s.id) ? 'checked' : ''}> ${escapeHtml(s.name || '(no name)')}</label>`).join('')
      || '<span class="cust-meta">No staff found.</span>';

    const { data, error } = await sb.from('health_camps').select('*').order('camp_date', { ascending: false }).limit(60);
    if (error){ body.innerHTML = `<tr><td colspan="6" class="empty">Could not load camps: ${escapeHtml(error.message)}. Run step10_lab_town.sql first.</td></tr>`; return; }
    body.innerHTML = (data || []).map(c => `<tr>
      <td>${escapeHtml(String(c.camp_date).slice(0, 10))}</td><td>${escapeHtml(c.location)}</td>
      <td>${c.reports_sent ?? 0}</td><td>${c.people_attended ?? '—'}</td>
      <td class="cust-meta">${escapeHtml((Array.isArray(c.staff) ? c.staff : []).map(s => s.name).join(', ') || '—')}${c.notes ? '<br>' + escapeHtml(c.notes) : ''}</td>
      <td><button class="emp-del camp-del-btn" data-id="${c.id}" data-label="${escapeHtml(c.location)}" style="color:var(--red);">Remove</button></td></tr>`).join('')
      || '<tr><td colspan="6" class="empty">No camps recorded yet.</td></tr>';
    body.querySelectorAll('.camp-del-btn').forEach(b => b.addEventListener('click', () => {
      showConfirm(`Remove the camp at "${b.dataset.label}"? This cannot be undone.`, async () => {
        await sb.from('health_camps').delete().eq('id', b.dataset.id);
        await campsLoad();
      }, 'Remove');
    }));
  }

  document.getElementById('campSaveBtn').addEventListener('click', async () => {
    const msgEl = document.getElementById('campMsg'), btn = document.getElementById('campSaveBtn');
    const date = document.getElementById('campDate').value;
    const location = document.getElementById('campLocation').value.trim();
    const reports = parseInt(document.getElementById('campReports').value, 10);
    const attendedRaw = document.getElementById('campAttended').value;
    if (!date || !location){ showMsg(msgEl, 'Camp date and location are required.', 'err'); return; }
    if (isNaN(reports) || reports < 0){ showMsg(msgEl, 'Enter how many people reports were sent to (0 if none).', 'err'); return; }
    const staff = [...document.querySelectorAll('#campStaffBox input:checked')].map(i => {
      const [type, id] = i.value.split('|'); return { type, id, name: i.dataset.name };
    });
    btn.disabled = true;
    const { error } = await sb.from('health_camps').insert({
      camp_date: date, location, reports_sent: reports,
      people_attended: attendedRaw === '' ? null : parseInt(attendedRaw, 10),
      notes: document.getElementById('campNotes').value.trim() || null,
      staff, ...acctActor()
    });
    btn.disabled = false;
    if (error){ showMsg(msgEl, 'Could not save: ' + error.message, 'err'); return; }
    showMsg(msgEl, 'Camp saved. Thank you!', 'ok');
    ['campLocation', 'campReports', 'campAttended', 'campNotes'].forEach(id => { document.getElementById(id).value = ''; });
    document.querySelectorAll('#campStaffBox input:checked').forEach(i => { i.checked = false; });
    await campsLoad();
  });
