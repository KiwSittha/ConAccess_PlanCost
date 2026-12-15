# gen_spec.py — read PlanCost xlsm and emit excel/plancost.spec.json
# The spec drives both the web form (layout + controls) and the PDF engine (which cells to write).
import re, os, json, sys, zipfile, colorsys
import openpyxl
from openpyxl.utils import get_column_letter as L, range_boundaries

SRC = sys.argv[1]
OUT = sys.argv[2]
SHEET = 'หน้าแรก'
MAX_ROW, MAX_COL = 165, 16   # area that holds the form (A1:P165)

wb = openpyxl.load_workbook(SRC)                    # formulas
wbv = openpyxl.load_workbook(SRC, data_only=True)   # cached values
ws, wv = wb[SHEET], wbv[SHEET]
z = zipfile.ZipFile(SRC)
rd = lambda p: z.read(p).decode('utf-8', 'replace')

# ---------- theme colours ----------
theme = rd('xl/theme/theme1.xml')
order = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
pal = {}
for name in order:
    m = re.search(rf'<a:{name}>(.*?)</a:{name}>', theme, re.S)
    v = re.search(r'(?:srgbClr val|lastClr)="([0-9A-Fa-f]{6})"', m.group(1))
    pal[name] = v.group(1)
theme_list = [pal[n] for n in order]

