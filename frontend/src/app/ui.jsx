// ชิ้นส่วนหน้าตาที่ใช้ซ้ำ: หน้าต่าง, วงหมุนรอ, ป้ายสถานะ, กล่องข้อความ
import { useEffect } from 'react';

const cx = (...a) => a.filter(Boolean).join(' ');

export function Dialog({ title, sub, wide, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/45 p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" className={cx('flex max-h-[calc(100vh/var(--ui-zoom,1)-48px)] w-full flex-col overflow-hidden rounded-[10px] bg-white shadow-[0_20px_60px_rgba(0,0,0,.3)]', wide ? 'max-w-[860px]' : 'max-w-[720px]')}>
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="flex-1">
            <h2 className="m-0 text-lg font-bold">{title}</h2>
            {sub && <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">{sub}</div>}
          </div>
          <button type="button" aria-label="ปิด" className="size-[34px] cursor-pointer rounded-md text-[22px] leading-none text-ink-2 hover:bg-bg" onClick={onClose}>×</button>
        </div>
        <div className="flex flex-col gap-4 overflow-auto px-5 py-[18px]">{children}</div>
      </div>
    </div>
  );
}

export const DlgFoot = ({ children }) => (
  <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-line pt-3.5">{children}</div>
);

export const Spinner = () => <div className="mx-auto size-9 animate-spin rounded-full border-4 border-[#D6E2F5] border-t-accent" />;

export const Waiting = ({ children }) => <div className="flex flex-col gap-3 py-[30px] text-center"><Spinner />{children}</div>;

export const BoxErr = ({ children }) => <div className="rounded-lg border border-red-300 bg-red-50 px-3.5 py-3 text-[13px] text-err">{children}</div>;
export const BoxWarn = ({ children }) => <div className="rounded-lg border border-warn-line bg-warn-bg px-3.5 py-3 text-[13px]">{children}</div>;
export const BoxOk = ({ children }) => <div className="text-[15px] font-semibold text-ok">{children}</div>;

export function StatusBadge({ value }) {
  const s = String(value || '').trim().toUpperCase();
  if (!s) return null;
  const cls = s === 'W' ? 'bg-amber-100 text-warn' : s === 'C' ? 'bg-green-100 text-green-900' : 'bg-row text-muted';
  return <span className={cx('inline-block whitespace-nowrap rounded-full px-2 py-px text-xs', cls)}>{s === 'W' ? 'W · กำลังทำ' : s === 'C' ? 'C · เสร็จแล้ว' : s}</span>;
}

export function Dot({ kind }) {
  const c = { ok: 'bg-ok', bad: 'bg-red-600', wait: 'bg-amber-600' }[kind] || 'bg-line-2';
  return <span className={cx('size-2 flex-none rounded-full', c)} />;
}

export function Toast({ toast }) {
  if (!toast) return null;
  return (
    <div role="status" aria-live="polite" className={cx('fixed right-5 bottom-11 z-[60] max-w-[420px] rounded-lg px-4 py-3 text-[13px] text-white shadow-[0_8px_24px_rgba(0,0,0,.25)]', toast.kind === 'err' ? 'bg-red-800' : 'bg-ink')}>
      {toast.msg}
    </div>
  );
}

export const Check = ({ checked, onChange, disabled, children, className }) => (
  <label className={cx('inline-lbl', className)}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {children}
  </label>
);
