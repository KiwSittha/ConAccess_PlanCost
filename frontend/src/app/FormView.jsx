// หน้าฟอร์ม: แถบด้านบน (เลขที่, ประเภท, ปุ่ม), เมนูหมวดซ้าย, ฟอร์ม, ผลตรวจ Check Err ขวา
import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from '../form/FormContext';
import { FormSections, SECTIONS } from '../form/sections';
import { In, Ex } from '../form/fields';
import { CHECK_SECTION, DATE_PH } from '../lib/mapping';

export default function FormView({ hidden, recordId, dirty, checks, setMode, scrollReset, onReview, onPdf, onDraft, draftSaved }) {
  const { mode } = useForm();
  const body = useRef();
  const [active, setActive] = useState('sec-0');
  const navClicked = useRef(null); // หมวดที่กดจากเมนู: เป็นหมวดปัจจุบันจนกว่าผู้ใช้จะเลื่อนเอง

  // หมวดที่อยู่ช่วงบนของจอ (ราวหนึ่งในสามของความสูง) = หมวดที่กำลังดู
  const highlight = useCallback(() => {
    const el = body.current;
    if (!el) return;
    if (navClicked.current) { setActive(navClicked.current); return; }
    const rect = el.getBoundingClientRect();
    const top = rect.top + Math.min(160, rect.height * 0.3);
    let current = null;
    for (const s of el.querySelectorAll('.sec')) {
      if (s.offsetParent === null) continue;
      if (s.getBoundingClientRect().top <= top) current = s.id === 'sec-11-off' ? 'sec-11' : s.id;
    }
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) current = 'sec-11'; // เลื่อนถึงล่างสุด
    setActive(current || 'sec-0');
  }, []);

  const goSection = (id) => {
    navClicked.current = id;
    const target = document.getElementById(id === 'sec-11' && mode === 'cost' ? 'sec-11-off' : id);
    if (target) target.scrollIntoView({ block: 'start' });
    setActive(id);
  };

  useEffect(() => { if (body.current) body.current.scrollTop = 0; navClicked.current = null; setActive('sec-0'); }, [scrollReset]);
  useEffect(() => { if (!hidden) highlight(); }, [hidden, mode, highlight]);

  const warnFor = new Map();
  if (checks) for (const c of checks) if (CHECK_SECTION[c.title]) warnFor.set(CHECK_SECTION[c.title], c.message || 'ยังไม่ครบ');

  const saveState = dirty
    ? (
      <span className="text-xs text-warn" title="ร่างเก็บในเบราว์เซอร์ของเครื่องนี้ รีเฟรชแล้วไม่หาย">
        ● ร่าง · ยังไม่ได้บันทึกลง Access{draftSaved ? ` · เก็บร่างอัตโนมัติ ${new Date(draftSaved).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}` : ''}
      </span>
    )
    : recordId ? <span className="text-xs text-ok">✓ ID {recordId} บันทึกแล้ว</span>
      : <span className="text-xs">ฟอร์มใหม่ (ยังไม่ได้บันทึก)</span>;

  const segBtn = (m, label) => (
    <button
      type="button" role="radio" aria-checked={mode === m} onClick={() => setMode(m)}
      className={`h-8 cursor-pointer rounded-md px-3 ${mode === m ? 'bg-white font-semibold text-accent-dark shadow-[0_1px_2px_rgba(0,0,0,.12)]' : 'text-ink-2'}`}
    >{label}</button>
  );

  return (
    <section className={hidden ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 border-b border-line bg-white px-4 py-2.5">
        <a href="#list" className="btn btn-ghost">‹ รายการ</a>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-lbl">วันที่รับ <Ex x="xADATE" ph={DATE_PH} w={96} /></label>
          <label className="inline-lbl">เลขที่ <In c="N2" ph="กรอกข้อมูล" w={150} strong className="!h-[34px]" /></label>
          <label className="inline-lbl">แก้ไขครั้งที่ <In c="O5" w={56} className="!h-[34px]" /></label>
          {saveState}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
          <div role="radiogroup" aria-label="ประเภทใบสอบถาม" className="inline-flex gap-0.5 rounded-lg bg-row p-[3px]">
            {segBtn('cost', 'สอบถามต้นทุน')}
            {segBtn('production', 'สอบถามการผลิตหม้อแปลง')}
          </div>
          <button className="btn" type="button" onClick={onDraft} title="เก็บไว้ในเครื่องนี้ก่อน ยังไม่บันทึกลง Access">บันทึกร่าง</button>
          <button className="btn btn-primary" type="button" onClick={onReview}>ตรวจสอบและบันทึก…</button>
          <button className="btn" type="button" onClick={onPdf}>สร้าง PDF…</button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav aria-label="หมวดของฟอร์ม" className="flex w-40 flex-none flex-col gap-0.5 overflow-auto border-r border-line bg-white px-2 py-3 xl:w-[180px]">
          {SECTIONS.map((s) => (
            <a
              key={s.id} href={`#${s.id}`} onClick={(e) => { e.preventDefault(); goSection(s.id); }}
              className={`flex justify-between gap-1.5 whitespace-nowrap rounded-md px-2.5 py-[7px] text-[13px] leading-5 ${active === s.id ? 'bg-accent-soft font-semibold text-accent-dark' : 'text-ink-2 hover:bg-bg'}`}
            >
              {s.nav}
              {warnFor.has(s.id) && <span title={warnFor.get(s.id)} className="size-2 self-center rounded-full bg-amber-600" />}
            </a>
          ))}
        </nav>
        <div
          ref={body} onScroll={highlight}
          onWheel={() => { navClicked.current = null; }} onTouchStart={() => { navClicked.current = null; }}
          onKeyDown={() => { navClicked.current = null; }} onMouseDown={() => { navClicked.current = null; }}
          className="flex min-w-0 flex-1 flex-col gap-4 overflow-auto scroll-smooth px-5 pt-4 pb-10"
        >
          <FormSections />
        </div>
        <aside aria-label="ความครบถ้วนของฟอร์ม" className="hidden w-[220px] flex-none flex-col gap-2.5 overflow-auto border-l border-line bg-white p-4 xl:flex">
          <h2 className="m-0 text-[15px] font-bold">ตรวจตามชีต Check Err</h2>
          <p className="small m-0">Excel ตรวจตอนสร้าง PDF ผลล่าสุดแสดงที่นี่</p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
            {checks === null && <li className="small">ยังไม่ได้ตรวจ — กดสร้าง PDF เพื่อให้ Excel ตรวจ</li>}
            {checks && !checks.length && <li><b className="text-ok">✓ </b>Excel ตรวจแล้ว ครบทุกหัวข้อ</li>}
            {checks && checks.map((c, i) => {
              const sec = CHECK_SECTION[c.title];
              return (
                <li
                  key={i} title={sec ? 'ไปที่หมวดนี้' : undefined} onClick={sec ? () => goSection(sec) : undefined}
                  className={sec ? '-mx-1.5 -my-1 cursor-pointer rounded-md px-1.5 py-1 hover:bg-warn-bg' : ''}
                >
                  <b className="text-warn">! </b><b>{c.title}</b> — {c.message || ''}
                </li>
              );
            })}
          </ul>
          <div className="mt-auto rounded-md bg-bg p-2.5 text-xs leading-[1.7] text-muted">
            <span className="inline-block h-3 w-3.5 rounded-sm border border-l-[3px] border-line-2 border-l-accent align-[-1px]" /> ช่องขอบน้ำเงิน = บันทึกลง Access<br />ช่องอื่นใช้แค่ตอนพิมพ์ PDF
          </div>
        </aside>
      </div>
    </section>
  );
}
