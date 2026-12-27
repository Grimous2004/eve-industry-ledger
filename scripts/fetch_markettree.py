"""Publish the in-game market browser tree (market groups, and which group each item sits in).

Reads CCP's static data export and writes markettree.json:
  {"at": ISO time, "groups": {groupId: [name, parentId or 0]}, "types": {typeId: groupId}}
Only published items that are on the market are listed. The app sorts Market stock with it,
the same way the in-game market does (Ammunition & Charges > Hybrid Charges > ...).

usage: python3 scripts/fetch_markettree.py out.json [path to the SDE jsonl zip]
"""
import datetime
import io
import json
import sys
import urllib.request
import zipfile

SDE_URL = 'https://developers.eveonline.com/static-data/eve-online-static-data-latest-jsonl.zip'
UA = 'EVE Industry Ledger build (github.com/Grimous2004/eve-industry-ledger)'


def en(v):
    if isinstance(v, dict):
        return v.get('en') or next(iter(v.values()), '')
    return v or ''


def rows(z, name):
    entry = next((n for n in z.namelist() if n.rsplit('/', 1)[-1] == name + '.jsonl'), None)
    if not entry:
        raise SystemExit(name + '.jsonl missing; files: ' + ', '.join(z.namelist()[:60]))
    with z.open(entry) as f:
        for line in io.TextIOWrapper(f, encoding='utf-8-sig'):
            line = line.strip()
            if line:
                yield json.loads(line)


def first(rec, *keys):
    for k in keys:
        if k in rec and rec[k] is not None:
            return rec[k]
    return None


def main():
    out = sys.argv[1]
    if len(sys.argv) > 2:
        data = open(sys.argv[2], 'rb').read()
    else:
        req = urllib.request.Request(SDE_URL, headers={'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=600) as r:
            data = r.read()
    z = zipfile.ZipFile(io.BytesIO(data))
    groups = {}
    for g in rows(z, 'marketGroups'):
        gid = int(first(g, '_key', 'marketGroupID', 'id'))
        groups[gid] = [en(first(g, 'name', 'nameID', 'marketGroupName')), int(first(g, 'parentGroupID', 'parent_group_id') or 0)]
    types = {}
    for t in rows(z, 'types'):
        mg = first(t, 'marketGroupID', 'market_group_id')
        if not mg or first(t, 'published') is False:
            continue
        types[int(first(t, '_key', 'typeID', 'id'))] = int(mg)
    # ice: every item under the "Ice Ores" market group, with what one unit refines into
    def under(g, name):
        n = 0
        while g and n < 12:
            if groups.get(g, ['', 0])[0] == name:
                return True
            g = groups.get(g, ['', 0])[1]
            n += 1
        return False
    ice_ids = {t for t, g in types.items() if under(g, 'Ice Ores')}
    ore_ids = {t for t, g in types.items() if under(g, 'Raw Materials') and not under(g, 'Ice Ores')}
    names, vols, portions = {}, {}, {}
    for t in rows(z, 'types'):
        tid = int(first(t, '_key', 'typeID', 'id'))
        names[tid] = en(first(t, 'name', 'typeName'))
        if tid in ice_ids or tid in ore_ids:
            vols[tid] = first(t, 'volume')
            portions[tid] = first(t, 'portionSize')
    ice, ores = [], []
    for m in rows(z, 'typeMaterials'):
        tid = int(first(m, '_key', 'typeID', 'id'))
        if tid not in ice_ids and tid not in ore_ids:
            continue
        mats = {}
        for x in first(m, 'materials') or []:
            mats[str(int(first(x, 'materialTypeID', 'typeID')))] = int(first(x, 'quantity'))
        (ice if tid in ice_ids else ores).append({'id': tid, 'name': names.get(tid, ''), 'vol': vols.get(tid), 'portion': portions.get(tid), 'group': groups.get(types[tid], [''])[0], 'mats': mats})
    mat_names = {k: names.get(int(k), '') for i in ice + ores for k in i['mats']}
    if len(groups) < 500 or len(types) < 5000:
        raise SystemExit(f'too little data: {len(groups)} groups, {len(types)} types')
    doc = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'), 'groups': groups, 'types': types,
           'ice': sorted(ice, key=lambda i: i['name']), 'ores': sorted(ores, key=lambda i: i['name']), 'iceMats': mat_names}
    with open(out, 'w') as f:
        json.dump(doc, f, separators=(',', ':'))
    tops = sorted(n for n, p in groups.values() if not p)
    print(f'{len(groups)} market groups, {len(types)} items, {len(ice)} ice types; top level: ' + ', '.join(tops))


if __name__ == '__main__':
    main()
