// หน้าต่าง "ตรวจสอบก่อนบันทึก": ตรวจชนิดข้อมูล เลขที่ซ้ำ คนอื่นแก้ก่อน แล้วแสดงตารางค่าเดิม/ค่าใหม่ ก่อนยืนยันบันทึก
import { useEffect, useState } from 'react';
import { api, json } from '../lib/api';
import { M, fmtCell, sameValue } from '../lib/mapping';
import { columnLabels, labelForInput } from '../lib/labels';
import { Dialog, DlgFoot, Waiting, BoxErr, BoxOk, Check } from './ui';

function payloadFor(form, untouched) {
  const controls = { ...form.controls };
  for (const link of untouched) delete controls[link];
  return M.toRecord(form.inputs, controls, form.extras);
}

const ICON = { ok: ['✓', 'text-ok'], err: ['✕', 'text-red-600'], warn: ['!', 'text-warn'], wait: ['!', 'text-faint'] };

export default function ReviewDialog({ spec, form, rec, untouched, checks: xlChecks, dbName, markInvalid, onClose, onSaved, onOpenDup, onPdf }) {
  const [{ body, errors }] = useState(() => payloadFor(form, untouched));
  const [result, setResult] = useState(null); // ผลตรวจ
  const [phase, setPhase] = useState('check'); // check → review → saving → done | error | dup
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(null);

  // ชื่อไฟล์ฐานข้อมูลมีคำว่า TEST = ฐานข้อมูลทดสอบ
  const kind = !dbName || /TEST/i.test(dbName) ? 'test' : 'live';
  const what = !dbName ? 'ฐานข้อมูล Access' : kind === 'live' ? 'ฐานข้อมูลจริง' : 'ฐานข้อมูลทดสอบ';

  useEffect(() => {
    let alive = true;
    (async () => {
      const checks = [];
      const errIds = Object.keys(errors);
      if (errIds.length) {
        markInvalid(errIds);
        checks.push({ kind: 'err', text: `ข้อมูลไม่ถูกต้อง ${errIds.length} ช่อง: ${Object.entries(errors).map(([k, v]) => `${labelForInput(k)} — ${v}`).join(' · ')}` });
      } else checks.push({ kind: 'ok', text: 'ชนิดข้อมูลถูกต้องทุกช่อง (ตัวเลข วันที่ ความยาว)' });

      // เลขที่ซ้ำ
      let dup = null;
      const no = body['เลขที่ต้นทุน'];
      if (no) {
        const r = await api('GET', `/api/t-data?limit=50&q=${encodeURIComponent(no)}`);
        if (r.ok) {
          dup = (await r.json()).find((x) => String(x['เลขที่ต้นทุน'] || '').trim().toUpperCase() === no.trim().toUpperCase() && x.ID !== rec.id) || null;
          checks.push(dup ? { kind: 'err', text: `เลขที่ ${no} มีอยู่แล้ว (ID ${dup.ID})` } : { kind: 'ok', text: 'เลขที่ต้นทุนไม่ซ้ำกับรายการอื่น' });
        } else if (r.status === 503) checks.push({ kind: 'err', text: 'ฐานข้อมูลถูกล็อก (อาจมีคนเปิดตารางใน Design View) — ลองใหม่อีกครั้ง' });
        else checks.push({ kind: 'warn', text: 'ตรวจเลขที่ซ้ำไม่ได้ ระบบจะตรวจอีกครั้งตอนบันทึก' });
      }

      // มีคนแก้รายการนี้หลังจากเปิดไหม
      let current = null;
      if (rec.id) {
        const r = await api('GET', `/api/t-data/${rec.id}`);
        if (r.ok) {
          current = await r.json();
          const changedByOthers = Object.keys(body).filter((k) => String(current[k] ?? '') !== String(rec.row[k] ?? ''));
          checks.push(changedByOthers.length
            ? { kind: 'warn', text: `มีคนแก้รายการนี้หลังจากที่คุณเปิด ${changedByOthers.length} ช่อง — ถ้าบันทึกจะเขียนทับ` }
            : { kind: 'ok', text: 'ไม่มีใครแก้รายการนี้หลังจากที่คุณเปิด' });
        } else if (r.status === 404) checks.push({ kind: 'err', text: 'รายการนี้ถูกลบไปแล้ว' });
      }
      if (xlChecks && xlChecks.length) checks.push({ kind: 'warn', text: `Check Err: ${xlChecks.map((c) => c.title).join(', ')} ยังไม่ครบ (บันทึกได้)` });
      if (untouched.size) checks.push({ kind: 'warn', text: `ตัวเลือก ${untouched.size} รายการในข้อมูลเดิมไม่ตรงกับฟอร์ม จะไม่ถูกเขียนทับ` });

      const base = current || rec.row || {};
      const labels = columnLabels(spec);
      const rows = Object.keys(body).map((col) => ({ col, label: labels[col] || col, old: base[col], val: body[col], chg: !sameValue(base[col], body[col]) }));
      const changed = rows.filter((r) => r.chg);
      const nothing = !!rec.id && changed.length === 0; // เปิดรายการเดิมแล้วไม่ได้แก้อะไร
      if (nothing) checks.push({ kind: 'wait', text: 'ไม่มีช่องที่เปลี่ยนจากข้อมูลใน Access — ไม่ต้องบันทึก' });
      const blocked = errIds.length > 0 || !!dup || checks.some((c) => c.kind === 'err') || nothing;
      if (alive) { setResult({ checks, rows, changed, nothing, blocked }); setPhase('review'); }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    setPhase('saving');
    let res; let data;
    try {
      res = rec.id ? await api('PUT', `/api/t-data/${rec.id}`, body) : await api('POST', '/api/t-data', body);
      data = await json(res);
    } catch (err) { setDone({ error: `ติดต่อ API ไม่ได้: ${err.message}` }); setPhase('error'); return; }
    if (res.status === 409) { setDone({ dupId: data.id }); setPhase('dup'); return; }
    if (!res.ok) { setDone({ error: `บันทึกไม่สำเร็จ (${res.status}) ${data.error || ''}`, errors: data.errors }); setPhase('error'); return; }
    const id = res.status === 201 ? data.id : rec.id;
    // อ่านกลับมาเทียบว่าลงครบ
    const back = await api('GET', `/api/t-data/${id}`);
    const row = back.ok ? await back.json() : null;
    const mismatch = row ? Object.keys(body).filter((k) => !sameValue(row[k], body[k])) : [];
    onSaved(id, row || rec.row);
    setDone({ id, n: result.changed.length, row, mismatch, time: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) });
    setPhase('done');
  }

  const sub = (
    <>บันทึกลง <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${kind === 'live' ? 'bg-err-bg text-err' : 'bg-sky-100 text-sky-800'}`}>{what}{dbName ? ` · ${dbName}` : ''}</span> ตาราง T-Data · {rec.id ? `แก้รายการ ID ${rec.id}` : 'เพิ่มรายการใหม่'}</>
  );

  return (
    <Dialog wide title={`ตรวจสอบก่อนบันทึก — ${body['เลขที่ต้นทุน'] || '(ยังไม่มีเลขที่)'}`} sub={sub} onClose={onClose}>
      {phase === 'check' && <Waiting><div>กำลังตรวจข้อมูล…</div></Waiting>}

      {phase === 'review' && result && (() => {
        const shown = onlyChanged ? result.changed : result.rows;
        return (
          <>
            <div>
              <h3 className="m-0 mb-2 text-[13px] font-semibold">ผลตรวจข้อมูล</h3>
              <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-1.5 p-0 text-[13px]">
                {result.checks.map((c, i) => <li key={i} className="flex items-start gap-2"><span className={`w-3.5 flex-none font-bold ${ICON[c.kind][1]}`}>{ICON[c.kind][0]}</span><span>{c.text}</span></li>)}
              </ul>
            </div>
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-[13px] font-semibold">สิ่งที่จะเปลี่ยนในฐานข้อมูล · {result.changed.length} ช่อง</h3>
                <Check checked={onlyChanged} onChange={setOnlyChanged}>แสดงเฉพาะช่องที่เปลี่ยน</Check>
              </div>
              <div className="max-h-80 overflow-auto rounded-lg border border-line">
                <table className="w-full border-collapse text-[13px]">
                  <thead>
                    <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:bg-bg [&>th]:px-3 [&>th]:py-2 [&>th]:text-left [&>th]:font-semibold [&>th]:text-muted">
                      <th className="w-[36%]">ช่อง (คอลัมน์ใน T-Data)</th><th>ค่าเดิม</th><th>ค่าใหม่</th>
                    </tr>
                  </thead>
                  <tbody className="[&_td]:border-t [&_td]:border-row [&_td]:px-3 [&_td]:py-[7px] [&_td]:align-top">
                    {shown.length ? shown.map((r) => {
                      const asBool = typeof r.val === 'boolean';
                      return (
                        <tr key={r.col} className={r.chg ? 'bg-[#F5F9FF]' : ''}>
                          <td>{r.label}<div className="text-[11px] text-faint">{r.col}</div></td>
                          <td className={`text-faint ${r.chg ? 'line-through' : ''}`}>{fmtCell(r.old, asBool) || (rec.id ? '(ว่าง)' : '—')}</td>
                          <td className={r.chg ? 'font-semibold text-accent-dark' : ''}>{fmtCell(r.val, asBool) || '(ว่าง)'}</td>
                        </tr>
                      );
                    }) : <tr><td colSpan={3} className="text-muted">ไม่มีช่องที่เปลี่ยน</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="small mt-2 mb-0">ช่องอื่นในฟอร์มใช้แค่ตอนพิมพ์ PDF ไม่ถูกส่งไปฐานข้อมูล</p>
            </div>
            <DlgFoot>
              <Check className="flex-1" checked={confirmed} disabled={result.blocked} onChange={setConfirmed}>ตรวจแล้ว ข้อมูลถูกต้อง พร้อมบันทึกลงฐานข้อมูล</Check>
              <button className="btn" type="button" onClick={onClose}>กลับไปแก้</button>
              <button className="btn btn-primary" type="button" disabled={!confirmed || result.blocked} onClick={save}>
                {result.nothing ? 'ไม่มีอะไรต้องบันทึก' : `ยืนยันบันทึก ${result.changed.length} ช่อง`}
              </button>
            </DlgFoot>
          </>
        );
      })()}

      {phase === 'saving' && <Waiting><div><b>กำลังบันทึกลง Access…</b></div><div className="small">ถ้ามีคนแก้รายการนี้ไปก่อน ระบบจะไม่เขียนทับเงียบ ๆ</div></Waiting>}

      {phase === 'error' && (
        <>
          <BoxErr>{done.error}{done.errors && <ul>{Object.entries(done.errors).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>}</BoxErr>
          <DlgFoot><button className="btn" type="button" onClick={onClose}>ปิด</button></DlgFoot>
        </>
      )}

      {phase === 'dup' && (
        <>
          <BoxErr>เลขที่ {body['เลขที่ต้นทุน']} มีอยู่แล้วใน Access</BoxErr>
          <DlgFoot>
            <button className="btn" type="button" onClick={onClose}>กลับไปแก้</button>
            {done.dupId && <button className="btn btn-primary" type="button" onClick={() => onOpenDup(done.dupId)}>เปิดรายการนั้น</button>}
          </DlgFoot>
        </>
      )}

      {phase === 'done' && (
        <>
          <BoxOk>✓ บันทึกแล้ว {done.n} ช่อง · ID {done.id} · {done.time}</BoxOk>
          <p className="m-0 text-muted">
            {done.row
              ? (done.mismatch.length ? `อ่านค่ากลับจากฐานข้อมูลแล้ว มี ${done.mismatch.length} ช่องที่ไม่ตรง: ${done.mismatch.join(', ')}` : 'อ่านค่ากลับจากฐานข้อมูลแล้ว ตรงกับที่ส่งไปทุกช่อง')
              : 'บันทึกแล้ว แต่อ่านค่ากลับมาตรวจไม่ได้'}
          </p>
          <DlgFoot>
            <button className="btn" type="button" onClick={onPdf}>สร้าง PDF</button>
            <button className="btn btn-primary" type="button" onClick={onClose}>กลับไปที่ฟอร์ม</button>
          </DlgFoot>
        </>
      )}
    </Dialog>
  );
}
