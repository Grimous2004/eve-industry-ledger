/* EVE login and sync for the desktop app.
 * - "Add character" logs in through EVE's own login page (OAuth with PKCE; no secret key in the app).
 * - Every 30 minutes, and when you press Refresh, it reads each character's assets, industry jobs,
 *   blueprints and skills from ESI and writes the ledger's hangar document, the same way the
 *   claude.ai version's daily import did.
 * Items fitted to ships or sitting in a ship's holds are left out of your stock.
 */
(function () {
  'use strict';
  const T = window.__TAURI__;
  const CLIENT_ID = 'b07bfb225d1443ce88e7cf3e24b5aa53';
  const PORT = 8765;
  const CALLBACK = 'http://localhost:' + PORT + '/callback';
  const SCOPES = [
    'esi-assets.read_assets.v1', 'esi-industry.read_character_jobs.v1', 'esi-characters.read_blueprints.v1',
    'esi-skills.read_skills.v1', 'esi-universe.read_structures.v1', 'esi-markets.structure_markets.v1',
    'esi-wallet.read_character_wallet.v1',
  ];
  const ESI = 'https://esi.evetech.net/latest';
  const SSO = 'https://login.eveonline.com/v2/oauth';
  const UA = 'EVE Industry Ledger (github.com/Grimous2004/eve-industry-ledger)';
  const SYNC_EVERY = 30 * 60 * 1000;

  const httpFetch = (url, opts) => (T.http && T.http.fetch ? T.http.fetch(url, opts) : fetch(url, opts));
  const invoke = (c, a) => T.core.invoke(c, a);
  let db = null;
  const state = { busy: false, last: null, msg: '', err: '' };

  /* ---------- small helpers ---------- */
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const randomStr = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  async function sha256(s) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); }
  function jwtPayload(tok) { const p = tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); }

  async function getDoc(path) { const s = await db.doc(path).get(); return s.exists ? s.data() : null; }
  async function authDoc() { return (await getDoc('desktop/auth')) || { chars: {} }; }
  async function saveAuth(a) { await db.doc('desktop/auth').set(a); }

  /* ---------- login ---------- */
  async function tokenRequest(body) {
    const r = await httpFetch(SSO + '/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      body: new URLSearchParams(body).toString(),
    });
    if (!r.ok) throw new Error('EVE login refused (' + r.status + '): ' + (await r.text()).slice(0, 200));
    return r.json();
  }

  async function addCharacter() {
    const verifier = randomStr(32), challenge = b64url(await sha256(verifier)), st = randomStr(12);
    const url = SSO + '/authorize?' + new URLSearchParams({
      response_type: 'code', redirect_uri: CALLBACK, client_id: CLIENT_ID, scope: SCOPES.join(' '),
      code_challenge: challenge, code_challenge_method: 'S256', state: st,
    }).toString();
    const wait = invoke('oauth_listen', { port: PORT, timeoutSecs: 300 });
    await T.opener.openUrl(url);
    say('Log in on the EVE page that just opened in your browser…');
    const q = new URLSearchParams(await wait);
    if (q.get('state') !== st) throw new Error('The login answer didn’t match. Try again.');
    if (!q.get('code')) throw new Error('EVE didn’t send a login code' + (q.get('error') ? ' (' + q.get('error') + ')' : '') + '.');
    const tok = await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), client_id: CLIENT_ID, code_verifier: verifier });
    const p = jwtPayload(tok.access_token), id = String(p.sub).split(':').pop();
    const a = await authDoc();
    a.chars[id] = { id, name: p.name, refresh: tok.refresh_token, scopes: [].concat(p.scp || []), added: new Date().toISOString() };
    await saveAuth(a);
    tokens[id] = { access: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    say(p.name + ' added. Syncing…');
    await sync();
  }

  async function removeCharacter(id) {
    const a = await authDoc(); const n = a.chars[id] && a.chars[id].name;
    delete a.chars[id]; await saveAuth(a); delete tokens[id];
    say((n || 'Character') + ' removed. Their items leave the ledger at the next sync.');
    renderPanel();
  }

  const tokens = {};
  async function accessToken(c) {
    const t = tokens[c.id];
    if (t && t.exp > Date.now()) return t.access;
    const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: c.refresh, client_id: CLIENT_ID });
    tokens[c.id] = { access: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    if (tok.refresh_token && tok.refresh_token !== c.refresh) {
      const a = await authDoc(); if (a.chars[c.id]) { a.chars[c.id].refresh = tok.refresh_token; await saveAuth(a); }
      c.refresh = tok.refresh_token;
    }
    return tok.access_token;
  }

  /* ---------- ESI ---------- */
  async function esi(path, token, opts) {
    const h = { 'User-Agent': UA, Accept: 'application/json' };
    if (token) h.Authorization = 'Bearer ' + token;
    const r = await httpFetch(ESI + path, Object.assign({ headers: h }, opts || {}));
    if (!r.ok) { const e = new Error('ESI ' + r.status + ' on ' + path.split('?')[0]); e.status = r.status; throw e; }
    return { data: await r.json(), pages: +(r.headers.get('x-pages') || 1) };
  }
  async function esiAll(path, token) {
    const sep = path.includes('?') ? '&' : '?';
    const first = await esi(path + sep + 'page=1', token);
    let out = [].concat(first.data);
    for (let p = 2; p <= first.pages; p++) out = out.concat((await esi(path + sep + 'page=' + p, token)).data);
    return out;
  }
  async function names(ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 900) {
      const part = ids.slice(i, i + 900);
      try {
        const r = await httpFetch(ESI + '/universe/names/', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: JSON.stringify(part) });
        if (r.ok) for (const n of await r.json()) out[String(n.id)] = n.category === 'solar_system' ? 'In space: ' + n.name : n.name;
      } catch (e) { /* names are cosmetic */ }
    }
    return out;
  }

  // Ship fittings and holds: anything under one of these flags is on a ship and not counted as stock
  const SHIP_FLAG = /^(HiSlot|MedSlot|LoSlot|RigSlot|SubSystemSlot|ServiceSlot|Cargo|DroneBay|FighterBay|FighterTube|ShipHangar|FleetHangar|Specialized|FrigateEscapeBay|QuafeBay|BoosterBay|CorpseBay|SubSystemBay|MobileDepotHold|InfrastructureHangar|MoonMaterialBay|StructureFuel|QuantumCoreRoom)/;

  /* ---------- sync ---------- */
  async function sync() {
    if (state.busy) return;
    const a = await authDoc(), chars = Object.values(a.chars);
    if (!chars.length) { say('Add a character to sync your hangar, jobs and blueprints.'); return; }
    state.busy = true; state.err = ''; renderPanel();
    const notes = [];
    try {
      const raw = [], jobs = [], bps = [], charSkills = {}, okChars = [];
      for (const c of chars) {
        try {
          say('Reading ' + c.name + '…');
          const tok = await accessToken(c), id = c.id;
          for (const x of await esiAll('/characters/' + id + '/assets/', tok)) { if (!x.is_blueprint_copy) { x.char = c.name; raw.push(x); } else { x.char = c.name; raw.push(Object.assign({}, x, { _bpc: true })); } }
          for (const j of (await esi('/characters/' + id + '/industry/jobs/?include_completed=true', tok)).data) {
            if (['active', 'ready', 'paused'].includes(j.status)) { j.char = c.name; jobs.push(j); }
          }
          for (const b of await esiAll('/characters/' + id + '/blueprints/', tok)) { b.char = c.name; bps.push(b); }
          const sk = (await esi('/characters/' + id + '/skills/', tok)).data;
          charSkills[c.name] = {}; for (const s of sk.skills || []) charSkills[c.name][String(s.skill_id)] = s.active_skill_level;
          okChars.push(c);
        } catch (e) {
          notes.push(c.name + ': ' + (e.status === 400 || /invalid_grant/.test(e.message) ? 'login expired, remove and add the character again' : e.message));
        }
      }
      if (!okChars.length) throw new Error(notes.join('; '));

      // where each item is: follow containers and ships up to the station or structure
      const byItem = {}; for (const x of raw) byItem[String(x.item_id)] = x;
      const onShip = new Set();
      for (const x of raw) {
        let cur = x, g = 0;
        while (cur && g < 12) { if (SHIP_FLAG.test(cur.location_flag || '')) { onShip.add(String(x.item_id)); break; } cur = byItem[String(cur.location_id)]; g++; }
      }
      const assets = {}, byLoc = {}, byLocChar = {};
      for (const x of raw) {
        if (onShip.has(String(x.item_id)) || x._bpc) continue;
        const t = String(x.type_id); assets[t] = (assets[t] || 0) + x.quantity;
        let loc = x.location_id, g = 0; while (byItem[String(loc)] && g < 12) { loc = byItem[String(loc)].location_id; g++; }
        const lk = String(loc);
        (byLoc[lk] = byLoc[lk] || {})[t] = (byLoc[lk][t] || 0) + x.quantity;
        ((byLocChar[lk] = byLocChar[lk] || {})[x.char] = byLocChar[lk][x.char] || {})[t] = (byLocChar[lk][x.char][t] || 0) + x.quantity;
      }

      // names for stations, structures and job locations (cached between syncs)
      const cache = (await getDoc('desktop/names')) || {};
      const locIds = new Set(Object.keys(byLoc)); for (const j of jobs) locIds.add(String(j.station_id || j.facility_id));
      const want = [...locIds].filter((k) => !cache[k] || /no docking access|^Location /.test(cache[k]));
      const plain = want.filter((k) => +k < 1e12 && +k !== 2004).map(Number);
      Object.assign(cache, await names(plain));
      for (const k of want.filter((k) => +k >= 1e12)) {
        let nm = null;
        for (const c of okChars) { try { nm = (await esi('/universe/structures/' + k + '/', await accessToken(c))).data.name; break; } catch (e) { /* try the next character */ } }
        cache[k] = nm || 'Structure ' + k + ' (no docking access)';
      }
      for (const k of locIds) { if (+k === 2004) cache[k] = 'Asset Safety'; if (!cache[k]) cache[k] = 'Location ' + k; }
      await db.doc('desktop/names').set(cache);

      const libS = await db.doc('library/main').get(); const lib = libS.exists ? libS.data() : { items: {}, recipes: {} };
      const hangar = buildHangar({ assets, byLoc, byLocChar, jobs, bps, charSkills, chars: okChars.map((c) => c.name), places: cache, lib });
      await db.doc('data/users/me/hangar').set(hangar);
      state.last = Date.now();
      say('Synced ' + okChars.map((c) => c.name).join(', ') + ': ' + Object.keys(hangar.items).length + ' item types, ' + hangar.jobs.length + ' jobs, ' + onShip.size + ' items on ships left out.' + (notes.length ? ' Problems: ' + notes.join('; ') : ''));
      if (notes.length) state.err = notes.join('; ');
    } catch (e) {
      state.err = String(e && e.message || e); say('Sync failed: ' + state.err);
    } finally { state.busy = false; renderPanel(); }
  }

  /* Same document the claude.ai import built (see the README for the field list) */
  function buildHangar({ assets, byLoc, byLocChar, jobs, bps, charSkills, chars, places, lib }) {
    const R = lib.recipes || {}, known = new Set([...Object.keys(lib.items || {}), ...Object.keys(R)]);
    const items = {};
    for (const [t, q] of Object.entries(assets)) if (known.has(t)) items[t] = { have: q, building: 0 };
    const units = (t, runs) => runs * ((R[t] && R[t].output) || 1);
    for (const j of jobs) {
      if (![1, 9, 11].includes(j.activity_id)) continue;
      const t = String(j.product_type_id); (items[t] = items[t] || { have: 0, building: 0 }).building += units(t, j.runs);
    }
    for (const t of Object.keys(items)) if (!items[t].have && !items[t].building) delete items[t];
    const jobList = jobs.map((j) => {
      const t = String(j.product_type_id), o = { t, runs: j.runs, units: units(t, j.runs), act: j.activity_id, end: j.end_date, loc: String(j.station_id || j.facility_id), char: j.char, status: j.status };
      if (j.start_date) o.start = j.start_date; if (j.blueprint_type_id) o.bp = String(j.blueprint_type_id); if (j.job_id) o.id = j.job_id;
      return o;
    });
    // blueprints: map blueprint type -> product through the recipes
    const byBp = {}; for (const [t, r] of Object.entries(R)) if (r.bp) byBp[String(r.bp)] = t;
    const held = {};
    for (const chs of Object.values(byLocChar)) for (const [ch, its] of Object.entries(chs)) for (const [t, q] of Object.entries(its)) held[ch + '|' + t] = (held[ch + '|' + t] || 0) + q;
    for (const j of jobs) { const k = j.char + '|job|' + j.product_type_id; held[k] = (held[k] || 0) + 1; }
    const take = (k) => { if (held[k] > 0) { held[k]--; return true; } return false; };
    const blank = () => ({ bpo: 0, me: 0, te: 0, bpc: 0, runs: 0, bpcMe: 0 });
    const add = (e, b) => { if (b.quantity === -2) { e.bpc++; e.runs += Math.max(0, b.runs); e.bpcMe = Math.max(e.bpcMe, b.material_efficiency); } else { e.bpo += b.quantity > 0 ? b.quantity : 1; e.me = Math.max(e.me, b.material_efficiency); e.te = Math.max(e.te, b.time_efficiency); } };
    const bp = {}, bpAway = {}, bpChars = {}, bpByChar = {};
    for (const b of bps) {
      const t = byBp[String(b.type_id)]; if (!t) continue;
      if (b.quantity !== -2) {
        // an original that isn't in the character's hangar or a job is usually up on a contract
        const ch = b.char;
        if (!(take(ch + '|' + b.type_id) || take(ch + '|job|' + t) || take(ch + '|job|' + b.type_id))) { (bpAway[t] = bpAway[t] || {})[ch] = ((bpAway[t] || {})[ch] || 0) + 1; continue; }
      }
      add(bp[t] = bp[t] || blank(), b);
      add(((bpByChar[t] = bpByChar[t] || {})[b.char] = bpByChar[t][b.char] || blank()), b);
      (bpChars[t] = bpChars[t] || []).includes(b.char) || bpChars[t].push(b.char);
    }
    for (const t of Object.keys(bpChars)) bpChars[t].sort();
    const locs = {}, locsByChar = {};
    for (const [lk, its] of Object.entries(byLoc)) {
      const keep = {}; for (const [t, q] of Object.entries(its)) if (known.has(t)) keep[t] = q;
      if (Object.keys(keep).length) locs[lk] = { name: places[lk] || 'Location ' + lk, items: keep };
    }
    for (const [lk, chs] of Object.entries(byLocChar)) for (const [ch, its] of Object.entries(chs)) {
      const keep = {}; for (const [t, q] of Object.entries(its)) if (known.has(t)) keep[t] = q;
      if (Object.keys(keep).length) (locsByChar[lk] = locsByChar[lk] || {})[ch] = keep;
    }
    const skills = {}; for (const s of Object.values(charSkills)) for (const [k, v] of Object.entries(s)) skills[k] = Math.max(skills[k] || 0, v);
    return { items, jobs: jobList, blueprints: bp, bpAway, bpChars, bpByChar, locsByChar, skills, characters: chars, charSkills, locs, places,
      syncedAt: new Date().toISOString(), source: 'ESI (' + chars.join(', ') + ')' };
  }

  /* ---------- the Characters strip in the bottom bar ---------- */
  function say(t) { state.msg = t; renderPanel(); }
  async function renderPanel() {
    const el = document.getElementById('desk-eve'); if (!el || !db) return;
    const a = await authDoc(), cs = Object.values(a.chars);
    el.innerHTML = (cs.length ? cs.map((c) => `<span class="dk-chip">${c.name.replace(/</g, '&lt;')}<button type="button" data-eve="rm" data-id="${c.id}" title="Remove ${c.name.replace(/"/g, '')}">×</button></span>`).join('') : '') +
      `<button type="button" data-eve="add">+ Add character</button>` +
      (cs.length ? `<button type="button" data-eve="sync" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Syncing…' : '↻ Sync now'}</button>` : '') +
      `<span class="dk-msg" title="${(state.msg || '').replace(/"/g, '')}">${(state.msg || (state.last ? 'Last sync ' + new Date(state.last).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')).replace(/</g, '&lt;')}</span>`;
  }

  async function start() {
    db = await window.claude.use('db');
    const bar = document.getElementById('desk-bar');
    if (bar && !document.getElementById('desk-eve')) {
      const box = document.createElement('div'); box.id = 'desk-eve';
      bar.insertBefore(box, bar.children[1] || null);
      const st = document.createElement('style');
      st.textContent = '#desk-eve{display:flex;gap:6px;align-items:center;flex:1;min-width:0}.dk-chip{display:inline-flex;align-items:center;gap:2px;border:1px solid var(--line,#25313c);border-radius:999px;padding:1px 2px 1px 8px;color:var(--fg,#dde5ec)}' +
        '.dk-chip button{border:0!important;padding:0 6px!important}.dk-msg{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
      document.head.appendChild(st);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-eve]'); if (!b) return;
        if (b.dataset.eve === 'add') addCharacter().catch((x) => say('Login failed: ' + (x && x.message || x)));
        else if (b.dataset.eve === 'sync') sync();
        else if (b.dataset.eve === 'rm') removeCharacter(b.dataset.id);
      });
    }
    renderPanel();
    const h = await getDoc('data/users/me/hangar');
    const age = h && h.syncedAt ? Date.now() - Date.parse(h.syncedAt) : Infinity;
    if (h && h.syncedAt) state.last = Date.parse(h.syncedAt);
    setTimeout(() => { if (age > 10 * 60 * 1000) sync(); }, 1500);
    setInterval(sync, SYNC_EVERY);
  }

  window.ledgerEve = { addCharacter, sync, removeCharacter, buildHangar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 300)); else setTimeout(start, 300);
})();
