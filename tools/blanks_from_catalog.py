# Turns the catalog reads into checked blank records (step 2 of 2). docs/blankdata.js is written from the ok records.
import json, re, sys
raw = json.load(open(sys.argv[1]))
def frac(s):
    s = s.strip(); v = 0
    for t in s.replace('-', ' ').split():
        if '/' in t: a, b = t.split('/'); v += int(a) / int(b)
        else: v += int(t)
    return v
out, issues = [], []
for r in raw:
    o = r['ocr']; L = r['bottom_len']
    if not L or not o.get('thick'): issues.append((r['page'], 'no data')); continue
    ys = sorted([y for y, _ in o['thick']] + [y for y, _ in o['width']])
    rows = []
    for y in ys:
        if rows and abs(y - rows[-1][-1]) < 35: rows[-1].append(y)
        else: rows.append([y])
    rows = [sum(g) / len(g) for g in rows]

    def pick(lst, y):
        c = [v for yy, v in lst if abs(yy - y) < 40]
        return c[0] / 2.54 if c else None
    y0, y1 = rows[0], rows[-1]
    std = sorted(set([0, 6, 12, 18, 24, 36, 48, L / 2, L - 48, L - 36, L - 24, L - 18, L - 12, L - 6, L]))
    # the chart's rows go nose to tail through a fixed set of stations: 11, 13 or 15 rows name them in order
    seqs = {11: [0, 6, 12, 18, 24, 'C', 24, 18, 12, 6, 0], 13: [0, 6, 12, 18, 24, 36, 'C', 36, 24, 18, 12, 6, 0], 15: [0, 6, 12, 18, 24, 36, 48, 'C', 48, 36, 24, 18, 12, 6, 0]}
    seq = seqs.get(len(rows))
    st, notes = [], []
    for j, y in enumerate(rows):
        if seq:
            q = seq[j]; s = L / 2 if q == 'C' else (q if j < len(rows) / 2 else L - q)
        else:
            xn = (y - y0) / (y1 - y0) * L
            s = min(std, key=lambda q: abs(q - xn))
        th, wd, rk = pick(o['thick'], y), pick(o['width'], y), pick(o['rocker'], y)
        if rk is None and abs(s - L / 2) < 1: rk = 0.0
        st.append([round(s, 3), rk, th, wd])
    # fill a missing value from its neighbours (noted)
    for k in (1, 2, 3):
        for i, row in enumerate(st):
            if row[k] is None:
                a = next((st[j] for j in range(i - 1, -1, -1) if st[j][k] is not None), None)
                b = next((st[j] for j in range(i + 1, len(st)) if st[j][k] is not None), None)
                if a and b: row[k] = a[k] + (b[k] - a[k]) * (row[0] - a[0]) / (b[0] - a[0]); notes.append(f'{["","rocker","thick","width"][k]}@{row[0]:.0f} filled')
                else: notes.append(f'{["","rocker","thick","width"][k]}@{row[0]:.0f} missing')
    head = r['head']
    m = re.match(r"\s*([A-Z/ ]+?)\s+(\S+)", head)
    name = re.search(r"(\d{1,2}’\d+”\s?[A-Z]*X*)", head)
    nm = name.group(1).replace('’', "'").replace('”', '"').replace(' ', '') if name else '?'
    foam = 'EPS' if 'EPS' in head[:80] or r['page'] >= 94 else 'PU'
    rec = {'name': nm, 'kind': (m.group(1).title().strip() if m else ''), 'foam': foam, 'page': r['page'], 'len': round(L, 3),
           'deck_len': r['deck_len'], 'width': r['max_width'], 'thick': r['max_thick'], 'litres': r['litres'], 'url': r['url'],
           'st': [[s, round(a, 4) if a is not None else None, round(b, 4) if b is not None else None, round(c, 4) if c is not None else None] for s, a, b, c in st]}
    # checks against the page's own headline numbers
    mt = max((x[2] or 0) for x in st); mw = max((x[3] or 0) for x in st)
    if r['max_thick'] and abs(mt - r['max_thick']) > 0.07: notes.append(f'max thick {mt:.3f} vs {r["max_thick"]:.3f}')
    if r['max_width'] and abs(mw - r['max_width']) > 0.15: notes.append(f'max width {mw:.3f} vs {r["max_width"]:.3f}')
    if r['nat_rocker']:
        nn, tt = frac(r['nat_rocker'][0]), frac(r['nat_rocker'][1])
        if st[0][1] is not None and abs(st[0][1] - nn) > 0.07: notes.append(f'nose rocker {st[0][1]:.3f} vs {nn:.3f}')
        if st[-1][1] is not None and abs(st[-1][1] - tt) > 0.07: notes.append(f'tail rocker {st[-1][1]:.3f} vs {tt:.3f}')
    if len(st) not in (11, 13, 15): notes.append(f'{len(st)} stations')
    if notes: issues.append((r['page'], nm, notes))
    rec['notes'] = notes
    # a width at the very nose tip isn't charted on round-nosed blanks: allowed (the fit rounds the nose from 6")
    if st[0][3] is None: notes = [q for q in notes if q != 'width@0 missing']; notes.append('round nose (no tip width)')
    # the curves must rise and fall the way a blank does: thickness and width up to one top and down again,
    # rocker down to the low point and up again; anything else is a misread
    def unimodal(v, up=True):
        v = [q for q in v if q is not None]
        if not up: v = [-q for q in v]
        k = v.index(max(v)); return all(v[i] <= v[i + 1] + 0.07 for i in range(k)) and all(v[i] >= v[i + 1] - 0.07 for i in range(k, len(v) - 1))
    if not unimodal([x[2] for x in st]): notes.append('thickness not one hump')
    if not unimodal([x[3] for x in st]): notes.append('width not one hump')
    if not unimodal([x[1] for x in st], False): notes.append('rocker not one dip')
    bad = [q for q in notes if ('missing' in q or 'max ' in q or 'stations' in q or 'not one' in q)]
    rec['ok'] = not bad
    if '/sups/' in (r['url'] or '') or 'wake-surf' in (r['url'] or ''): rec['ok'] = False; notes.append('not a surfboard blank')
    rec['notes'] = notes
    out.append(rec)
json.dump(out, open(sys.argv[2], 'w'), indent=0)
for i in issues: print(i)
print(len(out), 'blanks,', len(issues), 'with notes')
