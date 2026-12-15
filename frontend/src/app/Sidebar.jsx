// แถบซ้าย: เมนู + สถานะ Access / Excel + ออกจากระบบ
import { Dot } from './ui';
import { TEXT_SIZES } from '../lib/textSize';

const ICONS = {
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  new: <path d="M12 5v14M5 12h14" />,
  drafts: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  pdfs: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></>,
};
const ITEMS = [['list', 'รายการใบสอบถาม'], ['new', 'ฟอร์มใหม่'], ['drafts', 'แบบร่าง'], ['pdfs', 'PDF ล่าสุด']];

// สถานะ Excel (เปิดค้าง/พักเองอัตโนมัติที่เครื่องกลาง ผู้ใช้ไม่ต้องกด)
const XL_TEXT = {
  off: 'Excel: พัก · เปิดเองเมื่อสร้าง PDF', starting: 'กำลังเปิด Excel…', ready: 'Excel พร้อม',
  preparing: 'Excel พร้อม', busy: 'Excel กำลังสร้าง PDF…', stopping: 'Excel กำลังพัก…',
};
const XL_DOT = { off: '', starting: 'wait', ready: 'ok', preparing: 'ok', busy: 'wait', stopping: 'wait' };

function excelView(st) {
  if (st === undefined) return { dot: '', text: 'Excel: กำลังตรวจ…', hint: '' };
  if (!st) return { dot: 'bad', text: 'Excel: ตรวจสถานะไม่ได้', hint: '' };
  if (st.engine === 'none') return { dot: 'bad', text: 'Excel: เครื่องกลางไม่มี Excel', hint: '' };
  if (st.mode === 'off') return { dot: '', text: 'Excel: สร้างแบบปกติ', hint: '' };
  let hint;
  if (st.queue > 1) hint = `คิว PDF ตอนนี้ ${st.queue} ใบ`;
  else if (st.on && st.lastMs) hint = `PDF ล่าสุด ${(st.lastMs / 1000).toFixed(1)} วินาที · พักเองถ้าไม่มีใครใช้ ${st.idleMin} นาที`;
  else if (st.on) hint = `พักเองถ้าไม่มีใครใช้ ${st.idleMin} นาที`;
  else hint = 'ใบแรกช้ากว่าเล็กน้อย ใบต่อไปเร็ว';
  return { dot: XL_DOT[st.state] || '', text: XL_TEXT[st.state] || `Excel: ${st.state}`, hint };
}

// ตัว "ก" ขนาดต่างกันบนปุ่มเลือกขนาดตัวอักษร
const SAMPLE_PX = { s: 11, m: 13, l: 15, xl: 17 };

export default function Sidebar({ nav, db, excel, auth, onLogout, draftCount = 0, textSize = 'm', onTextSize }) {
  const xl = excelView(excel);
  return (
    <nav aria-label="เมนูหลัก" className="flex w-[220px] flex-none flex-col gap-1 border-r border-line-2/60 bg-side px-2.5 py-3.5">
      <div className="flex items-center gap-2.5 px-1.5 pt-1 pb-3.5">
        <img src="/logo.jpeg" alt="" className="h-8 w-[30px] object-contain" />
        <div><strong className="block text-[15px]">PlanCost</strong><span className="block text-[11px] text-muted">ใบสอบถามต้นทุน / การผลิต</span></div>
      </div>
      {ITEMS.map(([k, label]) => (
        <a key={k} href={`#${k}`} className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 ${nav === k ? 'bg-white font-semibold text-accent-dark shadow-[0_1px_3px_rgba(16,24,40,.12)]' : 'text-ink-2 hover:bg-white/60'}`}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] fill-none stroke-current stroke-2">{ICONS[k]}</svg>{label}
          {k === 'drafts' && draftCount > 0 && (
            <span aria-label={`${draftCount} ร่าง`} className="ml-auto rounded-full bg-amber-100 px-2 text-xs font-semibold text-warn">{draftCount}</span>
          )}
        </a>
      ))}
      <div className="flex-1" />
      <div className="px-1.5 pb-3">
        <div id="text-size-label" className="mb-1.5 text-xs text-muted">ขนาดตัวอักษร</div>
        <div role="radiogroup" aria-labelledby="text-size-label" className="flex gap-0.5 rounded-lg bg-white/70 p-[3px]">
          {TEXT_SIZES.map((s) => (
            <button
              key={s.id} type="button" role="radio" aria-checked={textSize === s.id} aria-label={s.label} title={s.label}
              onClick={() => onTextSize && onTextSize(s.id)}
              className={`flex h-8 flex-1 cursor-pointer items-center justify-center rounded-md leading-none ${textSize === s.id ? 'bg-accent font-semibold text-white' : 'text-ink-2 hover:bg-white'}`}
              style={{ fontSize: SAMPLE_PX[s.id] }}
            >ก</button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2 border-t border-line-2/60 px-1.5 pt-3 text-xs text-muted">
        <div className="flex items-center gap-2"><Dot kind={db.kind} /><span>{db.text}</span></div>
        <div className="flex items-center gap-2"><Dot kind={xl.dot} /><span className="min-w-0 flex-1">{xl.text}</span></div>
        {xl.hint && <div className="-mt-1 pl-4 text-[11px] leading-snug text-muted">{xl.hint}</div>}
        {auth && auth.required && (
          <button type="button" className="cursor-pointer self-start p-0 py-0.5 text-xs text-accent hover:underline" onClick={onLogout}>
            ออกจากระบบ{auth.user ? ` (${auth.user})` : ''}
          </button>
        )}
      </div>
    </nav>
  );
}