def tint(hexrgb, t):
    r, g, b = [int(hexrgb[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    l = l * (1 + t) if t < 0 else l * (1 - t) + t
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return '%02X%02X%02X' % tuple(round(x * 255) for x in (r, g, b))

def color(c):
    if c is None:
        return None
    try:
        if c.type == 'rgb' and isinstance(c.rgb, str) and len(c.rgb) == 8 and c.rgb != '00000000':
            return '#' + c.rgb[2:]
        if c.type == 'theme' and c.theme is not None:
            return '#' + tint(theme_list[c.theme], c.tint or 0)
        if c.type == 'indexed' and c.indexed is not None and c.indexed < 64:
            from openpyxl.styles.colors import COLOR_INDEX
            return '#' + COLOR_INDEX[c.indexed][2:]
    except Exception:
        pass
    return None

# ---------- sizes (Excel units → px) ----------
def col_px(w):
    return int(round((w or 8.43) * 7 + 5))
cols = [col_px(ws.column_dimensions[L(c)].width) for c in range(1, MAX_COL + 1)]
rows = [int(round((ws.row_dimensions[r].height or 15) * 96 / 72)) for r in range(1, MAX_ROW + 1)]

# ---------- merged cells ----------
merge_at, covered = {}, set()
for m in ws.merged_cells.ranges:
    c1, r1, c2, r2 = m.min_col, m.min_row, m.max_col, m.max_row
    if r1 > MAX_ROW or c1 > MAX_COL:
        continue
    merge_at[(r1, c1)] = (min(r2, MAX_ROW) - r1 + 1, min(c2, MAX_COL) - c1 + 1)
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            if (r, c) != (r1, c1):
                covered.add((r, c))

def border(side):
    return bool(side and side.style)

# ---------- typed input cells (from the MInput macro) and their reset defaults ----------
import subprocess
vba = subprocess.run(['olevba', '--decode', SRC], capture_output=True, text=True, encoding='utf-8', errors='replace').stdout
minput = vba[vba.index('Sub MInput()'):vba.index('End Sub', vba.index('Sub MInput()'))]
ranges = set()
for s in re.findall(r'"([A-Z0-9:,]+)"', minput):
    for p in s.split(','):
        if p:
            ranges.add(p)
# keep the widest range per top-left cell
by_first = {}
for rg in ranges:
    first = rg.split(':')[0]
    c1, r1, c2, r2 = range_boundaries(rg if ':' in rg else rg + ':' + rg)
    size = (r2 - r1 + 1) * (c2 - c1 + 1)
    if first not in by_first or size > by_first[first][1]:
        by_first[first] = (rg, size)

def row_label(r, skip):
    parts = []
    for c in range(2, MAX_COL + 1):
        v = wv.cell(r, c).value
        if v not in (None, '', ' ') and (r, c) not in skip:
            parts.append(re.sub(r'\s+', ' ', str(v)).strip())
    return ' / '.join(parts)

# ช่องกรอกที่ macro ล้างฟอร์ม (MInput) ไม่ได้ระบุไว้ แต่ใช้งานจริง (เซลล์ไม่ล็อก)
# ช่องที่ macro ล้างฟอร์มไม่ได้ระบุไว้ แต่เปิดให้กรอกจริงในชีต (ไม่ล็อก, พื้นเหลือง)
EXTRA_INPUTS = {
    'K25': 'K25:O25',    # หมายเหตุ ชนิดตัวนำ
    'G24': 'G24:J24',    # หมายเหตุ TYPE OF TRANSFORMER (เซลล์รวม G24:J24 — macro ระบุเป็น I24 ซึ่งอยู่กลางเซลล์รวม)
    'J91': 'J91',        # LEAK TEST CUSTOMER SPECIFY (kPa)
    'O91': 'O91',        # Pressure ถังเปล่า (kPa)
    'L124': 'L124:M124', # วันที่เปิด S/O
    'K136': 'K136:O136', # หน่วยงานที่ควรได้รับการอบรม
    'I137': 'I137:O137', # หัวข้อที่ต้องการอบรม (macro ระบุเป็น H137 ซึ่งล็อกไว้)
    'H145': 'H145', 'M145': 'M145',  # APPROVE ในวันที่ / ภายในกี่วัน
    'K159': 'K159',      # เลขที่แบบ PRELIMINARY
    'E164': 'E164:N164', 'E165': 'E165:N165',  # APPROVE 5. อื่นๆ
}
DROP_INPUTS = {'I24', 'M137'}  # อยู่กลางเซลล์รวม G24:J24 / I137:O137 (ใช้ G24 / I137 แทน)
for first in DROP_INPUTS:
    by_first.pop(first, None)
for first, rg in EXTRA_INPUTS.items():
    if first not in by_first:
        by_first[first] = (rg, 0)

inputs = []
input_cells = set()
for first, (rg, _) in by_first.items():
    c1, r1, c2, r2 = range_boundaries(rg if ':' in rg else rg + ':' + rg)
    for r in range(r1, r2 + 1):
        for c in range(c1, c2 + 1):
            input_cells.add((r, c))
for first, (rg, _) in sorted(by_first.items(), key=lambda kv: (int(re.sub(r'\D', '', kv[0])), range_boundaries(kv[0] + ':' + kv[0])[0])):
    c1, r1, c2, r2 = range_boundaries(rg if ':' in rg else rg + ':' + rg)
    f = ws[first].value
    is_formula = isinstance(f, str) and f.startswith('=')
    cached = wv[first].value
    inputs.append({
        'id': first,
        'range': rg,
        'r': r1, 'c': c1,
        'formula': f if is_formula else None,          # default formula (written back when the user leaves it blank)
        'initial': None if is_formula else (None if cached is None else str(cached)),
        'hint': None if not is_formula or cached in (None, '', ' ') else str(cached),
        'label': row_label(r1, input_cells),
        'multiline': (r2 > r1),
        # ชีตนี้ล็อกไว้ (Protect Sheet) — ช่องที่ล็อกอยู่ ผู้ใช้แก้ใน Excel ไม่ได้ และโปรแกรมก็เขียนไม่ได้เช่นกัน
        'locked': bool(ws.protection.sheet and ws[first].protection.locked),
    })

# ---------- form controls ----------
sheetxml = rd('xl/worksheets/sheet6.xml')
rels = rd('xl/worksheets/_rels/sheet6.xml.rels')
relmap = {}
for m in re.finditer(r'<Relationship ([^>]+)/>', rels):
    a = dict(re.findall(r'(\w+)="([^"]*)"', m.group(1)))
    relmap[a['Id']] = a['Target']
vml = {}
for name in z.namelist():
    if name.startswith('xl/drawings/') and name.endswith('.vml'):
        t = rd(name)
        for sh in re.finditer(r'<v:shape id="_x0000_s(\d+)"(.*?)</v:shape>', t, re.S):
            tb = re.search(r'<v:textbox.*?</v:textbox>', sh.group(2), re.S)
            vml[int(sh.group(1))] = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', tb.group(0))).strip() if tb else ''

def anchor(body, k):
    g = lambda tag: int(re.search(rf'<{k}>.*?<xdr:{tag}>(-?\d+)</xdr:{tag}>', body, re.S).group(1))
    return g('col'), g('colOff'), g('row'), g('rowOff')

EMU_PX = 9525
def to_px(col, colOff, row, rowOff):
    x = sum(cols[:col]) + colOff / EMU_PX
    y = sum(rows[:row]) + rowOff / EMU_PX
    return x, y

def cell_value(ref):
    sh, a = ref.replace('$', '').split('!')
    return wbv[sh.strip("'")][a].value

def range_values(ref):
    sh, rg = ref.replace('$', '').split('!')
    w = wbv[sh.strip("'")]
    c1, r1, c2, r2 = range_boundaries(rg)
    return [w.cell(r, c1).value for r in range(r1, r2 + 1)]

controls = []
for m in re.finditer(r'<control shapeId="(\d+)" r:id="(rId\d+)" name="([^"]*)">(.*?)</control>', sheetxml, re.S):
    sid, rid, name, body = m.groups()
    cp = rd('xl/ctrlProps/' + os.path.basename(relmap[rid]))
    d = dict(re.findall(r'(\w+)="([^"]*)"', cp.split('<formControlPr', 1)[1].split('>', 1)[0]))
    f, t = anchor(body, 'from'), anchor(body, 'to')
    x1, y1 = to_px(*f)
    x2, y2 = to_px(*t)
    controls.append({
        'shape': int(sid), 'name': name, 'type': d.get('objectType'),
        'link': d.get('fmlaLink'), 'range': d.get('fmlaRange'),
        'checked': d.get('checked') == 'Checked', 'first': d.get('firstButton') == '1',
        'x': round(x1), 'y': round(y1), 'w': max(12, round(x2 - x1)), 'h': max(12, round(y2 - y1)),
        'f': f, 't': t, 'text': vml.get(int(sid), ''),
    })

# radio groups = radios inside the same (smallest) group box
key = lambda a: ((a[2], a[3]), (a[0], a[1]))
def inside(c, b):
    return key(b['f'])[0] <= key(c['f'])[0] and key(c['t'])[0] <= key(b['t'])[0] and key(b['f'])[1] <= key(c['f'])[1] and key(c['t'])[1] <= key(b['t'])[1]
boxes = [c for c in controls if c['type'] == 'GBox']
area = lambda b: (b['t'][2] - b['f'][2]) * 1000 + (b['t'][0] - b['f'][0])
groups = {}
for c in controls:
    if c['type'] != 'Radio':
        continue
    cont = [b for b in boxes if inside(c, b)]
    g = min(cont, key=area)['shape'] if cont else 0
    groups.setdefault(g, []).append(c)

out_controls = []
for g, items in groups.items():
    link = next(i['link'] for i in items if i['link'])
    current = cell_value(link)
    for idx, it in enumerate(items, start=1):
        out_controls.append({'kind': 'radio', 'id': f'radio{it["shape"]}', 'link': link.replace('$', ''), 'value': idx,
                             'x': it['x'], 'y': it['y'], 'w': it['w'], 'h': it['h'], 'text': it['text'],
                             'initial': current == idx})
for c in controls:
    if c['type'] == 'CheckBox':
        out_controls.append({'kind': 'check', 'id': f'check{c["shape"]}', 'link': c['link'].replace('$', ''),
                             'x': c['x'], 'y': c['y'], 'w': c['w'], 'h': c['h'], 'text': c['text'],
                             'initial': bool(cell_value(c['link']))})
    elif c['type'] == 'Drop':
        opts = [('' if v is None else str(v)) for v in range_values(c['range'])]
        cur = cell_value(c['link'])
        out_controls.append({'kind': 'select', 'id': f'drop{c["shape"]}', 'link': c['link'].replace('$', ''),
                             'options': opts, 'x': c['x'], 'y': c['y'], 'w': c['w'], 'h': c['h'],
                             'initial': int(cur) if isinstance(cur, (int, float)) else 1})

# ---------- static cells (what the sheet shows) ----------
def fmt(v):
    if v is None:
        return ''
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v)

cells = []
for r in range(1, MAX_ROW + 1):
    for c in range(1, MAX_COL + 1):
        if (r, c) in covered:
            continue
        cell = ws.cell(r, c)
        text = fmt(wv.cell(r, c).value)
        fill = color(cell.fill.fgColor) if cell.fill and cell.fill.fill_type == 'solid' else None
        b = cell.border
        has_border = any(border(s) for s in (b.left, b.right, b.top, b.bottom))
        if not text and not fill and not has_border and (r, c) not in merge_at:
            continue
        rs, cs = merge_at.get((r, c), (1, 1))
        entry = {'r': r, 'c': c}
        if rs > 1: entry['rs'] = rs
        if cs > 1: entry['cs'] = cs
        if text and (r, c) not in input_cells: entry['t'] = text
        st = {}
        if fill: st['bg'] = fill
        fc = color(cell.font.color) if cell.font and cell.font.color else None
        if fc and fc not in ('#000000',): st['fg'] = fc
        if cell.font and cell.font.b: st['b'] = 1
        if cell.font and cell.font.sz and cell.font.sz != 14: st['sz'] = cell.font.sz
        if cell.font and cell.font.name and cell.font.name != 'Cordia New': st['fn'] = cell.font.name
        if cell.alignment and cell.alignment.horizontal in ('center', 'right', 'centerContinuous'): st['al'] = 'center' if cell.alignment.horizontal != 'right' else 'right'
        bd = ''.join(k for k, s in zip('lrtb', (b.left, b.right, b.top, b.bottom)) if border(s))
        if bd: st['bd'] = bd
        if st: entry['s'] = st
        cells.append(entry)

# logo image on the input sheet (first picture in its drawing)
logo = None
d1 = rd('xl/drawings/drawing1.xml')
pic = re.search(r'<xdr:twoCellAnchor[^>]*>(.*?)</xdr:twoCellAnchor>', d1, re.S)
if pic and '<xdr:pic>' in pic.group(1):
    body = pic.group(1).replace('<xdr:from>', '<from>').replace('</xdr:from>', '</from>').replace('<xdr:to>', '<to>').replace('</xdr:to>', '</to>')
    x1, y1 = to_px(*anchor(body, 'from'))
    x2, y2 = to_px(*anchor(body, 'to'))
    logo = {'x': round(x1), 'y': round(y1), 'w': round(x2 - x1), 'h': round(y2 - y1)}
images = [n for n in z.namelist() if n.startswith('xl/media/')]

spec = {
    'source': os.path.basename(SRC),
    'sheet': SHEET,
    'cols': cols, 'rows': rows,
    'cells': cells,
    'inputs': inputs,
    'controls': out_controls,
    'logo': logo,
}
json.dump(spec, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('cells', len(cells), 'inputs', len(inputs), 'controls', len(out_controls), 'radios', sum(1 for c in out_controls if c['kind'] == 'radio'),
      'groups', len(groups), 'checks', sum(1 for c in out_controls if c['kind'] == 'check'), 'selects', sum(1 for c in out_controls if c['kind'] == 'select'))
print('size', os.path.getsize(OUT), 'images', images)
