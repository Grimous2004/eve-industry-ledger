/* First-run guide: a short walk through setting up and using the app, one highlighted spot at a time.
 * Opens by itself the first time the app is unlocked, and any time from "Guide" in the bottom bar.
 */
(function () {
  'use strict';
  const KEY = 'ledger-tour-done';
  const $ = (s) => document.querySelector(s);
  // pages in the menu on the left (What can I make, Fits…) and the project tabs (Make or buy, Build steps…)
  const PAGES = { orders: 1, make: 1, fits: 1, picks: 1, fac: 1, sync: 1, ledger: 1 };
  const tab = (k) => () => {
    const N = window.ledgerNav;
    if (PAGES[k]) { if (N && N.page() !== k) N.go(k); return; }
    if (N && N.page() !== 'ledger') N.go('ledger');
    const b = $(`[data-act="tab"][data-k="${k}"]`); if (b && b.getAttribute('aria-selected') !== 'true') b.click();
  };
  const hasProject = () => !!$('#p-qty');

  // target: CSS selector (or null for a centred card); before: run first (e.g. open a tab)
  const STEPS = [
    { title: 'Welcome to EVE Industry Ledger',
      body: 'This takes about two minutes. It shows you where everything is and what to set up first. You can reopen it any time from <b>Guide</b> in the bottom bar.' },
    { target: '[data-eve="add"]', title: '1. Add your characters',
      body: 'Click <b>+ Add character</b> in the menu and log in on EVE’s own page, once for each character you build with (alts too). The app only <i>reads</i> your hangars, jobs, blueprints, skills, wallets and structure markets; it never sees your password. Each character shows up as a chip in the bottom bar; × removes it.' },
    { target: '[data-eve="sync"]', fallback: '[data-eve="add"]', title: '2. Syncing',
      body: 'Everything syncs by itself every 30 minutes: stock, running jobs, blueprints, skills, market prices and job cost indices. Press <b>Sync</b> in the menu when you want it now, for example right after you move stock or finish jobs. Items fitted to ships are never counted as stock.' },
    { target: '[data-eve="markets"]', title: '3. Your markets',
      body: 'Pick the station or structure markets you buy and sell at. The corp markets are already in the list. Shopping lists then compare these with Jita and Amarr, freight included.' },
    { target: '#desk-nav [data-page="fac"]', before: tab('fac'), title: '4. Your structures',
      body: 'On <b>Structures</b>, add the structures you build in, with their rigs, bonuses and tax. For every build step, the app picks the one that saves the most and tells you where to run each job. The more accurate this is, the better your costs.' },
    { target: '#bpSearch', before: tab('ledger'), title: '5. Look at something to build',
      body: 'Type a ship, module or component here (shorthand like <i>hac</i>, <i>dread</i> or <i>logi</i> works). It opens as <b>Just looking</b>, so you can see costs, skills and blueprints without saving anything. Click <b>Save as project</b> when you decide to build it.' },
    { target: '.side', need: '.side', before: tab('ledger'), title: '6. Your projects',
      body: 'Saved projects live here, right beside the menu. Click one to switch. Below them, <b>Take a look</b> holds what you’re only looking at, and <b>+ Look at something…</b> starts a new look. Use the filter box when the list gets long, or <b>‹ Hide</b> to make room.' },
    { target: '#p-qty', need: '#p-qty', before: tab('ledger'), title: '7. Project settings',
      body: 'Set how many to build, add other items to build in the same run (<b>Also build</b>), choose whether ships come fitted, how deep the build chain goes (buy reaction materials or react them yourself) and which prices to use.' },
    { target: '[data-act="tab"][data-k="mvb"]', need: '#p-qty', before: tab('mvb'), title: '8. Make or buy',
      body: 'Every component in the build, split into what you make and what you buy, with the cheaper choice in green. Flip any line between <b>Build</b> and <b>Buy</b>, or press <b>Pick cheapest for everything</b>.' },
    { target: '[data-act="tab"][data-k="shop"]', need: '#p-qty', before: tab('shop'), title: '9. Shopping list',
      body: 'Exactly what to buy, how many, and the cheapest place to buy it once freight is added. It already subtracts what you have. Blueprints and copies you still need are listed at the top.' },
    { target: '[data-act="tab"][data-k="rx"]', need: '#p-qty', before: tab('rx'), title: '10. Reactions',
      body: 'Any reactions the build needs, in the order to run them, with the structure to use and the formula status.' },
    { target: '[data-act="tab"][data-k="steps"]', need: '#p-qty', before: tab('steps'), title: '11. Build steps',
      body: 'The jobs to run, stage by stage: where each item is now, which structure to build it at, which character has the skills and blueprint, and how many runs. Stage 0 lists every blueprint copy to make first. Steps tick off on their own as your jobs finish.' },
    { target: '#desk-nav [data-page="fits"]', before: tab('fits'), title: '12. Fits',
      body: 'Paste a fit straight from the game’s fitting window. A ship can have several fits; projects pick which one to build: the hull and every module, minus what you already have.' },
    { target: '#desk-nav [data-page="picks"]', before: tab('picks'), title: '13. Alliance Stock',
      body: 'What sells on the alliance contracts, so you know what’s worth building. If your Google account can view the alliance contract sheet, click <b>Connect Google</b> here to load it.' },
    { target: '#desk-nav [data-page="make"]', before: tab('make'), title: '14. What can I make',
      body: 'Its tabs show what sells at HY-RWO or UALX-3, ships, modules and ammo nobody sells there, and everything your characters can build right now (<b>Ready to start</b>), with the profit on each. <b>Plan</b> or <b>Take a look</b> opens one as Just looking.' },
    { target: '[data-income]', title: '15. Income',
      body: '<b>◈ Income</b> in the menu opens your income page: ISK per hour of ratting, bounties and ESS, every other income source, ship payback and the PLEX Omega planner. It reads your characters’ wallets with every sync; <b>⚒ Ledger</b> brings you back here. Characters added before wallets were supported show a ⚠: click <b>⚠ Update permissions</b> to log them in again.' },
    { target: '[data-page="ore"]', title: '16. Ores',
      body: '<b>⛏ Ores</b> in the menu shows what every asteroid ore is worth: refined into minerals at your refining yield, sold as raw ore, or sold compressed, with live Jita or Amarr prices that refresh every hour. Click a mineral column to find the best ore for it.' },
    { target: '[data-d="export"]', title: '17. Backups',
      body: 'Your projects and settings are saved on this PC only. <b>Export backup</b> saves them to a file you can keep or move to another computer; <b>Import backup</b> loads one back.' },
    { title: 'You’re set',
      body: 'Add your characters, set up your structures, then search for something to build. The app updates itself. Questions or ideas? Ask Grimous.', last: true },
  ];

  // shown once to people who already went through the guide, when something new arrives
  const NEWS_KEY = 'ledger-tour-news', NEWS_ID = 'menu';
  const NEWS = [
    { target: '#desk-nav', title: 'New: the menu on the left',
      body: 'Everything you open or do often is here now: <b>Ledger</b>, <b>Income</b> and <b>Ores</b>, plus <b>Sync</b>, <b>Markets</b> and <b>Add character</b>. Your characters, backups and the look stay in the bottom bar.' },
    { target: '.side', need: '.side', before: tab('ledger'), title: 'Projects and Take a look',
      body: 'Your projects sit right beside the menu. Under <b>Take a look</b> is anything you’re only looking at; <b>+ Look at something…</b> starts a new look without making a project.' },
    { target: '[data-page="ore"]', title: 'New: Ores', last: true,
      body: '<b>⛏ Ores</b> shows what every asteroid ore is worth: refined at your refining yield, sold raw, or sold compressed, with live Jita or Amarr prices. Click a mineral column to rank ores by it.' },
  ];
  let LIST = STEPS;
  let i = 0, open = false, el, ring, card, timer, homeTab = null;

  function style() {
    const st = document.createElement('style');
    st.textContent = '#tour{position:fixed;inset:0;z-index:90;pointer-events:none}' +
      '#tour .tr-ring{position:fixed;border-radius:8px;box-shadow:0 0 0 3px var(--accent,#5fb4d9),0 0 0 9999px rgba(0,0,0,.55);transition:all .2s ease;pointer-events:none}' +
      '#tour .tr-ring.none{left:50%!important;top:40%!important;width:0!important;height:0!important;box-shadow:0 0 0 9999px rgba(0,0,0,.55)}' +
      '#tour .tr-card{position:fixed;width:min(380px,calc(100vw - 24px));background:var(--panel,#151d24);color:var(--fg,#dbe4ea);border:1px solid var(--accent,#5fb4d9);border-radius:10px;padding:14px 16px;box-shadow:0 14px 40px rgba(0,0,0,.45);pointer-events:auto;font:14px/1.5 var(--body,system-ui,sans-serif);transition:top .2s ease,left .2s ease}' +
      '#tour h3{margin:0 0 6px;font:600 16px var(--display,system-ui,sans-serif)}#tour p{margin:0 0 12px;color:var(--fg,#dbe4ea)}' +
      '#tour .tr-f{display:flex;align-items:center;gap:8px}#tour .tr-n{margin-right:auto;font-size:12px;color:var(--muted,#8597a6)}' +
      '#tour button{font:inherit;font-size:13px;padding:5px 12px;border-radius:6px;border:1px solid var(--line,#2a3743);background:var(--panel2,#1b252e);color:inherit;cursor:pointer}' +
      '#tour button.pri{background:var(--accent,#5fb4d9);border-color:var(--accent,#5fb4d9);color:var(--accent-ink,#06141c);font-weight:600}' +
      '#tour .tr-x{position:absolute;top:6px;right:8px;border:0;background:none;font-size:18px;padding:2px 6px;color:var(--muted,#8597a6)}' +
      '@media (prefers-reduced-motion:reduce){#tour .tr-ring,#tour .tr-card{transition:none}}';
    document.head.appendChild(st);
  }

  function visible(s) { const e = s && $(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width || r.height ? e : null; }
  function steps() { return LIST.filter((s) => !s.need || $(s.need)); }

  function place() {
    if (!open) return;
    const list = steps(), s = list[i];
    const t = visible(s.target) || visible(s.fallback);
    const vw = innerWidth, vh = innerHeight, cw = card.offsetWidth, ch = card.offsetHeight;
    if (!t) {
      ring.className = 'tr-ring none';
      card.style.left = Math.max(12, (vw - cw) / 2) + 'px'; card.style.top = Math.max(12, (vh - ch) / 2.4) + 'px';
      return;
    }
    const r = t.getBoundingClientRect(), pad = 6;
    ring.className = 'tr-ring';
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    let top = r.bottom + 14;
    if (top + ch > vh - 12) top = r.top - ch - 14;          // not enough room below: go above
    if (top < 12) top = Math.min(vh - ch - 12, Math.max(12, r.top + r.height / 2 - ch / 2));
    let left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12);
    card.style.left = left + 'px'; card.style.top = top + 'px';
  }

  function show() {
    const list = steps(); i = Math.max(0, Math.min(i, list.length - 1)); const s = list[i];
    if (s.before) try { s.before(); } catch (e) { /* the tab may not exist yet */ }
    const t = visible(s.target); if (t && t.scrollIntoView) t.scrollIntoView({ block: 'nearest' });
    card.innerHTML = `<button type="button" class="tr-x" data-tr="close" aria-label="Close the guide">×</button><h3>${s.title.replace(/^\d+\. /, "")}</h3><p>${s.body}</p>` +
      `<div class="tr-f"><span class="tr-n">${i + 1} of ${list.length}</span>` +
      (i ? '<button type="button" data-tr="back">Back</button>' : '<button type="button" data-tr="close">Skip</button>') +
      `<button type="button" class="pri" data-tr="${s.last ? 'close' : 'next'}">${s.last ? 'Finish' : i ? 'Next' : 'Start'}</button></div>`;
    setTimeout(place, 60);
    const f = card.querySelector('.pri'); if (f) f.focus({ preventScroll: true });
  }

  function start(list) {
    if (open) return;
    LIST = Array.isArray(list) ? list : STEPS;
    if (!el) {
      el = document.createElement('div'); el.id = 'tour'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Getting started guide');
      ring = document.createElement('div'); card = document.createElement('div'); card.className = 'tr-card';
      el.append(ring, card);
      card.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tr]'); if (!b) return;
        if (b.dataset.tr === 'next') { i++; show(); } else if (b.dataset.tr === 'back') { i--; show(); } else stop();
      });
    }
    const N = window.ledgerNav, cur = $('[data-act="tab"][aria-selected="true"]'); homeTab = N && N.page() !== 'ledger' && PAGES[N.page()] ? N.page() : cur ? cur.dataset.k : 'ledger';
    document.body.appendChild(el); open = true; i = 0; show();
    timer = setInterval(place, 400);   // the page redraws often; keep the highlight on the right spot
    addEventListener('resize', place); addEventListener('scroll', place, true);
  }
  function stop() {
    open = false; clearInterval(timer); removeEventListener('resize', place); removeEventListener('scroll', place, true);
    if (el) el.remove();
    if (homeTab) tab(homeTab)();   // back to the tab you were on
    try { localStorage.setItem(KEY, '1'); localStorage.setItem(NEWS_KEY, NEWS_ID); } catch (e) { /* private window */ }
  }
  addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') stop();
    else if (e.key === 'ArrowRight' && i < steps().length - 1) { i++; show(); }
    else if (e.key === 'ArrowLeft' && i > 0) { i--; show(); }
  });

  function addButton() {
    const bar = document.getElementById('desk-bar');
    if (!bar) return false;
    if (!bar.querySelector('[data-tour]')) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.tour = '1'; b.textContent = '? Guide'; b.title = 'A quick walk through setting up and using the app';
      b.addEventListener('click', () => start());
      bar.insertBefore(b, bar.querySelector('[data-d="import"]'));
    }
    return true;
  }

  function boot() {
    style();
    const wait = setInterval(() => {
      if (!addButton()) return;
      let done = false, news = NEWS_ID; try { done = localStorage.getItem(KEY) === '1'; news = localStorage.getItem(NEWS_KEY); } catch (e) { done = true; }
      if (done) { clearInterval(wait); return; }   // after the first run, the "What's new" window offers the news instead
      // wait until the app has loaded and isn't locked behind the corporation check
      const locked = visible('#desk-lock'), ready = $('[data-eve="add"]') && $('.tabs') && $('[data-income]');
      if (!locked && ready) { clearInterval(wait); setTimeout(() => start(done ? NEWS : STEPS), 600); }
    }, 700);
  }
  window.ledgerTour = { start, news: () => start(NEWS) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
