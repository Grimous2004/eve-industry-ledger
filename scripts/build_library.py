"""Build the app's game data (src/seed/library.json) from CCP's static data export.

Every published blueprint and reaction formula becomes a recipe: materials, output, time, skills,
copy time, and for T2 items where they're invented from. Every product and material becomes an item
with its name, volume (packaged for ships) and group. Hand-made entries already in the seed are kept
as they are; only missing ones are added.

usage: python3 scripts/build_library.py [path to the SDE jsonl zip]   (downloads it when no path is given)
"""
import io
import json
import os
import sys
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

SDE_URL = 'https://developers.eveonline.com/static-data/eve-online-static-data-latest-jsonl.zip'
ESI = 'https://esi.evetech.net/latest'
UA = 'EVE Industry Ledger build (github.com/Grimous2004/eve-industry-ledger)'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = os.path.join(ROOT, 'src', 'seed', 'library.json')
REPORT = os.path.join(ROOT, 'scripts', 'library_report.txt')

SHIP, MODULE, CHARGE, DRONE, FIGHTER, COMMODITY, MATERIAL, SUBSYSTEM = 6, 7, 8, 18, 87, 17, 4, 32


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()


def en(v):
    if isinstance(v, dict):
        return v.get('en') or next(iter(v.values()), '')
    return v or ''


def key(rec):
    for k in ('_key', 'typeID', 'groupID', 'categoryID', 'id'):
        if k in rec:
            return int(rec[k])
    raise KeyError('no key in ' + str(rec)[:200])


def load_table(z, name):
    entry = next((n for n in z.namelist() if n.rsplit('/', 1)[-1] == name + '.jsonl'), None)
    if not entry:
        raise SystemExit(name + '.jsonl is missing from the SDE download; files: ' + ', '.join(z.namelist()[:40]))
    out = {}
    with z.open(entry) as f:
        for line in io.TextIOWrapper(f, encoding='utf-8-sig'):
            line = line.strip()
            if line:
                rec = json.loads(line)
                out[key(rec)] = rec
    return out


def sentence(s):
    return s[:1].upper() + s[1:].lower() if s else s


