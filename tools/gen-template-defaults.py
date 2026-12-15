#!/usr/bin/env python3
"""สร้าง excel/template-defaults.json — ค่าที่อยู่ในไฟล์แม่แบบ .xlsm อยู่แล้ว ในทุกเซลล์ที่โปรแกรมเขียน

engine ใช้ไฟล์นี้ข้ามการเขียนเซลล์ที่ค่าตรงกับแม่แบบอยู่แล้ว (ทำให้สร้าง PDF เร็วขึ้น)
ถ้าแก้ไฟล์ .xlsm ต้องรันสคริปต์นี้ใหม่ — ถ้าลืม engine จะเห็นว่า sha256 ไม่ตรงและเขียนทุกเซลล์เหมือนเดิม (ไม่ผิด แค่ช้า)

ใช้งาน:  python tools/gen-template-defaults.py
"""
import hashlib, json, os, sys
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XLSM = os.path.join(ROOT, 'excel', 'PlanCost2020UI-Rev10.xlsm')
SPEC = os.path.join(ROOT, 'excel', 'plancost.spec.json')
OUT = os.path.join(ROOT, 'excel', 'template-defaults.json')

spec = json.load(open(SPEC, encoding='utf-8'))
wb = openpyxl.load_workbook(XLSM, keep_vba=True)
sha = hashlib.sha256(open(XLSM, 'rb').read()).hexdigest()

def cell_of(sheet, ref):
    c = wb[sheet][ref]
    v = c.value
    if isinstance(v, str) and v.startswith('='):
        return {'f': v}
    if isinstance(v, bool):
        return {'v': v}
    if isinstance(v, (int, float)):
        return {'v': float(v)}
    if v is None:
        return {'v': None}
    return {'v': str(v)}

cells = {}
for i in spec['inputs']:
    cells[f"{spec['sheet']}!{i['id']}"] = cell_of(spec['sheet'], i['id'])
for c in spec['controls']:
    sheet, ref = c['link'].split('!')
    cells[c['link']] = cell_of(sheet, ref)
cells['Setup!F3'] = cell_of('Setup', 'F3')

json.dump({'template': os.path.basename(XLSM), 'sha256': sha, 'cells': cells}, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(f'{OUT}: {len(cells)} เซลล์, sha256 {sha[:12]}…')
