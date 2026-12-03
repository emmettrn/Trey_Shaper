# Reads the US Blanks catalog charts (step 1 of 2). Run in a folder holding the catalog as cat.pdf: python blanks_ocr.py
# (or with page numbers to redo just those). Needs pdftoppm, pdftotext and tesseract. Writes raw.json; then run
# blanks_from_catalog.py raw.json blanks.json.
import re, json, subprocess, sys, os
from PIL import Image
import pytesseract
pages = [int(x) for x in sys.argv[1:]] if len(sys.argv) > 1 else None
txt = open('all.txt').read().split('\f')
def ftin(s):
    # 9’2 5/8” or 9’3” -> inches
    s = s.replace('’', "'").replace('”', '"').replace('″','"')
    m = re.match(r"\s*(\d+)'\s*(\d+)?(?:\s+(\d+)/(\d+))?", s)
    if not m: return None
    v = int(m.group(1)) * 12 + int(m.group(2) or 0)
    if m.group(3): v += int(m.group(3)) / int(m.group(4))
    return v
def cmval(block, key):
    m = re.search(key + r'[^\(]*\(([\d.]+)\s*cm\)', block, re.I)
    return round(float(m.group(1)) / 2.54, 4) if m else None
out = []
for i, p in enumerate(txt):
    pn = i + 1
    if 'OVERALL BOTTOM LENGTH' not in p.upper() or (pages and pn not in pages): continue
    raw_head = ' '.join(p.split()); head = raw_head.upper()   # a few pages print their labels in mixed case
    title = re.search(r"([A-Z/ ]+?)\s+(\d’\d+”[A-Z]*(?: ?[A-Z]+)?)\s", head)
    rec = {'page': pn,
           'bottom_len': cmval(head, 'OVERALL BOTTOM LENGTH'), 'deck_len': cmval(head, 'TIP-TO-TIP DECK LENGTH'),
           'max_width': cmval(head, 'MAX WIDTH'), 'max_thick': cmval(head, 'MAX THICKNESS')}
    m = re.search(r'\((\d+(?:\.\d+)?)[\d.]*\s*L\)', head); rec['litres'] = float(m.group(1)) if m else None
    m = re.search(r'catalog/([^\s]+)', raw_head); rec['url'] = 'USBlanks.com/catalog/' + m.group(1) if m else None
    m = re.search(r'NATURAL ROCKER\s*([\d /]+)”N\s*([\d /]+)”T', head); rec['nat_rocker'] = m.groups() if m else None
    rec['head'] = head[:160]
    # OCR the chart
    png = f'pages/p{pn}.png'
    if not os.path.exists(png):
        subprocess.run(['pdftoppm', '-f', str(pn), '-l', str(pn), '-r', '300', '-png', '-singlefile', 'cat.pdf', png[:-4]], check=True)
    if os.path.exists(f'pages/p{pn}.json'):
        rec['ocr'] = json.load(open(f'pages/p{pn}.json')); out.append(rec); continue
    im = Image.open(png); W, H = im.size
    cols = {'rocker': (0.03, 0.15), 'thick': (0.18, 0.33), 'width': (0.50, 0.66)}
    vals = {}
    for k, (a, b) in cols.items():
        crop = im.crop((int(a * W), int(0.20 * H), int(b * W), int(0.93 * H)))
        found = []
        for cfg in ('--psm 6', '--psm 11', '--psm 4'):
            for scale in (1.0, 1.5):
                c2 = crop if scale == 1.0 else crop.resize((int(crop.width * scale), int(crop.height * scale)))
                d = pytesseract.image_to_data(c2, config=cfg, output_type=pytesseract.Output.DICT)
                for j, w in enumerate(d['text']):
                    w2 = w.strip().replace(',', '.')
                    if re.fullmatch(r'\d{1,3}\.\d{2}', w2):
                        y = d['top'][j] / scale + int(0.20 * H)
                        if not any(abs(y - q[0]) < 25 for q in found): found.append((y, float(w2)))
        found.sort()
        vals[k] = found
    # a value the page OCR missed: read just that spot again, closely (rows are where any column found a value)
    allys = sorted(y for v in vals.values() for y, _ in v); rows = []
    for y in allys:
        if rows and abs(y - rows[-1][-1]) < 35: rows[-1].append(y)
        else: rows.append([y])
    rows = [sum(g) / len(g) for g in rows]
    for k, (a, b) in cols.items():
        for y in rows:
            if any(abs(y - yy) < 40 for yy, _ in vals[k]): continue
            for dy0 in (-55, -35):
                crop = im.crop((int(a * W), int(y + dy0), int(b * W), int(y + dy0 + 110))).resize((int((b - a) * W * 2), 220))
                t = pytesseract.image_to_string(crop, config='--psm 6 -c tessedit_char_whitelist=0123456789.cm')
                m = re.search(r'(\d{1,3}\.\d{2})\s*c', t.replace(',', '.'))
                if m: vals[k].append((y, float(m.group(1)))); vals[k].sort(); break
    rec['ocr'] = vals
    json.dump(vals, open(f'pages/p{pn}.json', 'w'))
    out.append(rec)
    print(pn, rec['url'], {k: len(v) for k, v in vals.items()}, file=sys.stderr)
json.dump(out, open('raw.json' if not pages else 'raw_part.json', 'w'), indent=1)
