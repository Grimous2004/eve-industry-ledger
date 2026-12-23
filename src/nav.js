/* The menu down the left side of the window: the app's pages (Ledger, Income, Ores) and the things you do
 * often (Sync, Markets, Add character). The Ledger's project list sits right beside it.
 * Characters, the update-permissions button, the sync status, backups, the look and the theme stay in the
 * bottom bar.
 */
(function () {
  'use strict';
  const W = 168;   // menu width in px
  let nav = null, page = 'ledger', st = { busy: false, chars: 0 };

  function css() {
    const s = document.createElement('style');
    s.textContent =
      ':root{--nav-w:' + W + 'px}body{padding-left:var(--nav-w)!important}' +
      '#desk-nav{position:fixed;left:0;top:0;bottom:0;width:var(--nav-w);z-index:55;display:flex;flex-direction:column;gap:2px;padding:14px 10px;' +
        'background:var(--panel,#131b23);border-right:1px solid var(--line,#25313c);color:var(--fg,#dde5ec);font:14px/1.3 var(--body,system-ui,sans-serif);overflow-y:auto}' +
      'html.skin-on #desk-nav{background:rgb(var(--f-panel) / .94);border-right-color:rgb(var(--f-accent) / .35);backdrop-filter:blur(6px)}' +
      '#desk-nav .nv-brand{font:700 13px var(--display,system-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--accent,#5fb4d9);padding:2px 8px 12px;line-height:1.25}' +
      '#desk-nav .nv-brand small{display:block;font:500 11px var(--mono,monospace);letter-spacing:0;text-transform:none;color:var(--muted,#8696a6);margin-top:3px}' +
      '#desk-nav .nv-gh{font:600 10px var(--display,system-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--muted,#8696a6);padding:14px 8px 4px}' +
      '#desk-nav button{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:0;border-left:3px solid transparent;border-radius:6px;background:none;color:inherit;' +
        'font:600 14px var(--body,system-ui,sans-serif);padding:9px 10px;cursor:pointer;white-space:nowrap}' +
      '#desk-nav button .ic{width:18px;text-align:center;flex:none;opacity:.85}' +
      '#desk-nav button:hover{background:var(--panel2,#1b252e)}' +
      '#desk-nav button[aria-current="page"]{background:color-mix(in srgb,var(--accent,#5fb4d9) 18%,transparent);border-left-color:var(--accent,#5fb4d9);color:var(--accent,#5fb4d9)}' +
      '#desk-nav button:disabled{opacity:.6;cursor:wait}' +
      '#desk-nav button.nv-sub{font-weight:500;font-size:13px;padding:6px 10px 6px 38px;color:var(--muted,#8696a6)}#desk-nav button.nv-sub:hover{color:var(--fg,#dde5ec)}' +
      '#desk-nav .nv-sp{flex:1}' +
      '#desk-nav button:focus-visible{outline:2px solid var(--accent,#5fb4d9);outline-offset:-2px}' +
      /* the page itself now uses the full width beside the menu */
      '#app.wrap,#app.wrap.has-side{max-width:none;padding-inline:14px 20px}' +
      '#desk-bar{left:var(--nav-w)!important}#desk-mk{right:12px}';
    document.head.appendChild(s);
  }

  const items = () => [
    ['page', 'ledger', '⚒', 'Ledger', 'Your projects and everything to build them'],
    ['sub', 'projects', '', 'Projects', 'Show or hide your project list'],
    ['sub', 'look', '', 'Take a look', 'Look at something to build without making it a project'],
    ['page', 'make', '✚', 'What can I make', 'What you can build now, and ships, modules, ammo and charges nobody sells'],
    ['page', 'orders', '⇅', 'Market stock', 'Your sell orders at HY-RWO, how long they last and what to make more of'],
    ['page', 'fits', '☰', 'Fits', 'Your saved ship fits'],
    ['page', 'picks', '◆', 'Alliance Stock', 'What the alliance is buying on contract'],
    ['page', 'fac', '⌂', 'Structures', 'Your structures, their bonuses and tax'],
    ['page', 'sync', '⇄', 'Hangar sync', 'What’s in your hangars, and pasting a hangar by hand'],
    ['page', 'income', '◈', 'Income', 'Ratting income, all income, ISK per hour, mining and ship payback'],
    ['page', 'ore', '⛏', 'Ores', 'Ore refining values with live mineral and ore prices'],
    ['gh', 'Characters'],
    ['eve', 'sync', '↻', st.busy ? 'Syncing…' : 'Sync', 'Stock, jobs, blueprints, skills, market prices and job cost indices, all now'],
    ['eve', 'markets', '⚖', 'Markets', 'Pick the station or structure markets you buy and sell at'],
    ['eve', 'add', '+', 'Add character', 'Log in an EVE character'],
  ];

  function render() {
    if (!nav) return;
    nav.innerHTML = `<div class="nv-brand">EVE Industry Ledger<small>${document.getElementById('desk-ver') ? document.getElementById('desk-ver').textContent : ''}</small></div>` +
      items().map((x) => {
        if (x[0] === 'gh') return `<div class="nv-gh">${x[1]}</div>`;
        if (x[0] === 'sub') return page === 'ledger' ? `<button type="button" class="nv-sub" data-nav="${x[1]}" title="${x[4]}">${x[3]}</button>` : '';
        if (x[0] === 'eve') {
          if (x[1] === 'sync' && !st.chars) return '';
          return `<button type="button" data-eve="${x[1]}" title="${x[4]}"${x[1] === 'sync' && st.busy ? ' disabled' : ''}><span class="ic" aria-hidden="true">${x[2]}</span>${x[3]}</button>`;
        }
        const extra = x[1] === 'income' ? ' data-income="1"' : '';
        return `<button type="button" data-page="${x[1]}"${extra} title="${x[4]}" aria-current="${page === x[1] ? 'page' : 'false'}"><span class="ic" aria-hidden="true">${x[2]}</span>${x[3]}</button>`;
      }).join('');
  }

  const OVER = { income: 1, ore: 1 };   // pages that open over the ledger; the rest are ledger pages
  function go(p) {
    page = p;
    if (window.ledgerPages) window.ledgerPages.show(OVER[p] ? p : null);
    if (!OVER[p] && window.ledgerTab) window.ledgerTab(p === 'ledger' ? null : p);
    render();
  }
  // the ledger tells the menu which of its pages is showing (a project, or What can I make, Fits…)
  function sync(p) { if (OVER[page] || p === page) return; page = p; render(); }

  function onClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    const eve = window.ledgerEve;
    if (b.dataset.page) go(b.dataset.page);
    else if (b.dataset.nav === 'projects') { if (page !== 'ledger') go('ledger'); const t = document.querySelector('[data-act="side-toggle"]'); if (t) t.click(); else toast('Your projects show here once you have one.'); }
    else if (b.dataset.nav === 'look') {
      if (page !== 'ledger') go('ledger');
      const i = document.getElementById('bpSearch');
      if (i) { i.scrollIntoView({ block: 'center' }); i.focus(); }
    }
    else if (b.dataset.eve === 'sync' && eve) eve.syncAll(true);
    else if (b.dataset.eve === 'markets' && eve) eve.openMarkets();
    else if (b.dataset.eve === 'add' && eve) eve.addCharacter().catch((x) => toast('Login failed: ' + (x && x.message || x)));
  }
  function toast(t) { const m = document.querySelector('#desk-eve .dk-msg'); if (m) m.textContent = t; }

  function place() {
    if (!nav) return;
    const perm = document.getElementById('desk-perm'), bar = document.getElementById('desk-bar');
    nav.style.top = (perm ? perm.offsetHeight : 0) + 'px';
    nav.style.bottom = (bar ? bar.offsetHeight : 0) + 'px';
  }

  function boot() {
    if (nav) return;
    css();
    nav = document.createElement('nav'); nav.id = 'desk-nav'; nav.setAttribute('aria-label', 'Pages');
    nav.addEventListener('click', onClick);
    document.body.appendChild(nav);
    render(); place();
    if (window.ledgerEve && window.ledgerEve.isBusy) st.busy = window.ledgerEve.isBusy();
    addEventListener('resize', place);
    setInterval(() => { place(); const v = document.getElementById('desk-ver'), sm = nav.querySelector('.nv-brand small'); if (v && sm && sm.textContent !== v.textContent) sm.textContent = v.textContent; }, 1000);
  }

  window.ledgerNav = {
    update(o) { const before = JSON.stringify(st); Object.assign(st, o || {}); if (JSON.stringify(st) !== before) render(); },
    go, sync, place, page: () => page,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
