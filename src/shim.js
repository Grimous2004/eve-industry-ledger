/* Desktop storage for the ledger page.
 * The page was written for claude.ai, where it reaches its saved data through window.claude.use('db').
 * This file provides the same small interface, backed by JSON files in the app's data folder
 * (through the Rust commands db_read / db_write / db_delete / db_list).
 *
 * Interface used by the page:
 *   db.doc(path).get() / .set(obj) / .update(partial) / .delete() / .onSnapshot(cb, err)
 *   db.doc(path).collection(name).onSnapshot(cb) / .doc(id)...
 * A snapshot is {exists, id, data()}; a collection snapshot is {docs:[snapshot...]}.
 */
(function () {
  'use strict';
  const T = window.__TAURI__;
  const invoke = (cmd, args) => T.core.invoke(cmd, args);
  const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  const isObj = (o) => o && typeof o === 'object' && !Array.isArray(o);

  // Merge like the claude.ai database's "update": nested objects merge, everything else replaces.
  function deepMerge(base, patch) {
    const out = isObj(base) ? Object.assign({}, base) : {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (isObj(v) && v.__delete__ === true) { delete out[k]; continue; }
      out[k] = isObj(v) && isObj(out[k]) ? deepMerge(out[k], v) : clone(v);
    }
    return out;
  }

  const docs = new Map();      // path -> object | null (loaded)
  const docSubs = new Map();   // path -> Set(cb)
  const colls = new Map();     // collection path -> Map(id -> object)
  const collSubs = new Map();  // collection path -> Set(cb)

  const snap = (path, obj) => ({
    id: path.split('/').pop(),
    exists: obj != null,
    metadata: { fromCache: false },
    data: () => clone(obj == null ? undefined : obj),
  });

  async function loadDoc(path) {
    if (docs.has(path)) return docs.get(path);
    let obj = null;
    const s = await invoke('db_read', { path });
    if (s != null) { try { obj = JSON.parse(s); } catch (e) { console.error('Bad JSON in', path, e); } }
    if (path === 'library/main') {
      // game data shipped with this version: start from it, or add anything new to your library (your own entries win)
      const s = await seed('library.json');
      if (obj == null) obj = s;
      else if (s && s.sde && (!obj.sde || obj.sde.built !== s.sde.built)) {
        obj = Object.assign({}, obj);
        for (const k of ['recipes', 'items', 'skillNames', 'extraNames']) {
          const mine = Object.assign({}, obj[k] || {});
          for (const [id, v] of Object.entries(s[k] || {})) if (!(id in mine)) mine[id] = v;
          obj[k] = mine;
        }
        obj.sde = s.sde;
        docs.set(path, obj); persist(path);
      }
    }
    docs.set(path, obj);
    return obj;
  }

  async function seed(file) {
    try { const r = await fetch('seed/' + file); return r.ok ? await r.json() : null; } catch (e) { return null; }
  }

  function parentOf(path) { const i = path.lastIndexOf('/'); return [path.slice(0, i), path.slice(i + 1)]; }

  function notify(path) {
    const obj = docs.get(path);
    for (const cb of docSubs.get(path) || []) { try { cb(snap(path, obj)); } catch (e) { console.error(e); } }
    const [cp, id] = parentOf(path);
    if (colls.has(cp)) {
      const m = colls.get(cp);
      if (obj == null) m.delete(id); else m.set(id, obj);
      notifyColl(cp);
    }
  }

  function notifyColl(cp) {
    const m = colls.get(cp) || new Map();
    const s = { docs: [...m.entries()].map(([id, o]) => snap(cp + '/' + id, o)), size: m.size };
    s.empty = s.size === 0;
    for (const cb of collSubs.get(cp) || []) { try { cb(s); } catch (e) { console.error(e); } }
  }

  // Writes go to disk one after another per document so the last write always wins.
  const queues = new Map();
  function persist(path) {
    const prev = queues.get(path) || Promise.resolve();
    const next = prev.then(() => {
      const obj = docs.get(path);
      return obj == null ? invoke('db_delete', { path }) : invoke('db_write', { path, json: JSON.stringify(obj) });
    }).catch((e) => { console.error('Saving', path, 'failed:', e); throw e; });
    queues.set(path, next.catch(() => {}));
    return next;
  }

  function docRef(path) {
    return {
      id: path.split('/').pop(),
      path,
      async get() { return snap(path, await loadDoc(path)); },
      async set(obj) { docs.set(path, clone(obj)); notify(path); await persist(path); },
      async update(patch) { const cur = await loadDoc(path); docs.set(path, deepMerge(cur || {}, patch)); notify(path); await persist(path); },
      async delete() { docs.set(path, null); notify(path); await persist(path); },
      onSnapshot(cb, err) {
        if (!docSubs.has(path)) docSubs.set(path, new Set());
        docSubs.get(path).add(cb);
        loadDoc(path).then((o) => cb(snap(path, o))).catch((e) => err && err(e));
        return () => docSubs.get(path).delete(cb);
      },
      collection(name) { return collRef(path + '/' + name); },
    };
  }

  async function loadColl(cp) {
    if (colls.has(cp)) return colls.get(cp);
    const m = new Map();
    for (const [id, s] of await invoke('db_list', { collection: cp })) {
      try { const o = JSON.parse(s); m.set(id, o); docs.set(cp + '/' + id, o); } catch (e) { console.error('Bad JSON in', cp, id); }
    }
    colls.set(cp, m);
    return m;
  }

  function collRef(cp) {
    return {
      path: cp,
      doc(id) { return docRef(cp + '/' + (id || Math.random().toString(36).slice(2, 11))); },
      async get() { await loadColl(cp); const m = colls.get(cp); return { docs: [...m.entries()].map(([id, o]) => snap(cp + '/' + id, o)), size: m.size, empty: !m.size }; },
      onSnapshot(cb, err) {
        if (!collSubs.has(cp)) collSubs.set(cp, new Set());
        collSubs.get(cp).add(cb);
        loadColl(cp).then(() => notifyColl(cp)).catch((e) => err && err(e));
        return () => collSubs.get(cp).delete(cb);
      },
    };
  }

  const db = { doc: docRef, collection: collRef };

  // "Downloads": save a file the page hands over (used for the old EVE Sync zip and exports)
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = filename || 'download';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
  };

  window.claude = {
    desktop: true,
    async use(k) {
      if (k === 'db') return db;
      if (k === 'user') return { id: async () => 'me' };
      if (k === 'downloads') return downloads;
      return null; // no claude.ai connectors in the desktop app
    },
  };

  /* ---------- Theme: dark by default; the bottom bar switches Dark / Light / System ---------- */
  const THEMES = ['dark', 'light', 'system'];
  function getTheme() { try { return localStorage.getItem('ledger-theme') || 'dark'; } catch (e) { return 'dark'; } }
  function applyTheme(t) {
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    const b = document.querySelector('#desk-bar [data-d="theme"]');
    if (b) b.textContent = (t === 'dark' ? '☾ Dark' : t === 'light' ? '☀ Light' : '◐ System') + ' theme';
  }
  applyTheme(getTheme());

  /* ---------- Backups: move data in from the claude.ai ledger, or out to another computer ---------- */
  // Backup file: {"app":"eve-industry-ledger","docs":{"<path>":{...}}, "projects":{"<id>":{...}}}
  const USER = 'data/users/me';
  const USER_DOCS = ['bp', 'bpcost', 'facilities', 'fees', 'fits', 'hangar', 'ignore', 'market', 'market_amarr',
    'market_ualx', 'me', 'pickfit', 'picks', 'ship', 'stations'];

  async function exportBackup() {
    const out = { app: 'eve-industry-ledger', at: new Date().toISOString(), docs: {}, projects: {} };
    for (const n of USER_DOCS) { const o = await loadDoc(USER + '/' + n); if (o != null) out.docs[USER + '/' + n] = o; }
    const lib = await loadDoc('library/main'); if (lib) out.docs['library/main'] = lib;
    const m = await loadColl(USER + '/profile/projects');
    for (const [id, o] of m) out.projects[id] = o;
    await downloads.save({ filename: 'eve-ledger-backup-' + out.at.slice(0, 10) + '.json', data: new Blob([JSON.stringify(out)], { type: 'application/json' }) });
  }

  async function importBackup(text) {
    const j = JSON.parse(text);
    if (!j || (!j.docs && !j.projects)) throw new Error('That file isn’t a ledger backup.');
    let n = 0;
    for (const [p, o] of Object.entries(j.docs || {})) {
      const path = p.replace(/^data\/users\/[^/]+\//, USER + '/');
      docs.set(path, o); await persist(path); n++;
    }
    for (const [id, o] of Object.entries(j.projects || {})) {
      const path = USER + '/profile/projects/' + id;
      docs.set(path, o); await persist(path); n++;
    }
    return n;
  }

  window.ledgerDesktop = { exportBackup, importBackup, dataDir: () => invoke('data_dir') };

  // A small bar at the bottom of the window for backups
  function addBar() {
    const bar = document.createElement('div');
    bar.id = 'desk-bar';
    bar.innerHTML = '<span>EVE Industry Ledger</span>' +
      '<button type="button" data-d="import">Import backup…</button>' +
      '<button type="button" data-d="export">Export backup</button>' +
      '<button type="button" data-d="where">Where is my data?</button>' +
      '<button type="button" data-d="theme" title="Switch between dark, light and your system’s setting"></button>' +
      '<input type="file" accept=".json,application/json" hidden>';
    const st = document.createElement('style');
    st.textContent = '#desk-bar{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center;padding:4px 12px;' +
      'font:12px system-ui,sans-serif;background:var(--panel,#131b23);color:var(--muted,#8696a6);border-top:1px solid var(--line,#25313c)}' +
      '#desk-bar span{margin-right:auto}#desk-bar button{font:inherit;padding:3px 10px;border-radius:4px;border:1px solid var(--line,#25313c);' +
      'background:transparent;color:inherit;cursor:pointer}#desk-bar button:hover{border-color:var(--accent,#f08a2c);color:var(--fg,#dde5ec)}' +
      '#desk-bar>span:first-child{margin-right:0!important;font-weight:600}#desk-ver{opacity:.7;font-weight:400}#desk-bar button{white-space:nowrap}';
    document.head.appendChild(st);
    document.body.appendChild(bar);
    applyTheme(getTheme());
    // keep the page clear of the bar, however many lines it wraps to
    const pad = () => { document.body.style.paddingBottom = (bar.offsetHeight + 8) + 'px'; };
    pad(); if (window.ResizeObserver) new ResizeObserver(pad).observe(bar);
    // show the installed version next to the name
    try { T.app && T.app.getVersion && T.app.getVersion().then((v) => { const s = bar.querySelector('span'); s.innerHTML = 'EVE Industry Ledger <span id="desk-ver">v' + v + '</span>'; }); } catch (x) { /* not in the app */ }
    const file = bar.querySelector('input'), msg = bar.querySelector('span');
    const say = (t) => { msg.textContent = t; msg.title = t; };
    bar.addEventListener('click', async (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.d === 'export') exportBackup().then(() => say('Backup saved to your Downloads folder.'), (x) => say('Export failed: ' + x));
      else if (b.dataset.d === 'import') file.click();
      else if (b.dataset.d === 'theme') { const t = THEMES[(THEMES.indexOf(getTheme()) + 1) % THEMES.length]; try { localStorage.setItem('ledger-theme', t); } catch (x) {} applyTheme(t); }
      else if (b.dataset.d === 'where') say('Your data is in ' + (await window.ledgerDesktop.dataDir()));
    });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0]; if (!f) return;
      try {
        const n = await importBackup(await f.text());
        say('Imported ' + n + ' documents. Reloading…');
        setTimeout(() => location.reload(), 800);
      } catch (x) { say('Import failed: ' + (x && x.message || x)); }
      file.value = '';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addBar); else addBar();
})();
