// หน้ารายการใบสอบถาม: ค้นหา กรอง เลือก ดับเบิลคลิก/Enter เพื่อเปิด
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, json } from '../lib/api';
import { StatusBadge, Check } from './ui';

const noOf = (r) => String(r['เลขที่ต้นทุน'] || '').trim();
const td = 'max-w-[180px] overflow-hidden text-ellipsis whitespace-nowrap border-t border-row px-2.5 py-[9px]';

export default function ListView({ hidden, reload, selected, setSelected, onOpen, setDb, draftRecIds = new Set() }) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [hasNo, setHasNo] = useState(true);
  const [limit, setLimit] = useState('200');
  const [list, setList] = useState([]);
  const [msg, setMsg] = useState('กำลังโหลด…');
  const tbody = useRef();

  const load = useCallback(async (silent) => {
    if (!silent) setMsg('กำลังโหลด…');
    const s = q.trim();
    const url = s ? `/api/t-data?limit=${limit}&search=${encodeURIComponent(s.slice(0, 50))}` : `/api/t-data?limit=${limit}&recent=1${hasNo ? '&hasno=1' : ''}`;
    let res;
    try {
      res = await api('GET', url);
      // API รุ่นเก่าไม่รองรับ hasno → โหลดแบบเดิมแล้วกรองในหน้าจอแทน
      if (!res.ok && res.status !== 503 && url.includes('&hasno=1')) res = await api('GET', url.replace('&hasno=1', ''));
    } catch (err) { setMsg(`ติดต่อ API ไม่ได้: ${err.message}`); return; }
    if (!res.ok) {
      const d = await json(res);
      setMsg(`โหลดไม่สำเร็จ (${res.status}) ${d.error || ''}`);
      setDb(res.status === 503 ? { kind: 'wait', text: 'Access ถูกล็อก' } : { kind: 'bad', text: 'ต่อ Access ไม่ได้' });
      return;
    }
    setDb({ kind: 'ok', text: 'Access เชื่อมต่อแล้ว' });
    setList(await res.json());
    setMsg('');
  }, [q, limit, hasNo, setDb]);

  // โหลดใหม่เมื่อกลับมาหน้านี้ / บันทึกแล้ว / เปลี่ยนตัวกรองที่ต้องถาม API
  useEffect(() => { load(); }, [reload, limit, hasNo]); // eslint-disable-line react-hooks/exhaustive-deps
  // พิมพ์ค้นหา → รอ 300 ms แล้วค่อยถาม
  const typed = useRef(false);
  useEffect(() => {
    if (!typed.current) return undefined;
    const t = setTimeout(() => load(), 300);
    return () => clearTimeout(t);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const onSearch = (v) => { typed.current = true; setQ(v); };

  const rows = useMemo(() => list.filter((r) => (!status || String(r['Status-Cost'] || '').toUpperCase() === status) && (!hasNo || noOf(r))), [list, status, hasNo]);
  const count = msg || `${rows.length.toLocaleString('th-TH')} รายการ${q.trim() ? ' ที่ตรงกับคำค้น' : ' ล่าสุด'}`;
  const sel = list.find((x) => x.ID === selected);

  const onKey = (e, r) => {
    if (e.key === 'Enter') { e.preventDefault(); onOpen(r.ID); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const tr = e.currentTarget;
      const next = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
      if (next && next.dataset.id) next.focus();
    }
  };

  return (
    <section className={hidden ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      <div className="flex items-end gap-3 px-6 pt-5 pb-2.5">
        <div className="flex-1"><h1 className="m-0 text-[22px] font-bold">รายการใบสอบถาม</h1><p className="mt-0.5 mb-0 text-[13px] text-muted">{count}</p></div>
        <a className="btn btn-primary" href="#new">+ ฟอร์มใหม่</a>
      </div>
      <div className="flex flex-wrap items-center gap-2.5 px-6 pb-3">
        <label className="max-w-[440px] flex-[1_1_280px]">
          <span className="sr-only">ค้นหา</span>
          <input type="search" className="in h-[38px] px-3" placeholder="ค้นหาเลขที่ต้นทุน โครงการ หรือลูกค้า" autoComplete="off" value={q} onChange={(e) => onSearch(e.target.value)} />
        </label>
        <label className="inline-lbl">สถานะ
          <select className="in h-[38px] w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">ทั้งหมด</option><option value="W">W — กำลังทำ</option><option value="C">C — เสร็จแล้ว</option>
          </select>
        </label>
        <Check checked={hasNo} onChange={setHasNo}>เฉพาะที่มีเลขที่</Check>
        <label className="inline-lbl">แสดง
          <select className="in h-[38px] w-auto" value={limit} onChange={(e) => setLimit(e.target.value)}>
            <option>50</option><option>200</option><option>1000</option>
          </select>
        </label>
        <button className="btn" type="button" onClick={() => load()}>รีเฟรช</button>
      </div>
      <div className="flex min-h-0 flex-1 gap-3 px-6 pb-4 2xl:gap-4">
        <div className="min-w-0 flex-1 overflow-auto rounded-lg border border-line bg-white shadow-[0_1px_2px_rgba(16,24,40,.06)]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:border-b [&>th]:border-line [&>th]:bg-bg [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap [&>th]:text-muted">
                <th>เลขที่ต้นทุน</th><th>ครั้งที่</th><th>โครงการ</th><th>ลูกค้า</th><th className="!text-right">kVA</th><th>S/O</th><th>สถานะ</th>
              </tr>
            </thead>
            <tbody ref={tbody}>
              {rows.map((r) => (
                <tr
                  key={r.ID} data-id={r.ID} tabIndex={0} title="ดับเบิลคลิกหรือกด Enter เพื่อเปิด"
                  className={`cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${selected === r.ID ? 'bg-accent-soft' : 'hover:bg-[#F7F9FC]'}`}
                  onClick={() => setSelected(r.ID)} onFocus={() => setSelected(r.ID)}
                  onDoubleClick={() => onOpen(r.ID)} onKeyDown={(e) => onKey(e, r)}
                >
                  <td className={td}>
                    {noOf(r) ? <b>{noOf(r)}</b> : <span className="text-muted">(ไม่มีเลขที่) · ID {r.ID}</span>}
                    {draftRecIds.has(r.ID) && <span title="มีร่างที่ยังไม่ได้บันทึกลง Access" className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-px text-[11px] text-warn">มีร่าง</span>}
                  </td>
                  <td className={td}>{r['แก้ไขครั้งที่'] ?? ''}</td>
                  <td className={td}>{r['โครงการ']}</td>
                  <td className={td}>{r['ชื่อลูกค้า1']}</td>
                  <td className={`${td} text-right`}>{r.KVA}</td>
                  <td className={td}>{r.SO}</td>
                  <td className={td}><StatusBadge value={r['Status-Cost']} /></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={7} className={`${td} text-muted`}>ไม่พบรายการ</td></tr>}
            </tbody>
          </table>
        </div>
        <aside aria-label="รายละเอียดรายการที่เลือก" className="flex w-[270px] flex-none flex-col gap-3.5 overflow-auto rounded-lg border border-line bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.06)] 2xl:w-[320px] 2xl:p-[18px]">
          {!sel ? <p className="m-0 text-muted">เลือกรายการทางซ้ายเพื่อดูรายละเอียด</p> : (
            <>
              <div>
                <div className="small">เลขที่ต้นทุน</div>
                <div className="text-xl font-bold">{sel['เลขที่ต้นทุน'] || <span className="text-muted">(ไม่มีเลขที่)</span>}</div>
                <div className="small">แก้ไขครั้งที่ {sel['แก้ไขครั้งที่'] ?? '-'} · ID {sel.ID}</div>
              </div>
              <dl className="m-0 grid grid-cols-[88px_minmax(0,1fr)] gap-x-2.5 gap-y-1.5 text-[13px] [&_dd]:m-0 [&_dd]:[overflow-wrap:anywhere] [&_dt]:text-muted">
                <dt>โครงการ</dt><dd>{sel['โครงการ'] || '—'}</dd>
                <dt>ลูกค้า</dt><dd>{sel['ชื่อลูกค้า1'] || '—'}</dd>
                <dt>สเปก</dt><dd>{[sel.KVA && `${sel.KVA} kVA`, sel.PH && `${sel.PH} เฟส`].filter(Boolean).join(' · ') || '—'}</dd>
                <dt>S/O · W/O</dt><dd>{sel.SO || '—'} · {sel.WO || '—'}</dd>
                <dt>สถานะ</dt><dd>{sel['Status-Cost'] ? <StatusBadge value={sel['Status-Cost']} /> : '—'}</dd>
              </dl>
              <button className="btn btn-primary w-full justify-center" type="button" onClick={() => onOpen(sel.ID)}>เปิดแก้ไข</button>
              <button className="btn w-full justify-center" type="button" onClick={() => onOpen(sel.ID, 'cost')}>PDF ใบสอบถามต้นทุน</button>
              <button className="btn w-full justify-center" type="button" onClick={() => onOpen(sel.ID, 'production')}>PDF ใบสอบถามการผลิต</button>
              <p className="m-0 rounded-md bg-canvas px-2.5 py-2 text-xs text-muted">บันทึกลง Access เฉพาะช่องขอบน้ำเงิน ช่องอื่นและบางตัวเลือกจะกลับเป็นค่าเริ่มต้นเมื่อเปิดรายการ</p>
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
