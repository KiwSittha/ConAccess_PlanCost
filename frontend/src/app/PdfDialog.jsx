// หน้าต่าง "สร้าง PDF": เลือกรายงาน → ส่งให้ Excel ที่เครื่องกลาง (แสดงคิว) → เปิด/พิมพ์/บันทึก
// Excel ตรวจแล้วยังไม่ครบ (422) → ล็อกปุ่มไว้จนกว่าผู้ใช้จะติ๊ก "สร้าง PDF ต่อแม้ยังไม่ครบ"
import { useEffect, useRef, useState } from 'react';
import { api, json, desktop } from '../lib/api';
import { REPORTS } from '../lib/mapping';
import { labelForInput } from '../lib/labels';
import { openPdfItem, printPdfItem, saveAsPdfItem } from '../lib/pdf';
import { Dialog, DlgFoot, Spinner, BoxErr, BoxWarn, BoxOk, Check } from './ui';

function pdfPayload(spec, form, report, force) {
  const inputs = {};
  for (const i of spec.inputs) if (!i.locked) inputs[i.id] = form.inputs[i.id] ?? '';
  const known = new Set(spec.controls.map((c) => c.link));
  const controls = {};
  for (const [k, v] of Object.entries(form.controls)) if (known.has(k) && k !== 'Setup!F3') controls[k] = v;
  return { report, inputs, controls, force: !!force };
}

const newTicket = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
const sec = (ms) => Math.max(1, Math.round(ms / 1000));

function QueueView({ title, q }) {
  let head = `กำลังส่งคำขอสร้าง ${title}…`;
  let sub = ' ';
  let bar = null;
  if (q && q.found) {
    if (q.position > 0) {
      head = `รอคิวที่ ${q.position + 1} · มี ${q.ahead} ใบก่อนหน้า`;
      sub = `คนอื่นกำลังสร้าง PDF อยู่ Excel ทำทีละใบ · ประมาณ ${sec(q.waitMs)} วินาทีจะถึงคิว`;
      // จุดแทนแต่ละใบ: ซ้ายสุด = กำลังสร้าง, สีน้ำเงิน = ใบของคุณ
      bar = Array.from({ length: Math.min(q.length, 8) }, (_, i) => (
        <span key={i} title={i === 0 ? 'กำลังสร้าง' : i === q.position ? 'ใบของคุณ' : 'รอคิว'}
          className={`size-3.5 rounded-full ${i === 0 ? 'animate-qpulse bg-amber-600' : i === q.position ? 'bg-accent shadow-[0_0_0_3px_rgba(31,79,191,.2)]' : 'bg-[#D9DEE5]'}`} />
      ));
    } else {
      head = `Excel กำลังสร้าง ${title}`;
      sub = q.phase === 'starting' ? 'กำลังเปิด Excel (ใบแรกช้ากว่าเล็กน้อย ใบต่อไปจะเร็ว)…' : `เขียนค่า → คำนวณสูตร → export หน้า 1–2 · ประมาณ ${sec(q.etaMs)} วินาที`;
    }
  }
  return (
    <div className="flex flex-col gap-3 py-[30px] text-center">
      <Spinner />
      <div><b>{head}</b></div>
      <div className="small">{sub}</div>
      {bar && <div className="mt-2.5 flex justify-center gap-1.5">{bar}</div>}
    </div>
  );
}

