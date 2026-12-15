/* Pages that open over the industry ledger from the menu on the left, each in its own frame reading the
 * same saved data:
 *   ◈ Income: ratting income, all income, ISK/hour, mining, ship payback and the PLEX Omega planner
 *   ⛏ Ores:   ore refining values with live mineral and ore prices
 * Only one is open at a time; "Ledger" in the menu goes back.
 */
(function () {
  'use strict';
  const PAGES = { income: { src: 'income.html', title: 'Income' }, ore: { src: 'ore.html', title: 'Ores' } };
  const hosts = {};
  let open = null;
  function place() {
    const bar = document.getElementById('desk-bar');
    const perm = document.getElementById('desk-perm');
    for (const h of Object.values(hosts)) { h.style.bottom = (bar ? bar.offsetHeight : 0) + 'px'; h.style.top = (perm ? perm.offsetHeight : 0) + 'px'; }
    if (window.ledgerNav) window.ledgerNav.place();
  }
  function show(key) {
    if (key && !hosts[key]) {
      const h = document.createElement('div'); h.id = 'desk-' + key;
      h.style.cssText = 'position:fixed;left:var(--nav-w,0px);right:0;top:0;z-index:50;background:#0a1016';
      const f = document.createElement('iframe'); f.src = PAGES[key].src; f.title = PAGES[key].title;
      f.style.cssText = 'border:0;width:100%;height:100%;display:block';
      h.appendChild(f); document.body.appendChild(h); hosts[key] = h;
    }
    open = key || null;
    for (const [k, h] of Object.entries(hosts)) h.hidden = open !== k;
    place();
  }
  // toggles kept for older callers: open the page, or go back to the ledger
  const tog = (key) => (on) => { if (on == null) on = open !== key; if (window.ledgerNav) window.ledgerNav.go(on ? key : 'ledger'); else show(on ? key : null); };
  addEventListener('resize', place);
  setInterval(place, 1500);   // the bottom bar and the permission strip can change height
  window.ledgerPages = { show, open: () => open };
  window.ledgerIncome = { toggle: tog('income'), place };
  window.ledgerOre = { toggle: tog('ore'), place };
})();