def main():
    raw = open(sys.argv[1], 'rb').read() if len(sys.argv) > 1 else get(SDE_URL)
    z = zipfile.ZipFile(io.BytesIO(raw))
    types, groups, cats, bps = (load_table(z, n) for n in ('types', 'groups', 'categories', 'blueprints'))
    sample = {'type': next(iter(types.values())), 'group': next(iter(groups.values())), 'blueprint': next(iter(bps.values()))}

    def tname(t):
        r = types.get(int(t))
        return en(r.get('name')) if r else ''

    def gid(t):
        return int((types.get(int(t)) or {}).get('groupID') or 0)

    def cid(t):
        return int((groups.get(gid(t)) or {}).get('categoryID') or 0)

    def gname(t):
        return en((groups.get(gid(t)) or {}).get('name'))

    def published(t):
        r = types.get(int(t))
        return bool(r and r.get('published'))

    def t2(t):
        return int((types.get(int(t)) or {}).get('metaGroupID') or 0) == 2

    lib = json.load(open(SEED, encoding='utf-8')) if os.path.exists(SEED) else {'items': {}, 'recipes': {}}
    R, I = lib.setdefault('recipes', {}), lib.setdefault('items', {})
    skill_names, extra = lib.setdefault('skillNames', {}), lib.setdefault('extraNames', {})
    before_r, before_i = len(R), len(I)

    def recipe_group(t, reaction):
        g, c = gname(t), cid(t)
        if reaction:
            low = g.lower()
            for k, v in (('intermediate', 'intermediate'), ('composite', 'composite'), ('polymer', 'polymer'),
                         ('biochem', 'biochem'), ('molecular', 'molecular')):
                if k in low:
                    return 'Reaction · ' + v
            return 'Reaction · ' + low
        if c == SHIP:
            return sentence(g) + (' · T2' if t2(t) else '')
        if c == MODULE:
            return ('Rig' if 'rig' in g.lower() else 'Module') + (' · T2' if t2(t) else '')
        if c == CHARGE:
            return 'Charge' + (' · T2' if t2(t) else '')
        if c in (DRONE, FIGHTER):
            return 'Drone · ' + ('Fighter' if c == FIGHTER else sentence(g)) + (' · T2' if t2(t) else '')
        if c == SUBSYSTEM:
            return 'Subsystem'
        low = g.lower()
        if 'advanced capital' in low:
            return 'Capital T2 component'
        if 'capital' in low and 'component' in low:
            return 'Capital component'
        if low == 'construction components':
            return 'T2 component'
        if 'fuel block' in low:
            return 'Fuel block'
        if 'structure component' in low or 'protective component' in low or low.startswith('structure'):
            return 'Construction component'
        if c in (COMMODITY, MATERIAL):
            return 'Component'
        return sentence(en((cats.get(c) or {}).get('name')) or g or 'Other')

    # which T1 blueprint each T2 blueprint is invented from
    invented_from = {}
    for b in bps.values():
        inv = (b.get('activities') or {}).get('invention')
        if not inv:
            continue
        for p in inv.get('products') or []:
            invented_from[int(p['typeID'])] = (key(b), inv, p)

    want_items, ships, added = set(), set(), 0
    for b in bps.values():
        acts = b.get('activities') or {}
        rx = 'reaction' in acts
        a = acts.get('reaction') or acts.get('manufacturing')
        if not a or not a.get('products'):
            continue
        p = a['products'][0]
        t = str(p['typeID'])
        if not published(t) or not published(key(b)):
            continue
        want_items.add(t)
        for m in a.get('materials') or []:
            want_items.add(str(m['typeID']))
        if cid(t) == SHIP:
            ships.add(t)
        if t in R:
            continue
        r = {
            'bp': str(key(b)),
            'group': recipe_group(t, rx),
            'materials': [{'q': m['quantity'], 't': str(m['typeID'])} for m in a.get('materials') or []],
            'me': 0,
            'name': tname(t),
            'output': p.get('quantity', 1),
            'skills': [[str(s['typeID']), s['level']] for s in a.get('skills') or []],
            'time': a.get('time', 0),
        }
        if rx:
            r['activity'] = 'reaction'
        cp = acts.get('copying')
        if cp and not rx:
            r['cp'] = [cp.get('time', 0), b.get('maxProductionLimit', 1)]
        src = invented_from.get(key(b))
        if src:
            fb, inv, ip = src
            from_prod = ((bps.get(fb) or {}).get('activities') or {}).get('manufacturing', {}).get('products') or [{}]
            r['invent'] = {
                'fromBp': str(fb),
                'fromName': tname(from_prod[0].get('typeID', 0)) if from_prod[0] else '',
                'mats': [[str(m['typeID']), m['quantity']] for m in inv.get('materials') or []],
                'prob': ip.get('probability', 0),
                'runs': ip.get('quantity', 1),
                'skills': [[str(s['typeID']), s['level']] for s in inv.get('skills') or []],
            }
            for m in inv.get('materials') or []:
                extra.setdefault(str(m['typeID']), tname(m['typeID']))
        for s in r['skills'] + (r.get('invent') or {}).get('skills', []):
            skill_names.setdefault(s[0], tname(s[0]))
        R[t] = r
        added += 1

    # packaged volumes for ships (the static data only has assembled volume)
    def packaged(t):
        try:
            return t, json.loads(get(ESI + '/universe/types/' + t + '/')).get('packaged_volume')
        except Exception:
            return t, None

    pv = {}
    need_pv = [t for t in ships if t not in I]
    with ThreadPoolExecutor(12) as ex:
        for t, v in ex.map(packaged, need_pv):
            if v:
                pv[t] = v

    for t in want_items:
        if t in I or not types.get(int(t)):
            continue
        rec = types[int(t)]
        I[t] = {'buy': 0, 'sell': 0, 'name': tname(t), 'vol': pv.get(t) or rec.get('volume') or 0, 'group': gname(t) or 'Other'}

    lib['sde'] = {'built': __import__('datetime').datetime.utcnow().strftime('%Y-%m-%dT%H:%M:%SZ'), 'recipes': len(R), 'items': len(I)}
    json.dump(lib, open(SEED, 'w', encoding='utf-8'), separators=(',', ':'), ensure_ascii=False)
    with open(REPORT, 'w', encoding='utf-8') as f:
        f.write('recipes %d -> %d (+%d), items %d -> %d, ship packaged volumes %d\n' % (before_r, len(R), added, before_i, len(I), len(pv)))
        f.write('size %d bytes\n' % os.path.getsize(SEED))
        f.write('sample records (to check the static data layout):\n' + json.dumps(sample, ensure_ascii=False, indent=1)[:4000] + '\n')
    print(open(REPORT, encoding='utf-8').read()[:600])


if __name__ == '__main__':
    main()
