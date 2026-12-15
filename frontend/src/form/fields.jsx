// ชิ้นส่วนของฟอร์ม — ทุกช่องผูกกับเซลล์บนชีต "หน้าแรก" ของ PlanCost2020UI-Rev10.xlsm
//   <In c="E8"/>                 ช่องกรอก → inputs.E8
//   <Sel l="Setup!J24"/>         dropdown → controls['Setup!J24'] = เลขตัวเลือก (1..n)
//   <Radio l="Setup!F46" v={1}>  ปุ่มเลือก → controls['Setup!F46'] = 1
//   <Check l="Setup!F17">        ช่องติ๊ก → controls['Setup!F17'] = true/false
//   <Ex x="xADATE"/>             ช่องที่มีเฉพาะในโปรแกรม (ไม่ขึ้นใน PDF) → extras.xADATE
// ตัวเลือกของ dropdown มาจาก spec (สร้างจากไฟล์ Excel) จึงตรงกับ Excel เสมอ
// คลาส fld / lbl / group / group-title / xt-h / xt-v / opt ใช้หาชื่อช่องตอนแสดงหน้าตรวจสอบ (ReviewDialog)
import { useForm } from './FormContext';
import { M, HZ, DB_INPUTS, DB_LINKS } from '../lib/mapping';

const cx = (...a) => a.filter(Boolean).join(' ');
const widthStyle = (w) => (w ? { width: w, flex: `0 0 ${w}px` } : undefined);

export function In({ c, ph = 'ระบุ', w, strong, className }) {
  const f = useForm();
  return (
    <input
      className={cx('in', DB_INPUTS.has(c) && 'in-db', f.loaded.has(c) && 'in-loaded', f.invalid.has(c) && 'in-invalid', strong && 'font-semibold', className)}
      data-in={c} placeholder={ph} style={widthStyle(w)} autoComplete="off"
      value={f.form.inputs[c] ?? ''} onChange={(e) => f.setInput(c, e.target.value)}
    />
  );
}

export function Ex({ x, ph, w }) {
  const f = useForm();
  return (
    <input
      className={cx('in in-db', f.loaded.has(x) && 'in-loaded', f.invalid.has(x) && 'in-invalid')}
      data-extra={x} placeholder={ph} style={widthStyle(w)} autoComplete="off"
      value={f.form.extras[x] ?? ''} onChange={(e) => f.setExtra(x, e.target.value)}
    />
  );
}

