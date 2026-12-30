/* "What's new": after the app updates itself, a window lists what changed since the version you last ran.
 * Shown once per update. First-time users get the getting-started guide instead.
 * Add an entry to NOTES for every version that goes out (newest first).
 */
(function () {
  'use strict';
  const NOTES = [
    { v: '0.5.79', items: [
      'Market stock › <b>My orders</b>: new <b>Profit / unit</b> column (your price after fees minus your build or buy cost, with profit per day underneath) and a <b>Sort by</b> box: Restock first, Most profit per day, Most profit per unit or Best margin %.',
    ]},
    { v: '0.5.78', items: [
      'Market stock: new <b>Sort by</b> box: Most profit per day, Most profit per unit, Best margin %, Busiest in Jita or Stock status. <b>Profit / unit</b> now also shows profit per day (profit per unit × sells per day). To find the most profitable thing you can make that nobody stocks here: <b>Suggested to sell</b> tab, Show → <b>Everything I have the blueprint for</b>, Sort by → <b>Most profit per day</b>.',
    ]},
    { v: '0.5.77', items: [
      'Income › All income › <b>By source</b>: click a source to open its details. You get the split by character, who the ISK came from or went to (players, corps, NPCs), the latest entries, and for Market trades the items each character sold and bought with units, average price and total. Click it again to close.',
    ]},
    { v: '0.5.76', items: [
      '<b>Mining value fixed.</b> Ore and ice in Income › Mining are now valued by what they refine into, at average mineral prices. Before, it used EVE’s own average price for each ore grade, which for rarely traded grades can be wildly wrong: Ducinium IV-Grade was counted at about 1.66M ISK a unit, so it looked like a big part of your income. Press Sync to revalue.',
    ]},
    { v: '0.5.75', items: [
      '<b>Item pictures.</b> Every item name in the tables (Market stock, What can I make, Make or buy, Build steps, Shopping list, Fits and more) now shows its in-game icon, and the ores and ice on the Ores page do too. The pictures come from CCP’s image server; with no internet they just don’t show.',
    ]},
    { v: '0.5.74', items: [
      'Ores page: <b>Sell raw</b> and <b>Sell compressed</b> now show each grade’s own market price (II-, III- and IV-Grade are separate items with their own prices). Before, every grade was valued at the base ore’s price.',
    ]},
    { v: '0.5.73', items: [
      'Ores page, Ice table: click a product (Heavy Water, Liquid Ozone, Strontium, an isotope) to rank the ice that refines into the most of it, like the mineral columns on the ore table. Click it again to clear. The same choices are in the Ice <b>Sort by</b> box.',
    ]},
    { v: '0.5.72', items: [
      '<b>Ice on the Ores page.</b> A new Ice table under the ores: every ice type (and its IV-Grade) with what a block refines into (Heavy Water, Liquid Ozone, Strontium Clathrates and the four isotopes), its refined value at your refining yield, and what it sells for raw or compressed, with live Jita/Amarr prices. Gold marks the best way to sell each one. Ice product prices can be overridden under Mineral prices.',
    ]},
    { v: '0.5.71', items: [
      'Market stock: new <b>My orders</b> tab. All your active sell orders at the market (plus items you sold out of in the last 30 days), with how fast each sells, days left and a new <b>Restock by</b> date: the day what you have listed drops under your “Restock when under” days. <b>Now</b> means it’s already time. Sort them with the Market group buttons; Show → “My items that need restocking” or “undercut” narrows the list.',
    ]},
    { v: '0.5.70', items: [
      'Market stock: new <b>Suggested to sell</b> tab. Items nobody is listing at your market right now that sell well in Jita (at least 2M ISK a day for ammo, 100M for everything else), busiest in Jita first. Sort them with the Market group buttons like the other tabs; it works with <b>Everything I have the blueprint for</b> too.',
    ]},
    { v: '0.5.69', items: [
      'Market stock: new <b>Show → Everything I have the blueprint for</b>. Same list as Everything here, but only items you have a blueprint for, or T2 items you can invent from a T1 original you own. The tab and Market group counts follow it.',
    ]},
    { v: '0.5.68', items: [
      'Market stock’s <b>Other</b> tab now holds everything else that can be built, sorted by the in-game top-level groups: Structure Equipment, Structure Modifications (structure rigs), Structures, Manufacture &amp; Research (components, fuel blocks), Implants &amp; Boosters, Mutaplasmids &amp; Subsystems, Filaments and more.',
    ]},
    { v: '0.5.67', items: [
      '<b>Ship Equipment</b> lists every module that can be manufactured in the game again, so every in-game group is there (Compressors, Electronic Warfare, Engineering Equipment, Smartbombs…). Officer, deadspace and other loot-only modules stay out. Set <b>Blueprint</b> to “I have the blueprint” to see only what you can make; T2 modules you can invent show <b>Invent · from …</b>.',
    ]},
    { v: '0.5.66', items: [
      'Market stock: the separate <b>Tech</b>, <b>Size</b> and <b>Class</b> filters are gone. The <b>Market group</b> buttons already sort by those (Standard / Advanced / Faction, Small / Medium / Large, Frigates / Cruisers…).',
    ]},
    { v: '0.5.65', items: [
      '<b>Market stock is sorted like the in-game market.</b> Tabs: Ammo &amp; Charges, Ship Equipment (was Modules), Drones, Rigs, Ships. Under each tab, <b>Market group</b> buttons match the in-game market browser (Bombs, Breacher Pods, Cap Booster Charges, Hybrid Charges…). Pick one and its sub-groups appear underneath, all the way down (Hybrid Charges › Standard Charges › Small). Each button shows how many items are in it.',
      'The market groups come from CCP’s game data and are refreshed weekly; the app downloads them by itself.',
    ]},
    { v: '0.5.64', items: [
      'Market stock’s <b>Modules</b> tab only lists modules you can make: ones you have a blueprint (original or copy) for, and T2 modules you can invent from a T1 original you own (marked <b>Invent · from …</b>). This applies to your own listings too.',
    ]},
    { v: '0.5.63', items: [
      '<b>Module sizes now go by the hull they’re made for:</b> Small = frigates &amp; destroyers, Medium = cruisers &amp; battlecruisers, Large = battleships, XL = capitals. So X-Large shield boosters count as Large, Capital modules as XL, and propulsion (1MN/5MN, 10MN/50MN, 100MN/500MN, 10000MN/50000MN) and armor plates are sized too.',
    ]},
    { v: '0.5.62', items: [
      'Guns and launchers now have a size, so the <b>Small / Medium / Large / Capital</b> filters find them: autocannons, artillery, railguns, blasters, lasers, disintegrators and missile launchers (for example 125mm Gatling AutoCannon, Light Ion Blaster and 75mm Gatling Rail are Small; Rapid Light Missile Launchers are Medium).',
    ]},
    { v: '0.5.61', items: [
      'Market stock’s <b>Modules</b> tab only lists modules that can be manufactured (no officer, deadspace or event-only modules).',
    ]},
    { v: '0.5.60', items: [
      '<b>Local market lists every item.</b> It no longer stops at 120: every item of the tab and filters you picked is listed (all ammo &amp; charges, for example). Only the All tab, with thousands of items, starts at 300, with <b>Show all</b> to list the rest.',
    ]},
    { v: '0.5.59', items: [
      '<b>Market stock now opens on everything.</b> The <b>Show</b> box at the top starts on <b>Everything here</b>: one list of every item in the tab and filters you picked (for example all T1 small ammo), your own listings included, with its stock status here. Your listings show your amount, price and an Undercut tag in <b>You list</b>.',
      'Pick <b>Only what I list</b>, <b>My items that need restocking</b> or <b>My items that are undercut</b> to get back your own orders table with suggestions under it.',
    ]},
    { v: '0.5.58', items: [
      '<b>See every item’s local stock.</b> Set <b>Show</b> to <b>Everything</b> under Suggest to sell and it becomes <b>Local market</b>: every item of the tab and filters you picked (for example all T1 small ammo), each marked Out of stock, Running low, Not sold here or Stocked, with what’s listed, how fast it sells, days of stock, what you list and how many to make.',
      '<b>Sales speed:</b> uses this market’s own sales whenever there’s any record of the item here, and only projects from Jita (marked Jita est.) when there’s none.',
      'Hybrid charges, light missiles and other ammo whose blueprint only says “Charge” now show up under Ammo &amp; charges (here and on What can I make).',
    ] },
    { v: '0.5.57', items: [
      '<b>Suggest to sell finds more ammo.</b> “Popular in Jita” now has its own threshold on each tab; Ammo &amp; charges starts at 2m ISK a day, since cheap T1 ammo never reached the old 100m. Change it in the box on any tab.',
      '<b>Include items already stocked here</b> box: also lists what other people already keep in stock, marked Stocked, so you can see everything for a filter.',
      'Missile launchers, missile implants and missile skills no longer show up under Ammo &amp; charges.',
    ] },
    { v: '0.5.55', items: [
      '<b>Market stock has tabs:</b> All, Ammo &amp; charges, Modules, Rigs, Drones, Ships and Other, each with a count. Every tab has its own filters: Tech (T1, T2, T3, Faction), plus Kind and Size for ammo, Size for modules and rigs, and Class (Frigate, Cruiser, Battleship…) for ships. They filter both your stock and Suggest to sell.',
    ] },
    { v: '0.5.54', items: [
      '<b>Everything fits the window.</b> The Show only, Tech, Ship class and Size buttons wrap onto a second line instead of running off the box, and on wide screens tables squeeze their columns to fit instead of scrolling sideways.',
    ] },
    { v: '0.5.53', items: [
      '<b>Suggest to sell covers all of Jita now.</b> Every item that trades well in Jita and nobody sells here is suggested, even with no sales here yet, no orders of yours and no blueprint. Items with no blueprint in the game (faction drones, navy ammo, deadspace gear) are marked <b>Import from Jita</b>, with the Jita price as their cost.',
      '<b>Show more</b> button under Suggest to sell, 120 items at a time.',
    ] },
    { v: '0.5.52', items: [
      '<b>Building</b> column on Market stock and Suggest to sell: which character is making each item right now, how many, when it’s done, with the same progress bar as the build planner (or “Not building”).',
    ] },
    { v: '0.5.51', items: [
      '<b>Show only</b> buttons on Market stock: Ammo, Charges, Modules, Small / Medium / Large / Capital rigs, Drones, Frigates, Destroyers, Cruisers, Battlecruisers, Battleships, Capitals, Industrials, Mining ships or Other. Pick one or several; they filter both your stock and Suggest to sell.',
    ] },
    { v: '0.5.49', items: [
      '<b>Suggest to sell now uses Jita.</b> Finished items that sell well in Jita but nobody sells here show up as <b>Popular in Jita</b>. Their expected sales here are scaled from Jita automatically, by comparing items that sell in both places (separately for ships, ammo and modules), or by a percentage you pick.',
    ] },
    { v: '0.5.48', items: [
      '<b>Suggest to sell</b> on the Market stock page: things people buy at HY-RWO or fly in your saved fits, where the market is out of stock, under a week of stock, or nobody sells them, with build cost, profit, whether you have the blueprint and a <b>Plan</b> button.',
      '<b>⇅ Market stock</b> in the menu: your sell orders at HY-RWO (or UALX-3) with how fast each sells, how many days your stock lasts, whether someone undercut you, and how many to make to stay stocked, with a <b>Plan</b> button. Items you sold there recently but have no order up for show as <b>Sold out</b>.',
      '<b>New permission:</b> reading market orders needs each character logged in once more. Use <b>⚠ Update permissions</b> in the bottom bar.',
    ] },
    { v: '0.5.46', items: [
      '<b>Search fix:</b> typing “cap” or “Cap Booster” in the Project box now finds Cap Booster charges. The “cap” shorthand used to only find Capital items.',
    ] },
    { v: '0.5.45', items: [
      '<b>Ship class and size filters on What can I make.</b> Next to Tech you can now pick ship classes (Frigate, Destroyer, Cruiser, Battlecruiser, Battleship, Capital, Industrial, Mining) and sizes (S, M, L, XL, Capital) for ammo, charges and modules. Pick several at once; <b>All</b> clears them. They stack with Tech and <b>Only ones ready to start</b>.',
    ] },
    { v: '0.5.44', items: [
      '<b>Tech filter on What can I make.</b> Click T1, T2, T3 or Faction (one or several, like T1 + T2) and every tab shows only those; each row is tagged with its tech level. Ships nobody sells now lists only ships: no more subsystems, containers, skyhooks, customs office gantries or mutaplasmids.',
      '<b>Only ones ready to start</b> now sits next to the Tech filter and works on every tab, so you can show, say, only T2 you can start right now.',
    ] },
    { v: '0.5.41', items: [
      '<b>Tabs stand out.</b> The project tabs and the What can I make tabs are now a bar of clear buttons, with the open one filled in your look’s colour.',
    ] },
    { v: '0.5.40', items: [
      '<b>What can I make has tabs</b>, like a project: What sells at HY-RWO, Ships nobody sells, Modules nobody sells, Ammo &amp; charges, and Ready to start. The page remembers the one you were on.',
      '<b>Ammo &amp; charges no longer looks empty.</b> It now shows every blueprint by default, and when a filter hides everything it says which one and offers <b>Show them all</b>.',
    ] },
    { v: '0.5.38', items: [
      '<b>More in the left menu.</b> What can I make, Fits, Alliance Stock, Structures and Hangar sync moved out of the project tabs into the menu, next to Ledger, Income and Ores. They open as their own pages; the project tabs keep Make or buy, Shopping list, Reactions, Build steps and Breakdown tree.',
    ] },
    { v: '0.5.37', items: [
      '<b>Ammo &amp; charges</b> on What can I make: ammo, missiles, crystals, cap boosters, scripts, command burst charges, mining crystals and probes at HY-RWO or UALX-3, marked <b>Out of stock</b>, <b>Running low</b> (under two weeks left) or <b>Not sold there</b>, with build cost, profit and a Plan button sized to two weeks of sales.',
      '<b>Blueprint filter</b> on the Ships, Modules and Ammo &amp; charges sections: show what you have the blueprint for, what you don’t, or both, plus a “Blueprint I have first” sort.',
    ] },
    { v: '0.5.36', items: [
      '<b>Several projects for the same ship.</b> Picking a ship always starts a new look, so you can save 10 Ravens with one fit and another batch with a different fit. Projects show their fit in the name (Raven · SG HD), and the search lists your saved projects under the ships.',
      '<b>New items in fits are added for you.</b> When a fit names something newer than the game data, the ledger looks it up in EVE’s item list and adds it with its Jita price. Fits you saved before get the same check when the app starts.',
    ] },
    { v: '0.5.35', items: [
      '<b>Several fits per ship.</b> Paste a fit with a new name on the Fits tab and it’s saved next to the others instead of replacing them. Projects, Also build and Alliance Stock let you pick which fit to build, and <b>Make main fit</b> sets the one used for fit costs.',
    ] },
    { v: '0.5.34', items: [
      '<b>Centred, see-through boxes.</b> On wide windows the ledger sits in a centred column, and its boxes are about 20% more see-through so more of the art shows.',
      '<b>Tighter Build steps.</b> On wide windows the Blueprints and Stage tables keep their columns close together instead of spreading them across the screen. In Stage 0 the Details column gets the spare room, so who builds what fits on one line.',
    ] },
    { v: '0.5.28', items: [
      '<b>New menu on the left.</b> Ledger, Income and Ores, plus Sync, Markets and Add character, are all in one place now. The bottom bar keeps your characters, backups and the look.',
      '<b>Projects sit beside the menu</b> and the page uses the full width of the window.',
      '<b>Take a look</b> has its own spot under your projects, with <b>+ Look at something…</b> to look at a build without making it a project.',
      '<b>What’s new</b>: this window, shown once after each update.',
    ] },
    { v: '0.5.27', items: [
      '<b>⛏ Ores</b>: every asteroid ore with what it’s worth refined at your refining yield, sold raw or sold compressed, using live Jita or Amarr prices that refresh every hour. Gold marks the best way to sell each one; click a mineral column to find the best ore for it.',
    ] },
  ];
  const KEY = 'ledger-seen-version', BEFORE = '0.5.26';   // the last version without this window

  const cmp = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private window */ } };

  async function version() {
    try { const T = window.__TAURI__; if (T && T.app && T.app.getVersion) return await T.app.getVersion(); } catch (e) { /* not in the app */ }
    const el = document.getElementById('desk-ver'); return el ? el.textContent.replace(/^v/, '') : null;
  }

  function css() {
    const s = document.createElement('style');
    s.textContent = '#whatsnew{position:fixed;inset:0;z-index:95;display:grid;place-items:center;background:rgba(0,0,0,.55);padding:16px}' +
      '#whatsnew .wn{width:min(520px,100%);max-height:calc(100vh - 32px);overflow-y:auto;background:var(--panel,#151d24);color:var(--fg,#dbe4ea);border:1px solid var(--accent,#5fb4d9);border-radius:12px;padding:20px 22px;box-shadow:0 18px 50px rgba(0,0,0,.5);font:14px/1.55 var(--body,system-ui,sans-serif)}' +
      '#whatsnew .wn-e{font:600 11px var(--display,system-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--accent,#5fb4d9)}' +
      '#whatsnew h2{margin:4px 0 12px;font:700 22px var(--display,system-ui)}#whatsnew h3{margin:14px 0 4px;font:600 13px var(--mono,monospace);color:var(--muted,#8597a6)}' +
      '#whatsnew ul{margin:0;padding-left:20px;display:grid;gap:6px}#whatsnew .wn-f{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}' +
      '#whatsnew button{font:600 14px var(--body,system-ui);padding:7px 16px;border-radius:8px;border:1px solid var(--line,#2a3743);background:var(--panel2,#1b252e);color:inherit;cursor:pointer}' +
      '#whatsnew button.pri{background:var(--accent,#5fb4d9);border-color:var(--accent,#5fb4d9);color:var(--accent-ink,#06141c)}';
    document.head.appendChild(s);
  }

  function show(v, list) {
    css();
    const el = document.createElement('div'); el.id = 'whatsnew'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'wn-h');
    el.innerHTML = `<div class="wn"><div class="wn-e">Updated to v${v}</div><h2 id="wn-h">What’s new</h2>` +
      list.map((n) => (list.length > 1 ? `<h3>v${n.v}</h3>` : '') + `<ul>${n.items.map((t) => `<li>${t}</li>`).join('')}</ul>`).join('') +
      `<div class="wn-f">${window.ledgerTour && window.ledgerTour.news ? '<button type="button" data-wn="tour">Show me around</button>' : ''}<button type="button" class="pri" data-wn="ok">Got it</button></div></div>`;
    const close = () => { el.remove(); removeEventListener('keydown', esc); set(KEY, v); };
    const esc = (e) => { if (e.key === 'Escape') close(); };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-wn]');
      if (!b) { if (e.target === el) close(); return; }
      close();
      if (b.dataset.wn === 'tour') setTimeout(() => window.ledgerTour.news(), 300);
    });
    addEventListener('keydown', esc);
    document.body.appendChild(el);
    el.querySelector('.pri').focus();
  }

  async function boot() {
    const v = await version(); if (!v) return;
    const seen = get(KEY);
    if (!seen && get('ledger-tour-done') !== '1') { set(KEY, v); return; }   // first run: the guide covers everything
    const since = seen || BEFORE;
    if (cmp(v, since) <= 0) { if (!seen) set(KEY, v); return; }
    const list = NOTES.filter((n) => cmp(n.v, since) > 0 && cmp(n.v, v) <= 0);
    if (!list.length) { set(KEY, v); return; }
    // wait until the app is loaded and not behind the corporation check
    const t = setInterval(() => {
      const lock = document.getElementById('desk-lock'), locked = lock && lock.offsetParent !== null;
      if (locked || !document.querySelector('.tabs') || document.getElementById('tour')) return;
      clearInterval(t); show(v, list);
    }, 800);
  }
  window.ledgerWhatsNew = { show: async () => { const v = await version(); show(v || '', NOTES.slice(0, 1)); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 1500)); else setTimeout(boot, 1500);
})();
