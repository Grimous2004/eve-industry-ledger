/* Pages that open over the industry ledger from buttons in the bottom bar, each in its own frame reading the
 * same saved data:
 *   ◈ Income: ratting income, all income, ISK/hour, mining, ship payback and the PLEX Omega planner
 *   ⛏ Ores:   ore refining values with live mineral and ore prices
 * Only one is open at a time; its button turns into "⚒ Industry" to go back.
 */
(function () {
  'use strict';
  const PAGES = {
    income: { src: 'income.html', label: '◈ Income', title: 'Ratting income, all income, ISK per hour, mining and ship payback' },
    ore: { src: 'ore.html', label: '⛏ Ores', title: 'Ore refining values with live mineral and ore prices' },
  };
  const hosts = {}, btns = {};
  let open = null;
  function place() {
    const bar = document.getElementById('desk-bar');
    const perm = document.getElementById('desk-perm');
    for (const h of Object.values(hosts)) { h.style.bottom = (bar ? bar.offsetHeight : 0) + 'px'; h.style.top = (perm ? perm.offsetHeight : 0) + 'px'; }
  }
  function show(key, on) {
    if (on == null) on = open !== key;
    if (on && !hosts[key]) {
      const h = document.createElement('div'); h.id = 'desk-' + key;
      h.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:50;background:#0a1016';
      const f = document.createElement('iframe'); f.src = PAGES[key].src; f.title = PAGES[key].label.slice(2);
      f.style.cssText = 'border:0;width:100%;height:100%;display:block';
      h.appendChild(f); document.body.appendChild(h); hosts[key] = h;
    }
    open = on ? key : (open === key ? null : open);
    for (const [k, h] of Object.entries(hosts)) h.hidden = open !== k;
    for (const [k, b] of Object.entries(btns)) {
      const me = open === k;
      b.textContent = me ? '⚒ Industry' : PAGES[k].label;
      b.title = me ? 'Back to the industry ledger' : PAGES[k].title;
      b.setAttribute('aria-pressed', String(me));
    }
    place();
  }
  function addButtons() {
    const bar = document.getElementById('desk-bar'); if (!bar) return false;
    let at = bar.children[1] || null;
    for (const key of Object.keys(PAGES)) {
      if (bar.querySelector('[data-page="' + key + '"]')) continue;
      const b = document.createElement('button'); b.type = 'button'; b.dataset.page = key;
      if (key === 'income') b.dataset.income = '1';   // the guide points at this button
      b.addEventListener('click', () => show(key));
      bar.insertBefore(b, at); at = b.nextSibling; btns[key] = b;
    }
    show(Object.keys(PAGES)[0], false);
    return true;
  }
  const t = setInterval(() => { if (addButtons()) clearInterval(t); }, 400);
  addEventListener('resize', place);
  setInterval(place, 1500);   // the bottom bar and the permission strip can change height
  window.ledgerIncome = { toggle: (on) => show('income', on), place };
  window.ledgerOre = { toggle: (on) => show('ore', on), place };
})();
