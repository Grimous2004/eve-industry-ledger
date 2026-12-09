/* Alliance Stock from the alliance contract sheet (a Google Sheet), for people whose Google account can view it.
 * - "Connect Google" signs in on Google's own page (OAuth with PKCE, read-only access to spreadsheets).
 * - Every hour, and from Sync everything, it reads the sheet and writes the ledger's picks document,
 *   the same summary the claude.ai version's daily import made (build_picks.py, ported below).
 * The sheet is only ever read. Nothing is written back to Google.
 */
(function () {
  'use strict';
  const T = window.__TAURI__;
  // Filled in when the installers are built, from the repository secrets GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
  // A desktop app's client secret isn't really secret (every installed copy has it); PKCE protects the sign-in.
  const CLIENT_ID = '__GOOGLE_CLIENT_ID__';
  const CLIENT_SECRET = '__GOOGLE_CLIENT_SECRET__';
  const PORT = 8765;
  const CALLBACK = 'http://127.0.0.1:' + PORT + '/callback';
  const SCOPES = 'openid email https://www.googleapis.com/auth/spreadsheets.readonly';
  const SHEET_ID = '1fJBFws-R9uzMs0yJUNboWNw1lEsq6h31mgfTrYN7tB8';
  const RANGES = [["'Alliance Contract Data'!A1:X", ''], ["'HY-RWO Dashboard'!A1:M", 'HY-RWO Dashboard'], ["'Deployments Dashboard'!A1:M", 'Deployments Dashboard']];
  const READ_EVERY = 60 * 60 * 1000;
  const AUTH = 'desktop/google_auth', STATUS = 'desktop/google', PICKS = 'data/users/me/picks';

  const httpFetch = (url, opts) => (T.http && T.http.fetch ? T.http.fetch(url, opts) : fetch(url, opts));
  const invoke = (c, a) => T.core.invoke(c, a);
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const randomStr = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const sha256 = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  function jwtPayload(tok) { try { const p = tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(decodeURIComponent(escape(atob(p + '==='.slice((p.length + 3) % 4))))); } catch (e) { return {}; } }

  let db = null, access = null, busy = false;
  async function getDoc(p) { const s = await db.doc(p).get(); return s.exists ? s.data() : null; }
  async function status(patch) { const cur = (await getDoc(STATUS)) || {}; const next = Object.assign(cur, patch); await db.doc(STATUS).set(next); return next; }
  const toast = (t) => { const el = document.getElementById('toast'); if (!el) return; el.textContent = t; el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => { el.hidden = true; }, 5000); };
  const say = (t) => { const m = document.querySelector('#desk-eve .dk-msg'); if (m) { m.textContent = t; m.title = t; } };

  async function tokenRequest(body) {
    const r = await httpFetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(Object.assign({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET }, body)).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description || j.error || 'Google sign-in refused (' + r.status + ')'); e.code = j.error; throw e; }
    return j;
  }

  /* ---------- sign in / out ---------- */
  async function connect() {
    if (busy) return;
    if (CLIENT_ID.startsWith('__')) { await status({ state: 'off', err: 'Google sign-in isn’t switched on in this version of the app yet. It comes with the next update.' }); toast('Google sign-in isn’t switched on in this version yet.'); return; }
    busy = true;
    try {
      const verifier = randomStr(32), challenge = b64url(await sha256(verifier)), st = randomStr(12);
      const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        response_type: 'code', client_id: CLIENT_ID, redirect_uri: CALLBACK, scope: SCOPES, state: st,
        code_challenge: challenge, code_challenge_method: 'S256', access_type: 'offline', prompt: 'consent select_account',
      }).toString();
      const wait = invoke('oauth_listen', { port: PORT, timeoutSecs: 300 });
      await T.opener.openUrl(url);
      await status({ state: 'signing-in', err: '' });
      say('Sign in with Google on the page that just opened in your browser…');
      const q = new URLSearchParams(await wait);
      if (q.get('state') !== st) throw new Error('the sign-in answer didn’t match; try again');
      if (!q.get('code')) throw new Error(q.get('error') === 'access_denied' ? 'you cancelled the Google sign-in' : 'Google didn’t send a sign-in code' + (q.get('error') ? ' (' + q.get('error') + ')' : ''));
      const tok = await tokenRequest({ grant_type: 'authorization_code', code: q.get('code'), code_verifier: verifier, redirect_uri: CALLBACK });
      if (!String(tok.scope || '').includes('spreadsheets.readonly')) throw new Error('Google sign-in finished without permission to read spreadsheets; tick the Sheets box when you connect');
      const email = jwtPayload(tok.id_token || '').email || '';
      await db.doc(AUTH).set({ refresh: tok.refresh_token, email, at: new Date().toISOString() });
      access = { token: tok.access_token, exp: Date.now() + ((tok.expires_in || 3600) - 60) * 1000 };
      await status({ state: 'connected', email, err: '', connectedAt: new Date().toISOString() });
      busy = false;
      await refresh(true);
    } catch (e) {
      await status({ state: (await getDoc(AUTH)) ? 'connected' : 'off', err: 'Couldn’t connect Google: ' + (e && e.message || e) });
      say('Google: ' + (e && e.message || e)); toast('Couldn’t connect Google: ' + (e && e.message || e));
    } finally { busy = false; }
  }
  async function disconnect() {
    const a = await getDoc(AUTH);
    if (a && a.refresh) { try { await httpFetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(a.refresh), { method: 'POST' }); } catch (e) { /* offline: Google lets the token expire */ } }
    await db.doc(AUTH).delete(); access = null;
    await db.doc(STATUS).set({ state: 'off' });
    say('Google disconnected.');
  }

  async function token() {
    if (access && Date.now() < access.exp) return access.token;
    const a = await getDoc(AUTH);
    if (!a || !a.refresh) return null;
    try {
      const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: a.refresh });
      access = { token: tok.access_token, exp: Date.now() + ((tok.expires_in || 3600) - 60) * 1000 };
      return access.token;
    } catch (e) {
      if (e.code === 'invalid_grant') { await db.doc(AUTH).delete(); await status({ state: 'off', err: 'Your Google sign-in expired or was removed. Connect Google again.' }); return null; }
      throw e;
    }
  }

  /* ---------- read the sheet ---------- */
  async function refresh(force) {
    if (busy || !db) return;
    const st = (await getDoc(STATUS)) || {};
    if (!force && st.readAt && Date.now() - Date.parse(st.readAt) < READ_EVERY - 60000) return;
    busy = true;
    try {
      const tk = await token(); if (!tk) return;
      say('Reading the alliance contract sheet…');
      const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + SHEET_ID + '/values:batchGet?' +
        RANGES.map(([r]) => 'ranges=' + encodeURIComponent(r)).join('&') + '&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE';
      const r = await httpFetch(url, { headers: { Authorization: 'Bearer ' + tk } });
      const j = await r.json().catch(() => ({}));
      if (r.status === 403 || r.status === 404) {
        const why = JSON.stringify(j.error || {});
        const msg = /SERVICE_DISABLED|has not been used|is disabled/i.test(why)
          ? 'The Google Sheets API isn’t turned on for this app’s Google Cloud project yet.'
          : 'Your Google account' + (st.email ? ' (' + st.email + ')' : '') + ' can’t view the alliance contract sheet. Ask whoever runs the sheet to share it with that address, or connect a different Google account.';
        await status({ state: 'connected', err: msg, noAccess: !/SERVICE_DISABLED/.test(why), readAt: new Date().toISOString() });
        say('Alliance sheet: no access');
        return;
      }
      if (r.status === 401) { access = null; throw new Error('Google refused the sign-in; try again, or reconnect Google'); }
      if (!r.ok) throw new Error('Google Sheets answered ' + r.status + ' ' + ((j.error && j.error.message) || ''));
      const vr = j.valueRanges || [];
      const doc = buildPicks((vr[0] || {}).values || [], RANGES.slice(1).map(([, label], i) => [label, (vr[i + 1] || {}).values || []]));
      await db.doc(PICKS).set(doc);
      const sold = Object.values(doc.locs).reduce((a, l) => a + l.sold, 0);
      await status({ state: 'connected', err: '', noAccess: false, readAt: new Date().toISOString(), thru: doc.thru, sold });
      say('Alliance sheet read: sales through ' + doc.thru);
    } catch (e) {
      await status({ err: 'Couldn’t read the alliance sheet: ' + (e && e.message || e), readAt: new Date().toISOString() });
      say('Alliance sheet: ' + (e && e.message || e));
    } finally { busy = false; }
  }

  /* ---------- build_picks.py, in JavaScript ---------- */
  // Hull name -> text to look for in contract titles (lower case)
  const HULLS = [
    ['Nightmare', 'nightmare'], ['Rokh', 'rokh'], ['Barghest', 'barghest'], ['Raven', 'raven'],
    ['Gila', 'gila'], ['Sacrilege', 'sacrilege'], ['Jackdaw', 'jackdaw'], ['Kikimora', 'kikimora'],
    ['Thrasher', 'thrasher'], ['Dominix', 'domi'], ['Myrmidon', 'myrm'], ['Loki', 'loki'],
    ['Legion', 'legion'], ['Vulture', 'vulture'], ['Claymore', 'claymore'], ['Damnation', 'damnation'],
    ['Stork', 'stork'], ['Bifrost', 'bifrost'], ['Scorpion', 'scorp'], ['Stormbringer', 'stormbringer'],
    ['Broadsword', 'broadsword'], ['Devoter', 'devoter'], ['Tengu', 'teng'], ['Rapier', 'rapier'],
    ['Huginn', 'huginn'], ['Lachesis', 'lachesis'], ['Curse', 'curse'], ['Rook', 'rook'],
    ['Keres', 'keres'], ['Kitsune', 'kitsune'], ['Hyena', 'hyena'], ['Sentinel', 'sentinel'],
    ['Confessor', 'confessor'], ['Purifier', 'purifier'], ['Hound', 'hound'], ['Zarmazd', 'zarmazd'],
    ['Scimitar', 'scimitar'], ['Oneiros', 'oneiros'], ['Kirin', 'kirin'], ['Deacon', 'deacon'],
    ['Harbinger Navy Issue', 'harb'], ['Vagabond', 'vagabond'], ['Vedmak', 'vedmak'],
    ['Drake Navy Issue', 'drake'], ['Onyx', 'onyx'], ['Crusader', 'crusader'], ['Claw', 'klaw'],
    ['Stiletto', 'stiletto'], ['Malediction', 'malediction'], ['Flycatcher', 'flycatcher'],
    ['Sabre', 'sabre'], ['Heretic', 'heretic'], ['Eris', 'eris'], ['Enyo', 'enyo'], ['Hawk', 'hawk'],
    ['Retribution', 'retribution'], ['Vengeance', 'vengeance'], ['Wolf', 'wolf'], ['Ishkur', 'ishkur'],
    ['Harpy', 'harpy'], ['Jaguar', 'jaguar'], ['Manticore', 'manticore'], ['Nemesis', 'nemesis'],
    ['Prospect', 'prospect'], ['Falcon', 'falcon'], ['Pilgrim', 'pilgrim'], ['Arazu', 'arazu'],
    ['Ishtar', 'ishtar'], ['Zealot', 'zealot'], ['Taranis', 'taranis'], ['Pontifex', 'pontifex'],
    ['Magus', 'magus'], ['Paladin', 'paladin'], ['Hulk', 'hulk'], ['Maulus', 'maulus'],
    ['Griffin', 'griffin'], ['Rifter', 'rifter'], ['Vigil', 'vigil'],
  ];
  const DAYS = 30;
  const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? m[0] : null; }; // 'YYYY-MM-DD' compares as text
  const num = (s) => { const v = parseFloat(String(s == null ? '' : s).replace(/,/g, '')); return isFinite(v) ? v : 0; };
  const hullOf = (title) => { const t = String(title || '').toLowerCase(); for (const [n, term] of HULLS) if (t.includes(term)) return n; return null; };
  const minusDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);

  function buildPicks(raw, dashboards) {
    if (!raw.length) throw new Error('the contract tab came back empty');
    const head = raw[0], rows = raw.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] == null ? '' : r[i]])));
    const seen = [];
    for (const r of rows) { const a = day(r.date_accepted), b = day(r.date_issued); if (a) seen.push(a); if (b) seen.push(b); }
    if (!seen.length) throw new Error('the contract tab has no dates');
    const thru = seen.sort().pop(), start = minusDays(thru, DAYS);
    const locs = {};
    const loc = (id) => locs[id] || (locs[id] = { hulls: {}, sold: 0, unmatched: {} });
    const hull = (l, n) => l.hulls[n] || (l.hulls[n] = { sales: [], onContract: 0, listPrices: [], target: 0, rows: [] });
    for (const r of rows) {
      if (r.type !== 'item_exchange') continue;
      const lid = String(r.start_location_id || '').trim(); if (!lid) continue;
      const name = hullOf(r.title), st = r.status;
      if (st === 'finished') {
        const d = day(r.date_accepted); if (!d || d <= start) continue;
        const l = loc(lid); l.sold += 1;
        if (!name) { const k = (String(r.title || '').trim() || '(no title)').slice(0, 60); l.unmatched[k] = (l.unmatched[k] || 0) + 1; continue; }
        hull(l, name).sales.push([d, num(r.price)]);
      } else if (st === 'outstanding') {
        const exp = day(r.date_expired);
        if (name && exp && exp >= thru) { const h = hull(loc(lid), name); h.onContract += 1; h.listPrices.push(num(r.price)); }
      }
    }
    for (const [label, drows] of dashboards) {
      for (const r of drows) {
        if (r.length < 13 || !/^\d+$/.test(String(r[12]).trim())) continue;
        const lbl = r[0], target = num(r[2]), lid = String(r[12]).trim();
        const terms = r.slice(5, 8).map((x) => String(x == null ? '' : x).trim().toLowerCase()).filter(Boolean);
        if (!target || !terms.length) continue;
        let name = null;
        for (const m of terms) { // first match term that names a hull ("ni", "lx", "dps" etc. never do)
          for (const [hn, ht] of HULLS) if (m.startsWith(ht) || (m.length >= 4 && ht.startsWith(m))) { name = hn; break; }
          if (name) break;
        }
        if (!name) continue;
        if (label) loc(lid).label = label;
        const h = hull(loc(lid), name); h.target += target; h.rows.push(lbl);
      }
    }
    const out = {};
    for (const [id, l] of Object.entries(locs)) {
      if (!Object.keys(l.hulls).length) continue;
      for (const h of Object.values(l.hulls)) {
        const lp = h.listPrices.sort((a, b) => a - b); delete h.listPrices;
        h.listLow = lp.length ? lp[0] : 0;
        h.sales.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1]));
      }
      l.unmatched = Object.entries(l.unmatched).sort((a, b) => b[1] - a[1]).slice(0, 15);
      out[id] = l;
    }
    return { thru, days: DAYS, locs: out, source: '[5IGMA] Alliance Contract Tracking (Google Sheet)', updatedAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
  }

  /* ---------- buttons on the Alliance Stock tab ---------- */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-gs]'); if (!b) return;
    e.preventDefault();
    if (b.dataset.gs === 'connect') connect();
    else if (b.dataset.gs === 'disconnect') disconnect();
    else if (b.dataset.gs === 'read') refresh(true);
  });

  async function start() {
    db = await window.claude.use('db');
    const a = await getDoc(AUTH), st = await getDoc(STATUS);
    if (!st) await db.doc(STATUS).set({ state: a ? 'connected' : 'off' });
    else if (st.state === 'signing-in') await status({ state: a ? 'connected' : 'off' });
    setTimeout(() => refresh(false), 5000);
    setInterval(() => refresh(false), 10 * 60 * 1000);
  }

  window.ledgerSheet = { connect, disconnect, refresh, buildPicks };
  if (T) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(start, 400)); else setTimeout(start, 400); }
})();
