"""How much of each item trades in The Forge (Jita) a day, for "Suggest to sell" in the app.

Reads the item list from prices.json (everything with Jita orders), asks ESI for each item's market history in
The Forge, and writes volume.json: {"at": ISO time, "days": 30, "forge": {typeId: [unitsPerDay, avgPrice]},
"meta": {typeId: [name, group, category]} for items the app's game data lacks}.
Run once a day by .github/workflows/volume.yml and published next to prices.json.
usage: python3 scripts/fetch_volume.py prices.json volume.json
"""
import concurrent.futures as cf
import datetime as dt
import json
import sys
import time
import urllib.error
import os
import urllib.request

UA = 'EVE Industry Ledger shared volumes (github.com/Grimous2004/eve-industry-ledger)'
URL = 'https://esi.evetech.net/latest/markets/10000002/history/?datasource=tranquility&type_id=%s'
ESI = 'https://esi.evetech.net/latest'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAYS = 30


def history(t):
    for attempt in range(6):
        try:
            req = urllib.request.Request(URL % t, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return t, json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (404, 400):
                return t, []
            wait = float(e.headers.get('Retry-After') or e.headers.get('X-Esi-Error-Limit-Reset') or 5 * (attempt + 1))
            time.sleep(min(wait, 60))
        except Exception:
            time.sleep(3 * (attempt + 1))
    return t, None


def get(path):
    for attempt in range(5):
        try:
            req = urllib.request.Request(ESI + path, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (404, 400):
                return None
            time.sleep(min(float(e.headers.get('Retry-After') or 5 * (attempt + 1)), 60))
        except Exception:
            time.sleep(3 * (attempt + 1))
    return None


def names(ids):
    """name, group and category for items the app's game data doesn't have (market-only gear)"""
    lib = json.load(open(os.path.join(ROOT, 'src', 'seed', 'library.json'), encoding='utf-8'))
    known = set(lib.get('items', {})) | set(lib.get('recipes', {}))
    want = [t for t in ids if t not in known]
    types = {}
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        for t, d in zip(want, ex.map(lambda t: get('/universe/types/%s/' % t), want)):
            if d and d.get('published', True):
                types[t] = d
    groups, cats = {}, {}
    for gid in sorted({d['group_id'] for d in types.values()}):
        groups[gid] = get('/universe/groups/%d/' % gid) or {}
    for cid in sorted({g.get('category_id') for g in groups.values() if g.get('category_id')}):
        cats[cid] = (get('/universe/categories/%d/' % cid) or {}).get('name', '')
    meta = {}
    for t, d in types.items():
        g = groups.get(d['group_id'], {})
        meta[t] = [d.get('name', ''), g.get('name', ''), cats.get(g.get('category_id'), '')]
    return meta


def main():
    prices = json.load(open(sys.argv[1], encoding='utf-8'))
    ids = set(prices.get('jita', {}))
    # plus everything with orders in The Forge, so market-only gear (faction, deadspace, implants) is covered too
    page, pages = 1, 1
    while page <= pages:
        try:
            req = urllib.request.Request(ESI + '/markets/10000002/types/?page=%d' % page, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                pages = int(r.headers.get('X-Pages') or 1)
                ids.update(str(t) for t in json.load(r))
        except Exception as e:
            print('types page', page, 'failed:', e, file=sys.stderr)
        page += 1
    ids = sorted(ids, key=int)
    cut = (dt.date.today() - dt.timedelta(days=DAYS)).isoformat()
    out, failed = {}, 0
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        for t, rows in ex.map(history, ids):
            if rows is None:
                failed += 1
                continue
            recent = [r for r in rows if r.get('date', '') >= cut]
            vol = sum(r.get('volume', 0) for r in recent)
            if not vol:
                continue
            isk = sum(r.get('volume', 0) * r.get('average', 0) for r in recent)
            out[t] = [round(vol / DAYS, 2), round(isk / vol, 2)]
    print(len(ids), 'items asked,', len(out), 'traded,', failed, 'failed')
    if len(out) < 500:
        raise SystemExit('too few items with history; not publishing')
    meta = names(sorted(out, key=int))
    print(len(meta), 'market-only items named')
    json.dump({'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'days': DAYS, 'region': 'The Forge', 'forge': out, 'meta': meta},
              open(sys.argv[2], 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
