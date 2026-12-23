"""How much of each item trades in The Forge (Jita) a day, for "Suggest to sell" in the app.

Reads the item list from prices.json (everything with Jita orders), asks ESI for each item's market history in
The Forge, and writes volume.json: {"at": ISO time, "days": 30, "forge": {typeId: [unitsPerDay, avgPrice]}}.
Run once a day by .github/workflows/volume.yml and published next to prices.json.
usage: python3 scripts/fetch_volume.py prices.json volume.json
"""
import concurrent.futures as cf
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request

UA = 'EVE Industry Ledger shared volumes (github.com/Grimous2004/eve-industry-ledger)'
URL = 'https://esi.evetech.net/latest/markets/10000002/history/?datasource=tranquility&type_id=%s'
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


def main():
    prices = json.load(open(sys.argv[1], encoding='utf-8'))
    ids = sorted(prices.get('jita', {}), key=int)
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
    json.dump({'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'days': DAYS, 'region': 'The Forge', 'forge': out},
              open(sys.argv[2], 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
