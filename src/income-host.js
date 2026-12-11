/* The Income page (ratting income, all income, ISK/hour, ship payback and the PLEX Omega planner) opens over
 * the industry ledger from the "Income" button in the bottom bar. It runs in its own frame and reads the same
 * saved data, which the app fills from your characters' wallet journals.
 */
(function () {
  'use strict';
  let host = null, btn = null;
  function place() {
    const bar = document.getElementById('desk-bar');
    const perm = document.getElementById('desk-perm');
    if (host) { host.style.bottom = (bar ? bar.offsetHeight : 0) + 'px'; host.style.top = (perm ? perm.offsetHeight : 0) + 'px'; }
  }
  function toggle(show) {
    if (show == null) show = !(host && !host.hidden);
    if (show && !host) {
      host = document.createElement('div'); host.id = 'desk-income';
      host.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:50;background:#0a1016';
      const f = document.createElement('iframe'); f.src = 'income.html'; f.title = 'Income';
      f.style.cssText = 'border:0;width:100%;height:100%;display:block';
      host.appendChild(f); document.body.appendChild(host);
    }
    if (host) host.hidden = !show;
    place();
    if (btn) { btn.textContent = show ? '⚒ Industry' : '◈ Income'; btn.title = show ? 'Back to the industry ledger' : 'Ratting income, all income, ISK per hour and ship payback'; btn.setAttribute('aria-pressed', String(show)); }
  }
  function addButton() {
    const bar = document.getElementById('desk-bar'); if (!bar) return false;
    if (bar.querySelector('[data-income]')) return true;
    btn = document.createElement('button'); btn.type = 'button'; btn.dataset.income = '1';
    btn.addEventListener('click', () => toggle());
    bar.insertBefore(btn, bar.children[1] || null);
    toggle(false);
    return true;
  }
  const t = setInterval(() => { if (addButton()) clearInterval(t); }, 400);
  addEventListener('resize', place);
  setInterval(place, 1500);   // the bottom bar and the permission strip can change height
  window.ledgerIncome = { toggle, place };
})();