export default function PdfDialog({ spec, form, initialReport, onClose, setChecks, refreshExcel, setExcel, markInvalid, addPdf, updatePdf, toast }) {
  const [report, setReport] = useState(initialReport);
  const [phase, setPhase] = useState('choose'); // choose → working → done | error
  const [pending, setPending] = useState(null); // หัวข้อที่ Excel บอกว่ายังไม่ครบ
  const [force, setForce] = useState(false);
  const [queue, setQueue] = useState(null);
  const [item, setItem] = useState(null);
  const [warnList, setWarnList] = useState([]);
  const [error, setError] = useState(null);
  const [, redraw] = useState(0);
  const polling = useRef(false);
  useEffect(() => () => { polling.current = false; }, []);

  const r = REPORTS[report];

  async function save(it) {
    await saveAsPdfItem(it, toast);
    updatePdf();
    redraw((n) => n + 1);
  }

  async function make() {
    const forced = !!pending;
    setPhase('working'); setQueue(null);
    // คิว: ถามเครื่องกลางทุกวินาทีว่าใบนี้รอคิวที่เท่าไร (หลายคนสร้างพร้อมกัน Excel ทำทีละใบ)
    const ticket = newTicket();
    polling.current = true;
    (async () => {
      await new Promise((ok) => setTimeout(ok, 300));
      while (polling.current) {
        try { const qr = await fetch(`/api/plancost/queue?ticket=${ticket}`); if (qr.ok && polling.current) setQueue(await qr.json()); } catch { /* ไม่เป็นไร */ }
        await new Promise((ok) => setTimeout(ok, 1000));
      }
    })();
    let res;
    try { res = await api('POST', '/api/plancost/pdf', pdfPayload(spec, form, report, forced), { 'X-PDF-Ticket': ticket }); }
    catch (err) { polling.current = false; setError({ text: `ติดต่อ API ไม่ได้: ${err.message}` }); setPhase('error'); return; }
    polling.current = false;

    if (res.status === 422) {
      const data = await json(res);
      const list = data.checks || [];
      setChecks(list); refreshExcel();
      setPending(list); setForce(false); setPhase('choose');
      return;
    }
    if (!res.ok) {
      const data = await json(res);
      if (res.status === 501) setExcel({ engine: 'none' });
      if (res.status === 400 && data.errors) markInvalid(Object.keys(data.errors));
      setError({ text: `สร้าง PDF ไม่สำเร็จ (${res.status}): ${data.error || ''}`, detail: data.detail, errors: data.errors });
      setPhase('error');
      return;
    }
    refreshExcel();
    if (!forced) setChecks([]);
    const buf = await res.arrayBuffer();
    const m = (res.headers.get('Content-Disposition') || '').match(/filename\*=UTF-8''([^;]+)/);
    const name = m ? decodeURIComponent(m[1]) : `${r.title}.pdf`;
    const warn = res.headers.get('X-PlanCost-Warnings');
    setWarnList(warn ? JSON.parse(decodeURIComponent(warn)) : []);
    const it = { name, path: null, url: URL.createObjectURL(new Blob([buf], { type: 'application/pdf' })), buf, time: new Date() };
    addPdf(it);
    setItem(it);
    setPhase('done');
    // ในโปรแกรม: ถามที่บันทึกทันที — กดยกเลิกก็ยังเปิด/พิมพ์ได้
    if (desktop) { it.asking = true; await save(it); it.asking = false; redraw((n) => n + 1); }
  }

  return (
    <Dialog title={`สร้าง PDF — ${form.inputs.N2 || '(ยังไม่มีเลขที่)'}`} onClose={onClose}>
      {phase === 'choose' && (
        <>
          <div>
            <div className="mb-2.5 text-[13px] font-semibold">รายงาน</div>
            <div className="grid grid-cols-2 gap-3">
              {Object.entries(REPORTS).map(([k, x]) => (
                <button key={k} type="button" aria-pressed={k === report} onClick={() => setReport(k)}
                  className={`flex cursor-pointer flex-col items-start gap-1 rounded-lg px-4 py-3.5 text-left ${k === report ? 'border-2 border-accent bg-accent-soft' : 'border border-line-2 bg-white'}`}>
                  <b className="text-[15px]">{x.title}</b><span className="text-xs text-muted">{x.sheet}</span>
                </button>
              ))}
            </div>
          </div>
          {pending && (
            <BoxWarn>
              <b className="text-warn">Excel ตรวจแล้ว ยังไม่ครบ {pending.length} หัวข้อ</b>
              <ul className="mt-1.5 mb-2.5 list-disc pl-5 leading-[1.7]">{pending.map((c, i) => <li key={i}><b className="text-warn">{c.title}</b> {c.message || ''}</li>)}</ul>
              <Check checked={force} onChange={setForce}>สร้าง PDF ต่อแม้ยังไม่ครบ</Check>
            </BoxWarn>
          )}
          <DlgFoot>
            <button className="btn" type="button" onClick={onClose}>{pending ? 'กลับไปแก้' : 'ยกเลิก'}</button>
            <button className="btn btn-primary" type="button" disabled={!!pending && !force} title={pending && !force ? 'ติ๊ก “สร้าง PDF ต่อแม้ยังไม่ครบ” ก่อน' : ''} onClick={make}>สร้าง PDF</button>
          </DlgFoot>
        </>
      )}

      {phase === 'working' && <QueueView title={r.title} q={queue} />}

      {phase === 'error' && (
        <>
          <BoxErr>
            {error.text}
            {error.detail && <><br /><small>{error.detail}</small></>}
            {error.errors && <ul>{Object.entries(error.errors).map(([k, v]) => <li key={k}>{labelForInput(k)}: {v}</li>)}</ul>}
          </BoxErr>
          <DlgFoot><button className="btn" type="button" onClick={onClose}>ปิด</button></DlgFoot>
        </>
      )}

      {phase === 'done' && item && (
        <>
          <BoxOk>✓ สร้าง {item.name} แล้ว</BoxOk>
          <p className="small m-0">
            {item.asking ? 'กำลังเปิดหน้าต่างเลือกที่บันทึก…'
              : item.path ? <>บันทึกไว้ที่ <b>{item.path}</b></>
                : desktop ? 'ยังไม่ได้บันทึกไฟล์ — กด “บันทึกเป็น…” เพื่อเลือกที่เก็บ (ยังเปิดหรือพิมพ์ได้)' : ''}
          </p>
          {warnList.length > 0 && <p className="m-0 rounded-md bg-warn-bg px-2.5 py-2 text-xs text-warn">พิมพ์ทั้งที่ยังไม่ครบ: {warnList.join(', ')}</p>}
          <DlgFoot>
            <button className="btn" type="button" onClick={() => { setReport(report === 'cost' ? 'production' : 'cost'); setPending(null); setPhase('choose'); }}>สร้างอีกแบบ</button>
            <button className="btn" type="button" onClick={() => save(item)}>บันทึกเป็น…</button>
            <button className="btn" type="button" onClick={() => printPdfItem(item)}>พิมพ์</button>
            <button className="btn btn-primary" type="button" onClick={() => openPdfItem(item)}>เปิด PDF</button>
          </DlgFoot>
        </>
      )}
    </Dialog>
  );
}
