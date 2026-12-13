"""Builds src/data/supply-lists.json from the owner's real supply lists (2026-12-06):
M102 inventory PDF (per-compartment par / on hand) and the Station 2 cycle-count sheet.
Usage: python3 -I scripts/build-supply-lists.py m102.json st2_rows.json m101.json st1.json > src/data/supplyLists.ts
(m102.json = rows parsed from the PDF; st2_rows.json = table rows from the .xls;
 m101.json = rows from the M101 supply PDF (owner 2026-12-12), same shape as m102.json, names already matched to the catalog)
OWNER 2026-12-12: M101 = ONLY what is on the M101 sheet, organized like M102 (same areas / compartment names and order);
"M102 Fridge" on the M101 sheet = "M101 Fridge".
st1.json = [{name, part, onHand}] from the Station 1 "Supply Room Inventory" report (owner 2026-12-13; no shelves, no par columns),
every name must already be a known supply."""
import json, re, sys

m102_rows = json.load(open(sys.argv[1]))
st2_rows = json.load(open(sys.argv[2]))

DRUGS = {'afrin', 'atropine', 'calcium chloride', 'epi 1:10000', 'lidocaine', 'narcan', 'sodium bicarb', 'adenosine',
         'albuterol', 'amiodarone', 'aspirin', 'atrovent', 'diphenhydramine', 'droperidol', 'epi 1:1000', 'labetalol',
         'magnesium sulfate', 'nitro sl', 'oral glucose', 'solu-medrol', 'terbutaline', 'tetracaine', 'txa', 'zofran',
         'zofran odt', 'diltiazem 50mg', 'rocuronium 100mg, 10ml vial (10/bx) refrigeration required', 'cyanokit',
         'dextrose 10%', 'ofirmev', 'epi 1:1 vial (25 pack)'}
# keep the ids the app already uses for these (FDA recognition, tests)
KEEP = {'zofran': 'prod-zofran', 'epi 1:10000': 'prod-epi', 'iv catheter 16g': 'prod-iv16', 'iv catheter 18g': 'prod-iv18', 'nasal cannula': 'prod-nc'}

def key(name):
    k = re.sub(r'\s+', ' ', name.strip().lower())
    k = re.sub(r'\s*-+\s*', '-', k)
    return k

products, by_key = [], {}
def product(name, part='', upc=''):
    k = key(name)
    if k in by_key:
        p = by_key[k]
        if upc and not p['upc']: p['upc'] = upc
        return p['id']
    pid = KEEP.get(k) or 'prod-' + re.sub(r'[^a-z0-9]+', '-', k).strip('-')[:40]
    while any(x['id'] == pid for x in products): pid += 'x'
    p = {'id': pid, 'name': re.sub(r'\s+', ' ', name.strip()), 'part': part.strip(), 'upc': upc.strip(), 'drug': k in DRUGS}
    products.append(p); by_key[k] = p
    return pid

AREAS = ['Inside', 'Outside', 'Red Bag', 'Monitor']  # owner 2026-12-06: checkoff grouped Inside / Outside / Red Bag / Monitor
def section_name(t, loc):
    t = t.replace('*', '').strip(); loc = re.sub(r'\s*\*\s*', '', loc).strip()
    if t == 'Inside' and loc == 'Lifepak Monitor': return 'Monitor', loc
    return t, loc

m102 = []
for r in m102_rows:
    if 'NO LONGER STOCKED' in r['desc']: continue
    if r['type'].startswith('Location Type'):  # header merged into the first row
        r = {**r, 'type': 'Inside', 'loc': 'Cabinet A', 'desc': '3 way stop cock', 'part': '1811-03456', 'par': '1', 'oh': '1'}
    area, sec = section_name(r['type'], r['loc'])
    if not m102 or m102[-1]['section'] != sec: m102.append({'area': area, 'section': sec, 'items': []})
    pid = product(r['desc'], r['part'])
    m102[-1]['items'].append({'productId': pid, 'par': int(r['par']), 'onHand': int(r['oh'])})

st2 = []
for c in st2_rows:
    if len(c) < 5 or not c[0].startswith('FS2'): continue
    m = re.match(r'FS2 CLOSET (\d+), SHELF (\d+), LOCATION (\w+)', c[0])
    sec = f'Closet {m[1]} · Shelf {m[2]}'
    if not st2 or st2[-1]['section'] != sec: st2.append({'section': sec, 'items': []})
    pid = product(c[1], c[2], c[3])
    if any(i['productId'] == pid for s in st2 for i in s['items']): raise SystemExit(f'duplicate at Station 2: {c[1]}')
    st2[-1]['items'].append({'productId': pid, 'onHand': int(c[4].replace(',', '') or 0), 'bin': m[3]})

m101 = []
if len(sys.argv) > 3:
    order = [g['section'] for g in sorted(m102, key=lambda g: AREAS.index(g['area']))]
    for r in json.load(open(sys.argv[3])):
        if 'NO LONGER STOCKED' in r['desc']: continue
        area, sec = section_name(r['type'], r['loc'])
        k = key(r['desc'])
        if k not in by_key: raise SystemExit(f'M101: {r["desc"]} is not a known supply (match it first)')
        if not m101 or m101[-1]['section'] != (sec.replace('M102', 'M101')): m101.append({'area': area, 'section': sec.replace('M102', 'M101'), 'like': sec, 'items': []})
        m101[-1]['items'].append({'productId': product(r['desc']), 'par': int(r['par']), 'onHand': int(r['oh'])})
    m101.sort(key=lambda g: (AREAS.index(g['area']), order.index(g['like']) if g['like'] in order else 999))
    for g in m101: del g['like']

station1 = []
if len(sys.argv) > 4:
    sq = lambda t: re.sub(r'[^a-z0-9]', '', t.lower())
    by_sq = {sq(p['name']): p for p in products}
    by_part = {p['part'].lower(): p for p in products if p['part']}
    for r in json.load(open(sys.argv[4])):
        p = by_key.get(key(r['name'])) or by_sq.get(sq(r['name'])) or by_part.get(r['part'].strip().lower())
        if not p: raise SystemExit(f'Station 1: {r["name"]} is not a known supply (match it first)')
        if any(i['productId'] == p['id'] for i in station1): raise SystemExit(f'duplicate at Station 1: {r["name"]}')
        station1.append({'productId': p['id'], 'onHand': r['onHand']})
    station1.sort(key=lambda i: next(p['name'].lower() for p in products if p['id'] == i['productId']))

print('''// GENERATED by scripts/build-supply-lists.py from the owner's real lists (2026-12-06):
// M102 inventory (par / on hand per compartment), the Station 2 cycle-count sheet, the M101 supply sheet (2026-12-12)
// and the Station 1 supply room report (2026-12-13).
// Quantities are a starting point for the demo. Do not edit by hand; rerun the script.
export interface SupplyListProduct { id: string; name: string; part: string; upc: string; drug: boolean }
export interface SupplyLists {
  products: SupplyListProduct[]
  m102: { area: string; section: string; items: { productId: string; par: number; onHand: number }[] }[]
  m101: { area: string; section: string; items: { productId: string; par: number; onHand: number }[] }[]
  station2: { section: string; items: { productId: string; onHand: number; bin: string }[] }[]
  station1: { productId: string; onHand: number }[]
}
export const SUPPLY_LISTS: SupplyLists = ''' + json.dumps({'products': products, 'm102': sorted(m102, key=lambda g: AREAS.index(g['area'])), 'station2': st2, 'm101': m101, 'station1': station1}, indent=1, ensure_ascii=False))
