"""Fetch Jita 4-4 and Amarr VIII prices once for everyone (published hourly as the "prices" release file).

Writes prices.json: {"at": ISO time, "jita": {typeId: [sellMin, sellVolume, sellOrders, buyMax, buyVolume]}, "amarr": {...}}
for every item in src/seed/library.json, so each installed app downloads one file instead of asking Fuzzwork itself.
usage: python3 scripts/fetch_prices.py prices.json
"""
import datetime as dt
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = 'EVE Industry Ledger shared prices (github.com/Grimous2004/eve-industry-ledger)'
STATIONS = {'jita': 60003760, 'amarr': 60008494}


def fuzz(station, ids):
    out = {}
    for i in range(0, len(ids), 200):
        url = 'https://market.fuzzwork.co.uk/aggregates/?station=%d&types=%s' % (station, ','.join(ids[i:i + 200]))
        for attempt in range(3):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': UA})
                with urllib.request.urlopen(req, timeout=60) as r:
                    out.update(json.load(r))
                break
            except Exception as e:  # retry, then give up on this chunk
                if attempt == 2:
                    print('chunk failed:', e, file=sys.stderr)
                time.sleep(3)
    return out


def row(v):
    s, b = v.get('sell', {}), v.get('buy', {})
    return [float(s.get('min') or 0), round(float(s.get('volume') or 0)), int(float(s.get('orderCount') or 0)),
            float(b.get('max') or 0), round(float(b.get('volume') or 0))]


def main():
    lib = json.load(open(os.path.join(ROOT, 'src', 'seed', 'library.json'), encoding='utf-8'))
    ids = sorted({t for t in list(lib.get('items', {})) + list(lib.get('recipes', {})) if t.isdigit()}, key=int)
    out = {'at': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'source': 'market.fuzzwork.co.uk', 'ids': ','.join(ids)}
    for name, st in STATIONS.items():
        agg = fuzz(st, ids)
        out[name] = {t: row(v) for t, v in agg.items() if row(v)[1] or row(v)[4]}
        print(name, len(out[name]), 'items with orders')
    if len(out['jita']) < 500:
        raise SystemExit('too few Jita prices; not publishing')
    json.dump(out, open(sys.argv[1], 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
