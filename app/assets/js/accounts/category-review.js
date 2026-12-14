// ---------- Boss notice: new categories added by staff / admins ----------
  // Everyone can create a category (it counts in the accounts straight away). Only the NAME is
  // "needs review". The boss sees this banner on Accounts until each name is reviewed
  // (P&L > Category settings: Rename, change type, or "Mark OK").
  async function catReviewCheck(){
    const box = document.getElementById('catReviewBanner');
    if (!box || !currentAdmin || !appIsBoss) return;
    const { data, error } = await sb.from('categories')
      .select('kind, name, created_by_name, created_at').eq('needs_review', true)
      .order('created_at', { ascending: false }).limit(50);
    if (error || !data || !data.length){ box.style.display = 'none'; box.innerHTML = ''; return; }
    const shown = data.slice(0, 4).map(c =>
      `<b>${escapeHtml(c.name)}</b>${c.created_by_name ? ' <span style="opacity:.7;">by ' + escapeHtml(c.created_by_name) + '</span>' : ''}`).join(', ');
    box.style.display = 'block';
    box.innerHTML = `<div class="panel" style="border-left:4px solid var(--amber); margin-bottom:14px;">
      <div style="display:flex; gap:12px; align-items:center; flex-wrap:wrap;">
        <div style="flex:1; min-width:220px;">● <b>${data.length} new categor${data.length === 1 ? 'y' : 'ies'}</b> added: ${shown}${data.length > 4 ? ' …' : ''}
          <div class="hint" style="margin-top:4px;">Entries are already counted. Check the name; rename it if it is unclear.</div></div>
        <button class="btn moss btn-sm" id="catReviewGo">Review</button>
      </div></div>`;
    document.getElementById('catReviewGo').addEventListener('click', () => {
      const tabBtn = document.querySelector('#tab-admin-accounts .subtab-btn[data-subtab="admin-pnl"]');
      if (tabBtn) tabBtn.click();
      setTimeout(() => { const p = document.getElementById('pnlCategoryPanel'); if (p) p.scrollIntoView({ behavior: 'smooth' }); }, 700);
    });
  }
  setInterval(() => { if (typeof appIsBoss !== 'undefined' && appIsBoss && currentAdmin) catReviewCheck(); }, 90000);
