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
    'esi-wallet.read_character_wallet.v1', 'esi-industry.read_character_mining.v1',
    'esi-markets.read_character_orders.v1',
  ];
  const ORDERS_SCOPE = 'esi-markets.read_character_orders.v1';
  const MINING_SCOPE = 'esi-industry.read_character_mining.v1';
  const WALLET_SCOPE = 'esi-wallet.read_character_wallet.v1';
  const ESI = 'https://esi.evetech.net/latest';
  const SSO = 'https://login.eveonline.com/v2/oauth';
  const UA = 'EVE Industry Ledger (github.com/Grimous2004/eve-industry-ledger)';
  const SYNC_EVERY = 30 * 60 * 1000;      // stock, jobs, blueprints, skills
  const MARKET_EVERY = 60 * 60 * 1000;    // Jita, Amarr and structure markets
  const FEES_EVERY = 6 * 60 * 60 * 1000;  // job cost indices and adjusted prices
  const UPDATE_EVERY = 6 * 60 * 60 * 1000; // new app versions
  const USER = 'data/users/me';
  // Who may use the app: edit access.json in the GitHub repository (corporations + named exceptions)
  const ACCESS_URL = 'https://raw.githubusercontent.com/Grimous2004/eve-industry-ledger/main/access.json';
  const ACCESS_DEFAULT = { corporations: [{ id: 98668936, name: 'The Awoken', ticker: 'AWO-' }], characters: [],
    markets: [{ id: '1049633275448', name: 'HY-RWO - Time Is A Flat Circle' }, { id: '1046664001931', name: 'UALX-3 - Mothership Bellicose' }] };
  const RECHECK_EVERY = 24 * 60 * 60 * 1000;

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

  async function addCharacter(opts) {
    opts = opts || {};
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
    const chk = await checkAccess(id, p.name);
    if (!chk.ok) { say(p.name + ' can’t be added: ' + chk.why); renderLock(); return; }
    const a = await authDoc(), was = !!a.chars[id];
    a.chars[id] = { id, name: p.name, refresh: tok.refresh_token, scopes: [].concat(p.scp || []), added: new Date().toISOString(), checked: Date.now(), corp: chk.corp };
    await saveAuth(a);
    tokens[id] = { access: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
    renderLock();
    if (opts.expect && opts.expect !== p.name) say('You logged in as ' + p.name + ', not ' + opts.expect + '. On EVE’s page, pick ' + opts.expect + ' (use “Switch character” if it picks someone else).');
    else say(p.name + (was ? ' updated.' : ' added.') + (opts.sync === false ? '' : ' Syncing…'));
    renderRelog();
    if (opts.sync !== false) await syncAll(true);
    return p.name;
  }

  /* Characters added before a new permission (like wallets) existed: show which ones need logging in again,
     and walk through them one at a time from a small panel */
  const needsRelog = (c) => SCOPES.some((x) => !(c.scopes || []).includes(x));
  let relogBusy = false;
  async function openRelog() {
    let pn = document.getElementById('desk-relog');
    if (!pn) { pn = document.createElement('div'); pn.id = 'desk-relog'; document.body.appendChild(pn);
      pn.addEventListener('click', async (e) => {
        if (e.target.closest('[data-rl="close"]')) { pn.remove(); return; }
        const b = e.target.closest('[data-rl-name]'); if (!b || relogBusy) return;
        relogBusy = true; renderRelog();
        try { await addCharacter({ expect: b.dataset.rlName, sync: false }); }
        catch (x) { say('Login failed: ' + (x && x.message || x)); }
        relogBusy = false; renderRelog();
        const left = Object.values((await authDoc()).chars).filter(needsRelog);
        if (!left.length) { say('All characters updated. Syncing…'); pn.remove(); syncAll(true); }
      });
    }
    renderRelog();
  }
  async function renderRelog() {
    renderPanel();
    const pn = document.getElementById('desk-relog'); if (!pn) return;
    const bar = document.getElementById('desk-bar'); pn.style.bottom = ((bar ? bar.offsetHeight : 32) + 8) + 'px';
    const cs = Object.values((await authDoc()).chars), need = cs.filter(needsRelog);
    pn.innerHTML = `<div class="mk-h"><b>Update permissions</b><button type="button" data-rl="close" aria-label="Close">×</button></div>
      <p>${need.length ? 'The app can now read wallets, mining ledgers and your market orders (for the Income and Market stock pages). EVE asks each character to allow it once: click a name, log in as that character on EVE’s page and press <b>Authorize</b>. Do them one at a time.' : 'All your characters are up to date.'}</p>
      ${cs.map((c) => needsRelog(c)
        ? `<button type="button" class="rl-btn" data-rl-name="${c.name.replace(/"/g, '&quot;')}" ${relogBusy ? 'disabled' : ''}>Log in again as <b>${c.name.replace(/</g, '&lt;')}</b></button>`
        : `<div class="rl-done">✓ ${c.name.replace(/</g, '&lt;')}</div>`).join('')}
      <p class="mk-note">${relogBusy ? 'Waiting for you to finish on EVE’s page in your browser…' : 'If EVE’s page logs you straight in as the wrong character, click “Switch character” (or log out of the EVE website) and pick the right one.'}</p>`;
  }

  /* ---------- access: only your corporation, plus exceptions listed in access.json ---------- */
  let accessCache = null;
  async function accessList() {
    if (accessCache && Date.now() - accessCache.at < 60 * 60 * 1000) return accessCache.list;
    let list = null;
    try { const r = await httpFetch(ACCESS_URL + '?t=' + Math.floor(Date.now() / 3.6e6), { headers: { 'User-Agent': UA, 'Cache-Control': 'no-cache' } }); if (r.ok) list = await r.json(); } catch (e) { /* offline: use the last list */ }
    if (list && Array.isArray(list.corporations)) await db.doc('desktop/access').set(list);
    else list = (await getDoc('desktop/access')) || ACCESS_DEFAULT;
    accessCache = { at: Date.now(), list };
    return list;
  }
  async function checkAccess(id, name) {
    const A = await accessList();
    const corps = (A.corporations || []).map((c) => +(c.id || c)), names = (A.corporations || []).map((c) => c.name).filter(Boolean).join(' or ') || 'the allowed corporation';
    if ((A.characters || []).some((c) => String(c.id || c).toLowerCase() === String(id) || String(c.name || c).toLowerCase() === String(name).toLowerCase())) return { ok: true, corp: null };
    let info;
    try { info = (await esi('/characters/' + id + '/')).data; } catch (e) { return { ok: null, why: 'EVE didn’t answer (' + e.message + '); try again in a minute' }; }
    if (corps.includes(+info.corporation_id)) return { ok: true, corp: info.corporation_id };
    return { ok: false, why: 'this tool is only for members of ' + names + '.' };
  }
  // once a day: drop characters that have left the corporation (and aren't listed as exceptions)
  async function recheckAccess() {
    const a = await authDoc(); let changed = false; const gone = [];
    for (const c of Object.values(a.chars)) {
      if (c.checked && Date.now() - c.checked < RECHECK_EVERY) continue;
      const r = await checkAccess(c.id, c.name);
      if (r.ok === false) { delete a.chars[c.id]; delete tokens[c.id]; gone.push(c.name); changed = true; }
      else if (r.ok) { c.checked = Date.now(); c.corp = r.corp; changed = true; }
    }
    if (changed) await saveAuth(a);
    if (gone.length) say('Removed ' + gone.join(', ') + ': no longer allowed to use this tool.');
    renderLock();
    return Object.keys(a.chars).length > 0;
  }

  /* Until an allowed character is added, the app shows only the sign-in screen */
  async function renderLock() {
    const a = await authDoc(), open = Object.keys(a.chars).length > 0;
    let el = document.getElementById('desk-lock');
    if (open) { if (el) el.remove(); return; }
    const A = await accessList(), names = (A.corporations || []).map((c) => c.name + (c.ticker ? ' [' + c.ticker + ']' : '')).join(', ');
    if (!el) {
      el = document.createElement('div'); el.id = 'desk-lock';
      el.innerHTML = '<div class="lk"><h2>EVE Industry Ledger</h2><p class="lk-who"></p><button type="button" class="lk-btn">Log in with EVE Online</button><p class="lk-msg" aria-live="polite"></p></div>';
      document.body.appendChild(el);
      el.querySelector('.lk-btn').addEventListener('click', () => addCharacter().catch((x) => say('Login failed: ' + (x && x.message || x))));
    }
    el.querySelector('.lk-who').textContent = 'This tool is for members of ' + (names || 'our corporation') + '. Log in with one of your characters to continue.';
    el.querySelector('.lk-msg').textContent = state.msg || '';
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
    if (!(await recheckAccess())) return;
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

  /* ---------- markets: Jita and Amarr (Fuzzwork station aggregates), your structures (ESI) ---------- */
  const FUZZ = 'https://market.fuzzwork.co.uk/aggregates/';
  async function fuzz(station, ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 150) {
      const r = await httpFetch(FUZZ + '?station=' + station + '&types=' + ids.slice(i, i + 150).join(','), { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error('Fuzzwork ' + r.status);
      Object.assign(out, await r.json());
    }
    return out;
  }
  const row = (v) => [+v.sell.min || 0, Math.round(+v.sell.volume || 0), +v.sell.orderCount || 0, +v.buy.max || 0, Math.round(+v.buy.volume || 0)];

  /* Jita and Amarr prices come from one shared file GitHub refreshes every hour (so Fuzzwork is asked once,
     not by every copy of the app); anything not in it, or a file older than 3 hours, is read from Fuzzwork directly */
  const SHARED_PRICES = 'https://github.com/Grimous2004/eve-industry-ledger/releases/download/prices/prices.json';
  async function sharedPrices() {
    try {
      const r = await httpFetch(SHARED_PRICES + '?t=' + Math.floor(Date.now() / 6e5), { headers: { 'User-Agent': UA } });
      if (!r.ok) return null;
      const j = await r.json();
      return j && j.jita && Date.now() - Date.parse(j.at) < 3 * 3600e3 ? j : null;
    } catch (e) { return null; }
  }
  /* How much of each item trades in The Forge a day (shared file, rebuilt daily), kept in desktop/volume */
  const SHARED_VOLUME = 'https://github.com/Grimous2004/eve-industry-ledger/releases/download/prices/volume.json';
  async function syncVolume(force) {
    const prev = await getDoc('desktop/volume');
    if (!force && prev && prev.got && Date.now() - Date.parse(prev.got) < 12 * 3600e3) return false;
    try {
      const r = await httpFetch(SHARED_VOLUME + '?t=' + Math.floor(Date.now() / 36e5), { headers: { 'User-Agent': UA } });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j || !j.forge) return false;
      await db.doc('desktop/volume').set({ at: j.at, got: new Date().toISOString(), days: j.days, forge: j.forge, meta: j.meta || {} });
      return true;
    } catch (e) { return false; }
  }
  // the in-game market browser tree (Ammunition & Charges > Hybrid Charges > ...), rebuilt weekly on GitHub
  const SHARED_TREE = 'https://github.com/Grimous2004/eve-industry-ledger/releases/download/prices/markettree.json';
  async function syncTree(force) {
    const prev = await getDoc('desktop/mtree');
    if (!force && prev && prev.got && prev.ores && Date.now() - Date.parse(prev.got) < 3 * 86400e3) return false;
    try {
      const r = await httpFetch(SHARED_TREE + '?t=' + Math.floor(Date.now() / 864e5), { headers: { 'User-Agent': UA } });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j || !j.groups || !j.types) return false;
      await db.doc('desktop/mtree').set({ at: j.at, got: new Date().toISOString(), groups: j.groups, types: j.types, ores: j.ores || [], ice: j.ice || [] });
      return true;
    } catch (e) { return false; }
  }
  async function syncPrices() {
    const L = (await getDoc('library/main')) || { items: {}, recipes: {} };
    const ids = Object.keys(L.items || {}).filter((t) => /^\d+$/.test(t));
    if (!ids.length) return 0;
    const S = await sharedPrices(), at = S ? S.at : new Date().toISOString();
    const asAgg = (r) => ({ sell: { min: r[0], volume: r[1], orderCount: r[2] }, buy: { max: r[3], volume: r[4] } });
    const fromShared = (tbl) => { const o = {}; for (const [t, r] of Object.entries(tbl || {})) o[t] = asAgg(r); return o; };
    let J = S ? fromShared(S.jita) : {}, A = S ? fromShared(S.amarr) : {};
    // items the shared file doesn't cover (your own additions) are read directly
    const covered = new Set(S && S.ids ? String(S.ids).split(',') : []);
    const missJ = S ? ids.filter((t) => !covered.has(t) && !(t in J)).slice(0, 600) : ids;
    if (missJ.length) Object.assign(J, await fuzz(60003760, missJ).catch(() => ({})));
    if (S && missJ.length) Object.assign(A, await fuzz(60008494, missJ).catch(() => ({})));
    let n = 0;
    for (const t of ids) { const v = J[t]; if (!v) continue; L.items[t].buy = +v.buy.max || 0; L.items[t].sell = +v.sell.min || 0; n++; }
    L.prices = Object.assign({}, L.prices || {}, { updated: at, source: S ? 'Jita 4-4 (shared hourly file, from market.fuzzwork.co.uk)' : 'Jita 4-4 via market.fuzzwork.co.uk' });
    await db.doc('library/main').set(L);
    if (!S) A = await fuzz(60008494, ids);
    const prevA = (await getDoc(USER + '/market_amarr')) || {};
    const types = {}; for (const [t, v] of Object.entries(A)) { const r = row(v); if (r[1] || r[4]) types[t] = r; }
    await db.doc(USER + '/market_amarr').set({ loc: '60008494', name: 'Amarr VIII (Oris) - Emperor Family Academy', at, since: prevA.since || at, orders: 0, types, sold: prevA.sold || {} });
    return n;
  }

  /* A structure market (HY-RWO, UALX-3, ...): lowest sell, volume and buy orders per item, plus sales
     worked out from how much of each sell order disappeared since the last read */
  async function syncStructureMarket(docId, chars, known) {
    const prev = await getDoc(USER + '/' + docId);
    if (!prev || !prev.loc) return null;
    if (+prev.loc < 1e12) {
      // an NPC station: its market comes from Fuzzwork like Jita's (no sales history)
      const ids = [...known].filter((t) => /^\d+$/.test(t)), A = await fuzz(+prev.loc, ids), at = new Date().toISOString(), types = {};
      for (const [t, v] of Object.entries(A)) { const r = row(v); if (r[1] || r[4]) types[t] = r; }
      await db.doc(USER + '/' + docId).set({ loc: prev.loc, name: prev.name, at, since: prev.since || at, orders: 0, types, sold: prev.sold || {} });
      return (prev.name || docId).split(' - ')[0];
    }
    if (!chars.length) return null;
    let orders = null, lastErr = null;
    for (const c of chars) {
      try { orders = await esiAll('/markets/structures/' + prev.loc + '/', await accessToken(c)); break; } catch (e) { lastErr = e; }
    }
    if (!orders) throw new Error((prev.name || docId) + ': ' + (lastErr && lastErr.status === 403 ? 'no character can see this market (remove and add a character again to give the app market access)' : lastErr ? lastErr.message : 'no characters'));
    const at = new Date().toISOString(), day = at.slice(0, 10), types = {};
    for (const o of orders) {
      const t = String(o.type_id); if (!known.has(t)) continue;
      const r = types[t] = types[t] || [0, 0, 0, 0, 0];
      if (o.is_buy_order) { r[3] = Math.max(r[3], o.price); r[4] += o.volume_remain; }
      else { r[0] = r[0] ? Math.min(r[0], o.price) : o.price; r[1] += o.volume_remain; r[2]++; }
    }
    const book = (await getDoc('desktop/book_' + prev.loc)) || { o: {} }, now = {}, sold = JSON.parse(JSON.stringify(prev.sold || {}));
    const addSold = (t, q) => { if (q > 0 && known.has(t)) { (sold[t] = sold[t] || {})[day] = (sold[t][day] || 0) + q; } };
    for (const o of orders) if (!o.is_buy_order) {
      now[o.order_id] = [String(o.type_id), o.volume_remain, Date.parse(o.issued) + o.duration * 864e5];
      const was = book.o[o.order_id]; if (was) addSold(was[0], was[1] - o.volume_remain);
    }
    for (const [id, was] of Object.entries(book.o)) if (!now[id] && was[2] > Date.now()) addSold(was[0], was[1]); // gone before expiring: bought out
    const cutoff = new Date(Date.now() - 35 * 864e5).toISOString().slice(0, 10);
    for (const t of Object.keys(sold)) { for (const d of Object.keys(sold[t])) if (d < cutoff) delete sold[t][d]; if (!Object.keys(sold[t]).length) delete sold[t]; }
    await db.doc('desktop/book_' + prev.loc).set({ at, o: now });
    await db.doc(USER + '/' + docId).set({ loc: prev.loc, name: prev.name, at, since: prev.since || at, orders: orders.length, types, sold });
    return (prev.name || docId).split(' - ')[0];
  }

  async function syncMarkets() {
    const notes = [];
    try { await syncPrices(); notes.push('Jita & Amarr prices'); } catch (e) { notes.push('!Jita & Amarr prices (' + e.message + ')'); }
    const chars = Object.values((await authDoc()).chars), L = (await getDoc('library/main')) || {};
    const known = new Set([...Object.keys(L.items || {}), ...Object.keys(L.recipes || {})]);
    for (const id of ['market', 'market_ualx']) {
      try { const n = await syncStructureMarket(id, chars, known); if (n) notes.push(n + ' market'); } catch (e) { notes.push('!' + e.message); }
    }
    return notes;
  }

  /* ---------- job cost indices, adjusted prices, and which system each station is in ---------- */
  async function syncFees() {
    const prev = (await getDoc(USER + '/fees')) || {}, at = new Date().toISOString();
    const L = (await getDoc('library/main')) || {}, known = new Set([...Object.keys(L.items || {}), ...Object.keys(L.recipes || {})]);
    const idx = {};
    for (const s of (await esi('/industry/systems/')).data) { const x = idx[s.solar_system_id] = {}; for (const c of s.cost_indices) x[c.activity] = c.cost_index; }
    const adj = {};
    for (const p of (await esi('/markets/prices/')).data) if (p.adjusted_price != null && known.has(String(p.type_id))) adj[p.type_id] = p.adjusted_price;
    // systems for every place you have stock, jobs or a structure
    const systems = Object.assign({}, prev.systems || {}), sysInfo = Object.assign({}, prev.sysInfo || {});
    const h = (await getDoc(USER + '/hangar')) || {}, fac = (await getDoc(USER + '/facilities')) || {};
    const locIds = new Set([...Object.keys(h.locs || {}), ...(h.jobs || []).map((j) => j.loc), ...(fac.list || []).map((f) => f.id)].filter((k) => k && /^\d+$/.test(k)));
    const chars = Object.values((await authDoc()).chars);
    for (const k of locIds) {
      if (systems[k]) continue;
      try {
        if (+k < 1e12) { if (+k >= 60000000 && +k < 64000000) systems[k] = (await esi('/universe/stations/' + k + '/')).data.system_id; }
        else for (const c of chars) { try { systems[k] = (await esi('/universe/structures/' + k + '/', await accessToken(c))).data.solar_system_id; break; } catch (e) { /* next */ } }
      } catch (e) { /* skip */ }
    }
    for (const f of fac.list || []) if (f.sys) systems['sys:' + f.sys] = f.sys;
    const needSys = [...new Set(Object.values(systems))].filter((s) => s && !sysInfo[s]);
    for (const s of needSys) {
      try {
        const sy = (await esi('/universe/systems/' + s + '/')).data, co = (await esi('/universe/constellations/' + sy.constellation_id + '/')).data;
        sysInfo[s] = { n: sy.name, rid: co.region_id };
      } catch (e) { /* skip */ }
    }
    const rids = [...new Set(Object.values(sysInfo).filter((i) => !i.r && i.rid).map((i) => i.rid))], rn = await names(rids);
    for (const i of Object.values(sysInfo)) if (!i.r && rn[String(i.rid)]) i.r = rn[String(i.rid)];
    for (const k of Object.keys(systems)) if (k.startsWith('sys:')) delete systems[k];
    await db.doc(USER + '/fees').set({ at, systems, sysInfo, idx, adjAt: at, adj });
  }

  /* ---------- wallets: bounty ticks, ESS and every other journal entry, for the Income page ----------
     ESI only gives the last 30 days of each wallet journal, so the app keeps what it has seen (up to 120 days)
     in desktop/journal_<id> and rebuilds the Income page's documents from that:
       wallet       {at, chars:{name:{id, doc, rows, first, last}}, ships:{name: Jita sell}, pricesAt}
       c_<id>       {name, id, h:[[hour, bounty, ess, ticks]], d:[[day, …]]}     (ratting)
       allinc       {at, chars:{name:{doc, bal}}, plex:{sell, buy, avg30, at}}
       a_<id>       {r:[ref types], h:[[hour, ref, in, out, n]], d:[]}             (every entry; own transfers are "_own") */
  const KEEP_DAYS = 120;
  const SHIP_GROUP = /frigate|destroyer|cruiser|battleship|marauder|command ship|recon|logistics|interdictor|heavy assault|strategic|pirate|navy|triglavian|edencom|covert|stealth|bomber|carrier|dreadnought|titan|supercarrier|force auxiliary/i;
  let plexAt = 0;
  async function syncWallet() {
    const a = await authDoc(), chars = Object.values(a.chars), ownIds = new Set(chars.map((c) => +c.id));
    const missing = [], now = Date.now() / 1000, cut = now - KEEP_DAYS * 86400;
    const wallet = { at: new Date().toISOString(), chars: {}, ships: {}, pricesAt: null };
    const allinc = { at: wallet.at, chars: {}, plex: ((await getDoc(USER + '/allinc')) || {}).plex || null };
    for (const c of chars) {
      let tok;
      try { tok = await accessToken(c); } catch (e) { missing.push(c.name); continue; }
      const scp = [].concat(jwtPayload(tok).scp || []);
      if (!scp.includes(WALLET_SCOPE)) { missing.push(c.name); continue; }
      const store = (await getDoc('desktop/journal_' + c.id)) || { rows: {} };
      try {
        say('Reading ' + c.name + '’s wallet…');
        for (const j of await esiAll('/characters/' + c.id + '/wallet/journal/', tok))
          store.rows[j.id] = [Math.floor(Date.parse(j.date) / 1000), +j.amount || 0, j.ref_type || 'unknown', +j.first_party_id || 0, +j.second_party_id || 0];
        store.bal = +(await esi('/characters/' + c.id + '/wallet/', tok)).data || 0;
      } catch (e) { missing.push(c.name + ' (' + e.message + ')'); if (!Object.keys(store.rows).length) continue; }
      for (const k of Object.keys(store.rows)) if (store.rows[k][0] < cut) delete store.rows[k];
      store.at = wallet.at; store.name = c.name;
      await db.doc('desktop/journal_' + c.id).set(store);
      const rows = Object.values(store.rows);
      // ratting: bounty ticks and ESS payouts per hour
      const rat = {}, all = {}, refs = [], refIx = {};
      for (const [t, amt, ref, fp, sp] of rows) {
        const h = Math.floor(t / 3600);
        if (ref === 'bounty_prizes' || ref === 'bounty_prize' || ref === 'ess_escrow_transfer') {
          const b = rat[h] || (rat[h] = [0, 0, 0]);
          if (ref === 'ess_escrow_transfer') b[1] += amt; else { b[0] += amt; b[2] += 1; }
        }
        const r = fp && sp && fp !== sp && ownIds.has(fp) && ownIds.has(sp) ? '_own' : ref;
        if (!(r in refIx)) { refIx[r] = refs.length; refs.push(r); }
        const k = h + ':' + refIx[r], x = all[k] || (all[k] = [h, refIx[r], 0, 0, 0]);
        if (amt > 0) x[2] += amt; else x[3] += amt; x[4] += 1;
      }
      const ticks = rows.filter((r) => r[2] === 'bounty_prizes' || r[2] === 'bounty_prize' || r[2] === 'ess_escrow_transfer').map((r) => r[0]);
      const cdoc = { name: c.name, id: +c.id, d: [],
        h: Object.entries(rat).map(([h, v]) => [+h, Math.round(v[0]), Math.round(v[1]), v[2]]).sort((x, y) => x[0] - y[0]) };
      await db.doc(USER + '/c_' + c.id).set(cdoc);
      if (ticks.length) wallet.chars[c.name] = { id: +c.id, doc: 'c_' + c.id, rows: ticks.length, first: Math.min(...ticks), last: Math.max(...ticks) };
      await db.doc(USER + '/a_' + c.id).set({ r: refs, d: [],
        h: Object.values(all).map((x) => [x[0], x[1], Math.round(x[2]), Math.round(x[3]), x[4]]).sort((x, y) => x[0] - y[0]) });
      allinc.chars[c.name] = { doc: 'a_' + c.id, bal: store.bal || 0 };
    }
    // Jita hull prices for the ship payback form
    const L = (await getDoc('library/main')) || {}, items = L.items || {};
    for (const [t, r] of Object.entries(L.recipes || {})) { const it = items[t] || {}; if (SHIP_GROUP.test(r.group || '') && +it.sell > 0) wallet.ships[r.name || it.name] = Math.round(+it.sell); }
    wallet.pricesAt = (L.prices || {}).updated || null;
    // PLEX on the global market, hourly
    if (Date.now() - plexAt > MARKET_EVERY - 60000) {
      try {
        const orders = await esiAll('/markets/19000001/orders/?order_type=all&type_id=44992');
        const sells = orders.filter((o) => !o.is_buy_order).map((o) => o.price), buys = orders.filter((o) => o.is_buy_order).map((o) => o.price);
        const hist = (await esi('/markets/19000001/history/?type_id=44992')).data.slice(-30);
        allinc.plex = { sell: sells.length ? Math.min(...sells) : 0, buy: buys.length ? Math.max(...buys) : 0,
          avg30: hist.length ? hist.reduce((s, h) => s + h.average, 0) / hist.length : 0, at: new Date().toISOString() };
        plexAt = Date.now();
      } catch (e) { /* keep the last price */ }
    }
    await db.doc(USER + '/wallet').set(wallet);
    await db.doc(USER + '/allinc').set(allinc);
    await db.doc('desktop/walletinfo').set({ at: wallet.at, missing });
    return missing;
  }

  /* ---------- mining ledger: ore, ice, gas and moon ore each character mined, per day and system ----------
     ESI keeps 30 days; the app keeps up to 120 days in desktop/mining_<id>. The Income page's Mining view reads
       mining  {at, chars:{name:[[day, system, type, quantity]]}, types:{type:{n, v, p}}, systems:{id: name}}
     where v is m³ per unit and p the average market price per unit. */
  let pricesCache = { at: 0, p: {} };
  async function syncMining() {
    const a = await authDoc(), chars = Object.values(a.chars), missing = [], cut = Math.floor(Date.now() / 864e5) - KEEP_DAYS;
    const out = { at: new Date().toISOString(), chars: {}, types: {}, systems: {} };
    const info = (await getDoc('desktop/typeinfo')) || {};
    for (const c of chars) {
      let tok;
      try { tok = await accessToken(c); } catch (e) { missing.push(c.name); continue; }
      if (![].concat(jwtPayload(tok).scp || []).includes(MINING_SCOPE)) { missing.push(c.name); continue; }
      const store = (await getDoc('desktop/mining_' + c.id)) || { rows: {} };
      try {
        for (const m of await esiAll('/characters/' + c.id + '/mining/', tok)) {
          const day = Math.floor(Date.parse(m.date + 'T00:00:00Z') / 864e5);
          store.rows[day + ':' + m.solar_system_id + ':' + m.type_id] = [day, +m.solar_system_id, +m.type_id, +m.quantity || 0];
        }
      } catch (e) { missing.push(c.name + ' (' + e.message + ')'); }
      for (const k of Object.keys(store.rows)) if (store.rows[k][0] < cut) delete store.rows[k];
      store.at = out.at; store.name = c.name;
      await db.doc('desktop/mining_' + c.id).set(store);
      const rows = Object.values(store.rows).sort((x, y) => x[0] - y[0]);
      if (rows.length) out.chars[c.name] = rows;
    }
    // names, volumes and prices for every type and system mined
    const types = [...new Set(Object.values(out.chars).flat().map((r) => r[2]))], sys = [...new Set(Object.values(out.chars).flat().map((r) => r[1]))];
    const unknown = types.filter((t) => !info[t]);
    for (const t of unknown) { try { const d = (await esi('/universe/types/' + t + '/')).data; info[t] = { n: d.name, v: +(d.packaged_volume || d.volume) || 0 }; } catch (e) { /* try again next sync */ } }
    if (unknown.length) await db.doc('desktop/typeinfo').set(info);
    if (Date.now() - pricesCache.at > MARKET_EVERY) {
      try { const p = {}; for (const x of (await esi('/markets/prices/')).data) p[x.type_id] = +x.average_price || +x.adjusted_price || 0; pricesCache = { at: Date.now(), p }; } catch (e) { /* keep the last */ }
    }
    // Ore and ice are valued by what they refine into (at 100%), at CCP's average mineral prices.
    // CCP's own average price for a rarely traded ore grade can be wildly off (one odd trade sets it).
    let refine = {};
    try { const tr = await getDoc('desktop/mtree'); if (!tr || !tr.ores) await syncTree(true); const t2 = await getDoc('desktop/mtree') || {};
      for (const o of [...(t2.ores || []), ...(t2.ice || [])]) refine[o.id] = o; } catch (e) { /* fall back to average prices */ }
    const refVal = (t) => { const o = refine[t]; if (!o || !o.mats) return null; let v = 0;
      for (const [m, q] of Object.entries(o.mats)) { const mp = pricesCache.p[m]; if (!mp) return null; v += q * mp; } return v / (o.portion || 1); };
    for (const t of types) { const rv = refVal(t); out.types[t] = { n: (info[t] || {}).n || 'Type ' + t, v: (info[t] || {}).v || 0, p: rv != null ? rv : (pricesCache.p[t] || 0), how: rv != null ? 'refined' : 'average' }; }
    const names = await systemNames(sys);
    for (const id of sys) out.systems[id] = names[id] || 'System ' + id;
    out.missing = missing;
    await db.doc(USER + '/mining').set(out);
    return missing;
  }
  async function systemNames(ids) {
    const cache = (await getDoc('desktop/sysnames')) || {}, need = ids.filter((i) => !cache[i]);
    if (need.length) {
      try { const r = await httpFetch(ESI + '/universe/names/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(need) });
        if (r.ok) { for (const x of await r.json()) cache[x.id] = x.name; await db.doc('desktop/sysnames').set(cache); } } catch (e) { /* names later */ }
    }
    return cache;
  }

  /* ---------- Your market orders and sales, for the Market stock page ----------
     Open orders need the market-orders permission; what you sold (and how fast) comes from wallet transactions,
     kept for 60 days in desktop/tx_<id> so the sales rate survives ESI only returning recent ones. */
  async function syncOrders() {
    const a = await authDoc(), chars = Object.values(a.chars), missing = [], at = new Date().toISOString();
    const today = Math.floor(Date.now() / 864e5), out = { at, orders: [], sales: {}, missing: [] };
    for (const c of chars) {
      let tok;
      try { tok = await accessToken(c); } catch (e) { missing.push(c.name); continue; }
      const scp = [].concat(jwtPayload(tok).scp || []);
      if (scp.includes(ORDERS_SCOPE)) {
        try {
          for (const o of (await esi('/characters/' + c.id + '/orders/', tok)).data) {
            out.orders.push({ id: o.order_id, c: c.name, t: String(o.type_id), loc: String(o.location_id), p: +o.price, r: +o.volume_remain, n: +o.volume_total, at: o.issued, d: +o.duration || 0, buy: !!o.is_buy_order });
          }
        } catch (e) { missing.push(c.name + ' (' + e.message + ')'); }
      } else missing.push(c.name);
      if (scp.includes(WALLET_SCOPE)) {
        const store = (await getDoc('desktop/tx_' + c.id)) || { rows: {} };
        try {
          for (const x of (await esi('/characters/' + c.id + '/wallet/transactions/', tok)).data) {
            store.rows[x.transaction_id] = [Math.floor(Date.parse(x.date) / 864e5), String(x.type_id), +x.quantity, +x.unit_price, String(x.location_id), x.is_buy ? 1 : 0];
          }
        } catch (e) { /* the wallet line in the sync note already says so */ }
        for (const k of Object.keys(store.rows)) if (store.rows[k][0] < today - 60) delete store.rows[k];
        store.at = at; store.name = c.name;
        await db.doc('desktop/tx_' + c.id).set(store);
        for (const [day, t, q, , loc, buy] of Object.values(store.rows)) {
          if (buy) continue;
          const L = out.sales[loc] = out.sales[loc] || {}, T = L[t] = L[t] || {};
          T[day] = (T[day] || 0) + q;
        }
      }
    }
    out.missing = missing;
    await db.doc(USER + '/orders').set(out);
    return missing;
  }

  /* ---------- Ore prices for the Ores page: minerals, raw and compressed ore, live from Jita and Amarr ----------
     Names are turned into type IDs once through ESI (kept in desktop/oreids); prices come from Fuzzwork's
     station aggregates and are kept for an hour in desktop/oreprices so opening the page is instant. */
  async function orePrices(list, force) {
    const want = [...new Set(list || [])];
    const ids = (await getDoc('desktop/oreids')) || {};
    const need = want.filter((n) => !(n in ids));
    for (let i = 0; i < need.length; i += 400) {
      const part = need.slice(i, i + 400);
      try {
        const r = await httpFetch(ESI + '/universe/ids/', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: JSON.stringify(part) });
        if (!r.ok) continue;
        const j = await r.json(), got = {};
        for (const x of j.inventory_types || []) got[x.name.toLowerCase()] = x.id;
        for (const n of part) ids[n] = got[n.toLowerCase()] || 0;   // 0 = no such item, don't ask again
      } catch (e) { /* try again next time */ }
    }
    if (need.length) await db.doc('desktop/oreids').set(ids);
    const prev = (await getDoc('desktop/oreprices')) || {};
    const tids = want.map((n) => ids[n]).filter(Boolean).map(String);
    const fresh = prev.at && Date.now() - Date.parse(prev.at) < MARKET_EVERY && tids.every((t) => prev.jita && t in prev.jita);
    if (fresh && !force) return { ids, ...prev };
    const pack = (agg) => { const o = {}; for (const [t, v] of Object.entries(agg)) o[t] = [+v.sell.min || 0, +v.buy.max || 0, Math.round(+v.sell.volume || 0), Math.round(+v.buy.volume || 0)]; return o; };
    try {
      const [J, A] = await Promise.all([fuzz(60003760, tids), fuzz(60008494, tids)]);
      const out = { at: new Date().toISOString(), jita: pack(J), amarr: pack(A) };
      await db.doc('desktop/oreprices').set(out);
      return { ids, ...out };
    } catch (e) {
      if (prev.at) return { ids, ...prev, error: e.message };
      throw e;
    }
  }

  /* ---------- Items the game data doesn't have yet (new modules, event items) ----------
     Fits can name items newer than the game data shipped with the app. Look each name up in ESI, then add the
     item to your library with its group, volume and Jita price, so fits can count and price it. Blueprints for
     brand-new items still come with the next game-data refresh, so these count as bought off the market. */
  const groupCache = {};
  async function addItems(names) {
    const want = [...new Set((names || []).map((n) => String(n).trim()).filter(Boolean))];
    const out = { added: [], notFound: [] };
    if (!want.length) return out;
    const found = {};
    for (let i = 0; i < want.length; i += 400) {
      const r = await httpFetch(ESI + '/universe/ids/', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: JSON.stringify(want.slice(i, i + 400)) });
      if (!r.ok) throw new Error('ESI ' + r.status + ' looking up item names');
      const j = await r.json();
      for (const x of j.inventory_types || []) found[x.name.toLowerCase()] = x.id;
    }
    const L = (await getDoc('library/main')) || { items: {}, recipes: {} };
    L.items = L.items || {};
    const ids = [];
    for (const n of want) {
      const id = found[n.toLowerCase()];
      if (!id) { out.notFound.push(n); continue; }
      try {
        const d = (await esi('/universe/types/' + id + '/')).data;
        let g = groupCache[d.group_id];
        if (!g) { try { g = groupCache[d.group_id] = (await esi('/universe/groups/' + d.group_id + '/')).data.name; } catch (e) { g = ''; } }
        L.items[String(id)] = Object.assign({}, L.items[String(id)] || {}, { name: d.name, group: g || 'Other', vol: +(d.packaged_volume || d.volume) || 0, added: new Date().toISOString().slice(0, 10) });
        ids.push(String(id)); out.added.push(d.name);
      } catch (e) { out.notFound.push(n); }
    }
    if (ids.length) {
      try { const J = await fuzz(60003760, ids); for (const t of ids) { const v = J[t]; if (v) { L.items[t].buy = +v.buy.max || 0; L.items[t].sell = +v.sell.min || 0; } } } catch (e) { /* priced on the next sync */ }
      await db.doc('library/main').set(L);
    }
    return out;
  }

  /* ---------- everything, on a timer or from the Sync everything button ---------- */
  const lastRun = { markets: 0, fees: 0 };
  async function syncAll(force) {
    if (state.busy) return;
    if (!Object.keys((await authDoc()).chars).length) { renderLock(); return; }
    await sync();
    state.busy = true; renderPanel();
    const notes = [];
    try {
      if (force || Date.now() - lastRun.markets > MARKET_EVERY - 60000) { say('Reading market prices…'); notes.push(...await syncMarkets()); lastRun.markets = Date.now(); if (await syncVolume(false)) notes.push('Jita trade volumes'); }
      syncTree(false).catch(() => {});
      say('Reading wallets…');
      try { await syncMining(); notes.push('mining'); } catch (e) { notes.push('!mining (' + e.message + ')'); }
      try { const miss = await syncOrders(); notes.push('market orders'); if (miss.length) notes.push('!market orders for ' + miss.join(', ') + ' (click ⚠ Update permissions)'); } catch (e) { notes.push('!market orders (' + e.message + ')'); }
      try { const miss = await syncWallet(); notes.push('wallets'); if (miss.length) notes.push('!wallet for ' + miss.join(', ') + ' (click ⚠ Update permissions)'); } catch (e) { notes.push('!wallets (' + e.message + ')'); }
      if (force || Date.now() - lastRun.fees > FEES_EVERY - 60000) { say('Reading job cost indices…'); try { await syncFees(); notes.push('job cost indices'); } catch (e) { notes.push('!job cost indices (' + e.message + ')'); } lastRun.fees = Date.now(); }
    } finally { state.busy = false; }
    if (window.ledgerSheet) window.ledgerSheet.refresh(force).catch(() => {});
    const hasChars = Object.keys((await authDoc()).chars).length;
    say([state.err ? 'Hangar: ' + state.err : hasChars ? 'Stock, jobs, blueprints and skills synced' : 'Add a character to sync your stock',
      notes.some((x) => x[0] !== '!') ? 'updated ' + notes.filter((x) => x[0] !== '!').join(', ') : '',
      notes.some((x) => x[0] === '!') ? 'couldn’t update ' + notes.filter((x) => x[0] === '!').map((x) => x.slice(1)).join(', ') : '', 'at ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })].filter(Boolean).join(' · '));
  }

  /* ---------- app updates: check GitHub for a newer version, install it and restart ---------- */
  let updating = false;
  /* Testers (characters listed under "testers" in access.json) get new versions first, from the test channel */
  async function updateChannel() {
    const A = await accessList(), names = new Set(Object.values((await authDoc()).chars).map((c) => c.name.toLowerCase()));
    return (A.testers || []).some((t) => names.has(String(t.name || t).toLowerCase())) ? 'test' : 'stable';
  }
  async function checkUpdate() {
    if (updating) return;
    try {
      const channel = await updateChannel();
      const v = await invoke('update_check', { channel });
      if (!v) return;
      updating = true;
      say('Updating to version ' + v + (channel === 'test' ? ' (test build)' : '') + '… the app restarts by itself in a moment.');
      await invoke('update_install', { channel });
      if (T.process && T.process.relaunch) await T.process.relaunch();
    } catch (e) { updating = false; console.warn('Update check failed', e); }
  }

  /* ---------- Markets to watch: two local markets (any station or structure your characters can see) ---------- */
  const SLOTS = [['market', 'HY-RWO', 'HY-RWO - Time Is A Flat Circle'], ['market_ualx', 'UALX-3', 'UALX-3 - Mothership Bellicose']];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  async function marketChoices() {
    const h = (await getDoc(USER + '/hangar')) || {}, names = Object.assign({}, (await getDoc('desktop/names')) || {}, h.places || {});
    const seen = new Set(), out = [];
    // the corporation's markets (listed in access.json) come first for everyone
    for (const m of ((await accessList()).markets || [])) {
      const id = String(m.id || ''); if (!/^\d+$/.test(id) || seen.has(id)) continue;
      seen.add(id); out.push({ id, name: (m.name || names[id] || 'Location ' + id) + ' (corp market)', structure: +id >= 1e12, corp: true });
    }
    for (const [id, nm] of Object.entries(names)) {
      if (!/^\d+$/.test(id) || seen.has(id) || /^In space|Asset Safety/.test(nm || '')) continue;
      if (+id === 60003760 || +id === 60008494) continue; // Jita 4-4 and Amarr are always read
      seen.add(id); out.push({ id, name: nm, structure: +id >= 1e12 });
    }
    return out.sort((a, b) => (b.corp ? 1 : 0) - (a.corp ? 1 : 0) || a.name.localeCompare(b.name));
  }
  async function setMarket(docId, loc, name) {
    name = String(name || '').replace(/ \(corp market\)$/, '');
    if (!loc) { await db.doc(USER + '/' + docId).delete(); return; }
    const prev = (await getDoc(USER + '/' + docId)) || {};
    await db.doc(USER + '/' + docId).set(prev.loc === String(loc) ? prev : { loc: String(loc), name, at: null, since: null, orders: 0, types: {}, sold: {} });
    say('Reading the ' + name.split(' - ')[0] + ' market…');
    const chars = Object.values((await authDoc()).chars), L = (await getDoc('library/main')) || {};
    try { await syncStructureMarket(docId, chars, new Set([...Object.keys(L.items || {}), ...Object.keys(L.recipes || {})])); say(name.split(' - ')[0] + ' market added.'); }
    catch (e) { say('Couldn’t read that market: ' + e.message); }
    applyLabels();
  }
  async function openMarkets() {
    let pn = document.getElementById('desk-mk');
    if (pn) { pn.remove(); return; }
    pn = document.createElement('div'); pn.id = 'desk-mk';
    const choices = await marketChoices(), cur = await Promise.all(SLOTS.map(([d]) => getDoc(USER + '/' + d)));
    // Each slot is a button that opens a searchable list inside the panel (the system drop-down opened in odd places)
    const lists = SLOTS.map(([d], i) => (cur[i] && cur[i].loc && !choices.some((c) => c.id === String(cur[i].loc)) ? [{ id: String(cur[i].loc), name: cur[i].name || 'Location ' + cur[i].loc }] : []).concat(choices));
    const sel = SLOTS.map(([d], i) => (cur[i] && cur[i].loc ? String(cur[i].loc) : ''));
    let open = -1, q = '';
    const nameOf = (i, id) => { const c = lists[i].find((x) => x.id === id); return c ? c.name : 'None'; };
    function draw() {
      pn.innerHTML = `<div class="mk-h"><b>Markets to watch</b><button type="button" data-mk="close" aria-label="Close">×</button></div>
        <p>Jita 4-4 and Amarr are always included. Pick up to two more markets where you buy and sell, such as your home station or a nullsec market hub. Prices update every hour; for structures, the app also tracks what sells.</p>
        ${SLOTS.map(([d], i) => `<div class="mk-slot"><span class="mk-l">Market ${i + 1}</span>
          <button type="button" class="mk-pick" data-mk-open="${i}" aria-expanded="${open === i}"><span>${esc(nameOf(i, sel[i]))}</span><span aria-hidden="true">${open === i ? '▴' : '▾'}</span></button>
          ${open === i ? `<input type="text" class="mk-q" placeholder="Filter, e.g. WQH or Jita" value="${esc(q)}" autocomplete="off" spellcheck="false">
            <div class="mk-list" role="listbox">${[{ id: '', name: 'None' }].concat(lists[i]).filter((c) => !q || c.id === '' || c.name.toLowerCase().includes(q.toLowerCase()))
              .map((c) => `<button type="button" role="option" data-mk-pick="${c.id}" aria-selected="${sel[i] === c.id}">${esc(c.name)}</button>`).join('') || '<span class="mk-none">No match</span>'}</div>` : ''}</div>`).join('')}
        <p class="mk-note">The list shows the corporation’s markets first, then every station and structure where your characters have items or jobs. Structure markets need one of your characters to have docking access there.</p>`;
      const qi = pn.querySelector('.mk-q'); if (qi) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
    }
    draw();
    document.body.appendChild(pn);
    { const bar = document.getElementById('desk-bar'); pn.style.bottom = ((bar ? bar.offsetHeight : 32) + 8) + 'px'; }
    pn.addEventListener('click', (e) => {
      if (e.target.closest('[data-mk="close"]')) { pn.remove(); return; }
      const o = e.target.closest('[data-mk-open]'); if (o) { const i = +o.dataset.mkOpen; open = open === i ? -1 : i; q = ''; draw(); return; }
      const pk = e.target.closest('[data-mk-pick]'); if (!pk || open < 0) return;
      const i = open, id = pk.dataset.mkPick, other = sel[1 - i];
      if (id && other === id) { say('That market is already Market ' + (2 - i) + '.'); return; }
      sel[i] = id; open = -1; q = ''; draw();
      setMarket(SLOTS[i][0], id, nameOf(i, id));
    });
    pn.addEventListener('input', (e) => { if (e.target.classList.contains('mk-q')) { q = e.target.value; draw(); } });
    pn.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (open >= 0) { open = -1; draw(); } else pn.remove(); } });
  }

  /* The ledger page was written for one player and names "HY-RWO" and "UALX-3" in its labels; show your own markets' names instead */
  let LBL = [];
  async function applyLabels() {
    const docs = await Promise.all(SLOTS.map(([d]) => getDoc(USER + '/' + d)));
    LBL = [];
    SLOTS.forEach(([d, short, full], i) => {
      const doc = docs[i], nm = doc && doc.name, sh = nm ? nm.split(' - ')[0] : 'Market ' + (i + 1);
      if (nm === full) return;
      LBL.push([full, nm || sh], [short, sh]);
    });
    relabel(document.getElementById('app') || document.body);
  }
  function relabelText(s) { for (const [a, b] of LBL) if (s.includes(a)) s = s.split(a).join(b); return s; }
  function relabel(root) {
    if (!LBL.length || !root) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = w.currentNode; n; n = w.nextNode()) {
      if (n.nodeType === 3) { if (/HY-RWO|UALX-3/.test(n.nodeValue)) n.nodeValue = relabelText(n.nodeValue); }
      else if (n.title && /HY-RWO|UALX-3/.test(n.title)) n.title = relabelText(n.title);
    }
  }
  new MutationObserver((ms) => { if (!LBL.length) return; for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1 && !['desk-bar', 'desk-mk', 'desk-lock', 'tour', 'desk-skin', 'desk-income', 'desk-ore'].includes(n.id) && !(n.closest && n.closest('#desk-mk,#desk-bar'))) relabel(n); else if (n.nodeType === 3 && /HY-RWO|UALX-3/.test(n.nodeValue)) n.nodeValue = relabelText(n.nodeValue); })
    .observe(document.documentElement, { childList: true, subtree: true });

  /* ---------- the Characters strip in the bottom bar ---------- */
  function say(t) { state.msg = t; renderPanel(); const m = document.querySelector('#desk-lock .lk-msg'); if (m) m.textContent = t; }
  /* A bright strip across the top of the window while any character is missing a permission (until "Later") */
  let permLater = false;
  function permBanner(names) {
    let el = document.getElementById('desk-perm');
    if (!names.length || permLater) { if (el) { el.remove(); document.body.style.paddingTop = ''; } if (window.ledgerIncome) window.ledgerIncome.place(); return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'desk-perm'; el.setAttribute('role', 'alert');
      el.addEventListener('click', (e) => {
        if (e.target.closest('[data-perm="go"]')) openRelog();
        else if (e.target.closest('[data-perm="later"]')) { permLater = true; permBanner([]); }
      });
      document.body.appendChild(el);
    }
    const list = names.length > 3 ? names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more' : names.join(', ');
    el.innerHTML = `<span class="pb-ic" aria-hidden="true">⚠</span><span class="pb-t"><b>${names.length === 1 ? '1 character needs' : names.length + ' characters need'} one more permission</b> · ${list.replace(/</g, '&lt;')} ${names.length === 1 ? 'has' : 'have'} to log in again so the Income page can read ${names.length === 1 ? 'its wallet and mining ledger' : 'their wallets and mining ledgers'}.</span>` +
      `<button type="button" data-perm="go">Update permissions</button><button type="button" data-perm="later" class="pb-later">Later</button>`;
    document.body.style.paddingTop = el.offsetHeight + 'px';
    if (window.ledgerIncome) window.ledgerIncome.place();
  }

  async function renderPanel() {
    const el = document.getElementById('desk-eve'); if (!el || !db) return;
    const a = await authDoc(), cs = Object.values(a.chars);
    const nRelog = cs.filter(needsRelog).length;
    permBanner(cs.filter(needsRelog).map((c) => c.name));
    if (window.ledgerNav) window.ledgerNav.update({ busy: state.busy, chars: cs.length });   // Add character, Markets and Sync live in the menu on the left
    el.innerHTML = (nRelog ? `<button type="button" data-eve="relog" class="dk-relog" title="Some characters need logging in again to allow wallet access">⚠ Update permissions (${nRelog})</button>` : '') +
      (cs.length ? cs.map((c) => `<span class="dk-chip${needsRelog(c) ? ' dk-old' : ''}"${needsRelog(c) ? ' title="Needs logging in again for new permissions"' : ''}>${needsRelog(c) ? '⚠ ' : ''}${c.name.replace(/</g, '&lt;')}<button type="button" data-eve="rm" data-id="${c.id}" title="Remove ${c.name.replace(/"/g, '')}">×</button></span>`).join('') : '') +
      `<span class="dk-msg" title="${(state.msg || '').replace(/"/g, '')}">${(state.msg || (state.last ? 'Last sync ' + new Date(state.last).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')).replace(/</g, '&lt;')}</span>`;
  }

  async function start() {
    db = await window.claude.use('db');
    const bar = document.getElementById('desk-bar');
    if (bar && !document.getElementById('desk-eve')) {
      const box = document.createElement('div'); box.id = 'desk-eve';
      bar.insertBefore(box, bar.children[1] || null);
      const st = document.createElement('style');
      st.textContent = '#desk-eve{display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1 1 auto;min-width:0}#desk-eve>*{flex-shrink:0;white-space:nowrap}#desk-eve>.dk-msg{flex:1 1 160px;flex-shrink:1}.dk-chip{white-space:nowrap;display:inline-flex;align-items:center;gap:2px;border:1px solid var(--line,#25313c);border-radius:999px;padding:1px 2px 1px 8px;color:var(--fg,#dde5ec)}' +
        '.dk-chip button{border:0!important;padding:0 6px!important}.dk-msg{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '#desk-mk{position:fixed;right:12px;bottom:40px;z-index:60;width:min(440px,calc(100vw - 24px));background:var(--panel,#151d24);color:var(--fg,#dbe4ea);border:1px solid var(--line,#2a3743);border-radius:10px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,.35);font:13px/1.45 system-ui,sans-serif}' +
        '#desk-mk .mk-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}#desk-mk .mk-h button{border:0;background:none;color:inherit;font-size:18px;cursor:pointer}' +
        '#desk-mk p{margin:4px 0 10px;color:var(--muted,#8597a6)}#desk-mk label{display:grid;gap:4px;margin-bottom:10px;font-weight:600}#desk-mk .mk-note{font-size:12px}' +
        '#desk-relog{position:fixed;left:calc(var(--nav-w,0px) + 12px);bottom:40px;z-index:61;width:min(420px,calc(100vw - 24px));background:var(--panel,#151d24);color:var(--fg,#dbe4ea);border:1px solid #e8a33d;border-radius:10px;padding:12px 14px;box-shadow:0 12px 32px rgba(0,0,0,.35);font:13px/1.45 system-ui,sans-serif;display:grid;gap:8px}' +
        '#desk-relog .mk-h{display:flex;justify-content:space-between;align-items:center}#desk-relog .mk-h button{border:0;background:none;color:inherit;font-size:18px;cursor:pointer}#desk-relog p{margin:0;color:var(--muted,#8597a6)}#desk-relog .mk-note{font-size:12px}' +
        '#desk-relog .rl-btn{text-align:left;padding:8px 10px;border-radius:6px;border:1px solid var(--accent,#5fb4d9);background:var(--panel2,#1b252e);color:inherit;font:inherit;cursor:pointer}#desk-relog .rl-btn:disabled{opacity:.5;cursor:wait}#desk-relog .rl-done{padding:4px 10px;color:var(--done,#5cc48a)}' +
        '.dk-relog{border-color:#e8a33d!important;background:#e8a33d!important;color:#1a1206!important;font-weight:700;animation:dkPulse 1.6s ease-in-out infinite}.dk-chip.dk-old{border-color:#e8a33d;background:rgba(232,163,61,.15);color:#f0b95a;font-weight:600}' +
        '@keyframes dkPulse{0%,100%{box-shadow:0 0 0 0 rgba(232,163,61,.7)}50%{box-shadow:0 0 0 6px rgba(232,163,61,0)}}' +
        '#desk-perm{position:fixed;left:0;right:0;top:0;z-index:70;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;padding:10px 16px;background:linear-gradient(90deg,#b8741c,#e8a33d);color:#1a1206;font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.35)}' +
        '#desk-perm .pb-ic{font-size:20px}#desk-perm .pb-t{flex:1 1 320px}#desk-perm button{font:600 13px system-ui,sans-serif;padding:6px 14px;border-radius:6px;border:1px solid #1a1206;background:#1a1206;color:#f6d38a;cursor:pointer}#desk-perm .pb-later{background:transparent;color:#1a1206}' +
        '@media (prefers-reduced-motion:reduce){.dk-relog{animation:none}}' +
        '#desk-mk{max-height:calc(100vh - 60px);overflow-y:auto}#desk-mk .mk-slot{display:grid;gap:4px;margin-bottom:10px}#desk-mk .mk-l{font-weight:600}' +
        '#desk-mk .mk-pick{display:flex;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:6px 8px;border-radius:6px;border:1px solid var(--line,#2a3743);background:var(--panel2,#1b252e);color:inherit;font:inherit;cursor:pointer}#desk-mk .mk-pick span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
        '#desk-mk .mk-q{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;border:1px solid var(--accent,#5fb4d9);background:var(--bg,#0e1419);color:inherit;font:inherit}' +
        '#desk-mk .mk-list{max-height:240px;overflow-y:auto;border:1px solid var(--line,#2a3743);border-radius:6px;background:var(--panel2,#1b252e)}#desk-mk .mk-list button{display:block;width:100%;text-align:left;border:0;background:none;color:inherit;font:inherit;padding:6px 10px;cursor:pointer}' +
        '#desk-mk .mk-list button:hover{background:color-mix(in srgb,var(--accent,#5fb4d9) 18%,transparent)}#desk-mk .mk-list button[aria-selected=true]{color:var(--accent,#5fb4d9);font-weight:600}#desk-mk .mk-none{display:block;padding:8px 10px;color:var(--muted,#8597a6)}';
      document.head.appendChild(st);
      box.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-eve]'); if (!b) return;
        if (b.dataset.eve === 'add') addCharacter().catch((x) => say('Login failed: ' + (x && x.message || x)));
        else if (b.dataset.eve === 'sync') syncAll(true);
        else if (b.dataset.eve === 'rm') removeCharacter(b.dataset.id);
        else if (b.dataset.eve === 'markets') openMarkets();
        else if (b.dataset.eve === 'relog') openRelog();
      });
    }
    renderPanel();
    applyLabels();
    const lk = document.createElement('style');
    lk.textContent = '#desk-lock{position:fixed;inset:0;z-index:100;display:grid;place-items:center;background:var(--bg,#0e1419);color:var(--fg,#dbe4ea);font:15px/1.5 system-ui,sans-serif}' +
      '#desk-lock .lk{max-width:440px;padding:32px;text-align:center;border:1px solid var(--line,#2a3743);border-radius:12px;background:var(--panel,#151d24)}#desk-lock h2{margin:0 0 8px;font:600 22px var(--display,system-ui)}' +
      '#desk-lock .lk-who{color:var(--muted,#8597a6);margin:0 0 20px}#desk-lock .lk-btn{font:600 15px system-ui;padding:10px 20px;border-radius:8px;border:0;background:var(--accent,#5fb4d9);color:var(--accent-ink,#06141c);cursor:pointer}' +
      '#desk-lock .lk-msg{margin:16px 0 0;font-size:13px;color:var(--warn,#e07a5f);min-height:1em}';
    document.head.appendChild(lk);
    await renderLock();
    const h = await getDoc('data/users/me/hangar');
    const age = h && h.syncedAt ? Date.now() - Date.parse(h.syncedAt) : Infinity;
    if (h && h.syncedAt) state.last = Date.parse(h.syncedAt);
    // what's already fresh doesn't need reading again at startup
    const lib0 = await getDoc('library/main'), fees0 = await getDoc(USER + '/fees');
    const pAt = lib0 && lib0.prices && Date.parse(lib0.prices.updated || ''), fAt = fees0 && Date.parse(fees0.at || '');
    if (pAt) lastRun.markets = pAt; if (fAt) lastRun.fees = fAt;
    setTimeout(() => { if (age > 10 * 60 * 1000 || Date.now() - lastRun.markets > MARKET_EVERY || Date.now() - lastRun.fees > FEES_EVERY) syncAll(false); }, 1500);
    setInterval(() => syncAll(false), SYNC_EVERY);
    setTimeout(checkUpdate, 8000);
    setInterval(checkUpdate, UPDATE_EVERY);
  }

  setTimeout(() => { syncTree(false).catch(() => {}); }, 4000);
  // names for characters, corporations and items (wallet details on the Income page), cached
  async function entityNames(ids) {
    const cache = (await getDoc('desktop/entnames')) || {};
    const want = [...new Set(ids.map(String))].filter((k) => !cache[k] && +k > 0 && +k < 2147483647);
    const look = async (part) => {
      if (!part.length) return;
      try {
        const r = await httpFetch(ESI + '/universe/names/', { method: 'POST', headers: { 'User-Agent': UA, 'Content-Type': 'application/json' }, body: JSON.stringify(part.map(Number)) });
        if (r.ok) { for (const n of await r.json()) cache[String(n.id)] = n.name; return; }
      } catch (e) { /* split and retry below */ }
      if (part.length > 1) { const h = Math.ceil(part.length / 2); await look(part.slice(0, h)); await look(part.slice(h)); }
      else cache[part[0]] = '#' + part[0];
    };
    for (let i = 0; i < want.length; i += 500) await look(want.slice(i, i + 500));
    if (want.length) await db.doc('desktop/entnames').set(cache);
    const out = {}; for (const k of ids) out[k] = cache[String(k)]; return out;
  }
  window.ledgerEve = { entityNames, syncTree, orePrices, syncOrders, addItems, openMarkets, isBusy: () => state.busy, addCharacter, openRelog, sync, syncAll, syncWallet, syncMining, syncMarkets, syncFees, checkUpdate, removeCharacter, buildHangar };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 300)); else setTimeout(start, 300);
})();