export function Sel({ l, w }) {
  const f = useForm();
  const db = DB_LINKS.has(l) && 'in-db';
  if (l === HZ.link) {
    return (
      <select className={cx('in', db)} data-sel={l} style={widthStyle(w)} value={f.form.inputs[HZ.input] || ''} onChange={(e) => f.setInput(HZ.input, e.target.value)}>
        {!f.form.inputs[HZ.input] && <option value="" disabled hidden></option>}
        {HZ.options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  const def = f.spec.controls.find((c) => c.kind === 'select' && c.link === l);
  const extra = (M.CONTROLS.find((c) => c.link === l) || {}).extraOptions || [];
  const options = def ? [...def.options, ...extra] : [];
  const v = f.form.controls[l];
  const has = v >= 1 && v <= options.length;
  return (
    <select className={cx('in', db)} data-sel={l} style={widthStyle(w)} value={has ? String(v) : ''} onChange={(e) => f.setControl(l, Number(e.target.value))}>
      {!has && <option value="" disabled hidden></option>}
      {options.map((o, i) => <option key={i} value={i + 1}>{o || '—'}</option>)}
    </select>
  );
}

function Opt({ link, children, extra }) {
  return (
    <span className={cx('opt inline-flex min-h-8 flex-wrap items-center gap-2 [&_.in]:h-8', DB_LINKS.has(link) && '-ml-2.5 border-l-[3px] border-accent pl-[7px]')}>
      <label className="inline-flex cursor-pointer items-center gap-1.5">{children}</label>
      {extra}
    </span>
  );
}

export function Radio({ l, v, t, extra }) {
  const f = useForm();
  return (
    <Opt link={l} extra={extra}>
      <input type="radio" data-radio={l} name={`r-${l}`} value={v} checked={f.form.controls[l] === v} onChange={() => f.setControl(l, v)} />
      <span>{t}</span>
    </Opt>
  );
}

export function Check({ l, t, extra }) {
  const f = useForm();
  return (
    <Opt link={l} extra={extra}>
      <input type="checkbox" data-check={l} checked={f.form.controls[l] === true} onChange={(e) => f.setControl(l, e.target.checked)} />
      <span>{t}</span>
    </Opt>
  );
}

/** แสดงเฉพาะเมื่อเป็นใบสอบถามแบบนั้น (ซ่อนไว้ ไม่ได้เอาออก ค่าในช่องยังอยู่) */
export function ModeOnly({ mode, children, as: Tag = 'span', className }) {
  const f = useForm();
  return <Tag className={cx(className, f.mode !== mode && 'hidden')}>{children}</Tag>;
}

export const Hint = ({ children, mode }) => {
  const el = <span className="text-xs text-faint">{children}</span>;
  return mode ? <ModeOnly mode={mode}>{el}</ModeOnly> : el;
};

/** ช่องกรอกพร้อมชื่อ */
export function Fld({ label, span = 1, children }) {
  return (
    <label className="fld flex min-w-0 flex-col gap-1 text-[13px] text-ink-2" style={{ gridColumn: `span ${span}` }}>
      <span className="lbl">{label}</span>
      {children}
    </label>
  );
}

export function T({ label, c, span, ph, w, suffix, hint, hintMode }) {
  return (
    <Fld label={label} span={span}>
      {suffix ? <span className="flex items-center gap-2"><In c={c} ph={ph} w={w} /><Suffix>{suffix}</Suffix></span> : <In c={c} ph={ph} w={w} />}
      {hint && <Hint mode={hintMode}>{hint}</Hint>}
    </Fld>
  );
}

export const S = ({ label, l, span }) => <Fld label={label} span={span}><Sel l={l} /></Fld>;
export const Suffix = ({ children }) => <span className="text-[13px] leading-tight text-muted">{children}</span>;
export const Grid = ({ n, children }) => <div className="grid gap-x-3.5 gap-y-3" style={{ gridTemplateColumns: `repeat(${n},minmax(0,1fr))` }}>{children}</div>;
export const Col = ({ children, align }) => <div className={cx('flex flex-col items-start gap-0.5 pl-1', align && '[&_.opt>label]:min-w-[104px]')}>{children}</div>;
export const HRow = ({ children }) => <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>;
export const Sub = ({ children }) => <div className="ml-[26px] flex flex-col items-start gap-1">{children}</div>;
export const Small = ({ children }) => <span className="small">{children}</span>;
export const Group = ({ title, children }) => (
  <div className="group flex flex-col gap-2"><div className="group-title text-[13px] font-semibold">{title}</div>{children}</div>
);
export const Note = ({ children, warn }) => (
  <p className={cx('m-0 rounded-md px-2.5 py-2 text-xs', warn ? 'bg-warn-bg text-warn' : 'bg-bg text-muted')}>{children}</p>
);

export function Section({ id, num, title, sub, children, off }) {
  return (
    <section id={id} className={cx('sec flex scroll-mt-3 flex-col gap-4 rounded-lg border border-line px-5 pt-4 pb-[18px] shadow-[0_1px_2px_rgba(16,24,40,.06)]', off ? 'border-dashed border-line-2 bg-[#F6F8FB]' : 'bg-white')}>
      <header className="flex flex-wrap items-center gap-2.5">
        <span className={cx('flex size-[26px] items-center justify-center rounded-md text-[13px] font-bold text-white', off ? 'bg-[#9AA5B1]' : 'bg-accent')}>{num}</span>
        <h2 className="m-0 text-base font-bold">{title}</h2>
        <span className="text-[13px] text-muted">{sub}</span>
      </header>
      {children}
    </section>
  );
}

/** ตารางแบบ Excel: หัวข้อ 1 แถว + ค่า 1 แถว · cols = [[หัวข้อ, ความกว้าง, ช่อง], ...] */
export function XTable({ cols }) {
  return (
    <div className="grid overflow-hidden rounded-lg border border-th-line" style={{ gridTemplateColumns: cols.map((c) => `minmax(0,${c[1]}fr)`).join(' ') }}>
      {cols.map((c, i) => <div key={`h${i}`} className="xt-h flex min-h-10 items-end border-r border-th-line bg-th px-2.5 py-2 text-xs font-semibold text-th-ink">{c[0]}</div>)}
      {cols.map((c, i) => <div key={`v${i}`} className="xt-v flex min-w-0 flex-col gap-1.5 border-t border-r border-t-th-line border-r-line p-2">{c[2]}</div>)}
    </div>
  );
}
