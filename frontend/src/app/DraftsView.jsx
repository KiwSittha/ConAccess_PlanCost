// หน้าแบบร่าง: ฟอร์มที่ยังไม่ได้บันทึกลง Access (เก็บในเบราว์เซอร์ของเครื่องนี้ — ดู lib/drafts.js)
import { whenText } from '../lib/drafts';

const td = 'max-w-[220px] overflow-hidden text-ellipsis whitespace-nowrap border-t border-row px-2.5 py-[9px]';

export default function DraftsView({ hidden, drafts, onOpen, onDelete }) {
  return (
    <section className={hidden ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      <div className="flex items-end gap-3 px-6 pt-5 pb-2.5">
        <div className="flex-1">
          <h1 className="m-0 text-[22px] font-bold">แบบร่าง</h1>
          <p className="mt-0.5 mb-0 text-[13px] text-muted">{drafts.length ? `${drafts.length} ร่าง · ยังไม่ได้บันทึกลง Access` : 'ยังไม่มีร่าง'}</p>
        </div>
        <a className="btn btn-primary" href="#new">+ ฟอร์มใหม่</a>
      </div>
      <div className="mx-6 mb-3 rounded-md border border-line bg-white px-3 py-2 text-xs leading-relaxed text-muted">
        ร่างเก็บไว้ในเบราว์เซอร์ของเครื่องนี้เท่านั้น — รีเฟรชหรือปิดเครื่องแล้วยังอยู่ แต่เปิดจากเครื่องอื่น เบราว์เซอร์อื่น
        หรือที่อยู่เว็บอื่น (เช่น ลิงก์ Tunnel ใหม่) จะไม่เห็น และหายถ้าล้างข้อมูลเบราว์เซอร์ · เปิดร่างแล้วกด
        <b> ตรวจสอบและบันทึก</b> เพื่อบันทึกลง Access (บันทึกสำเร็จแล้วร่างจะถูกลบเอง)
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6 pb-4">
        <div className="overflow-hidden rounded-lg border border-line bg-white shadow-[0_1px_2px_rgba(16,24,40,.06)]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="[&>th]:border-b [&>th]:border-line [&>th]:bg-bg [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap [&>th]:text-muted">
                <th>เลขที่ต้นทุน</th><th>โครงการ</th><th>ลูกค้า</th><th>ประเภท</th><th>แก้ล่าสุด</th><th className="!text-right"> </th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => (
                <tr
                  key={d.id} data-draft={d.id} tabIndex={0} title="ดับเบิลคลิกหรือกด Enter เพื่อเปิดร่าง"
                  className="cursor-pointer hover:bg-[#F7F9FC] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  onDoubleClick={() => onOpen(d.id)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(d.id); }}
                >
                  <td className={td}>{d.no ? <b>{d.no}</b> : <span className="text-muted">(ยังไม่มีเลขที่)</span>}</td>
                  <td className={td}>{d.project}</td>
                  <td className={td}>{d.customer}</td>
                  <td className={td}>
                    {d.recId
                      ? <span className="rounded-full bg-sky-100 px-2 py-px text-xs text-sky-800">แก้รายการ ID {d.recId}</span>
                      : <span className="rounded-full bg-amber-100 px-2 py-px text-xs text-warn">รายการใหม่</span>}
                  </td>
                  <td className={td}>{whenText(d.updated)}</td>
                  <td className={`${td} text-right`}>
                    <span className="inline-flex gap-2">
                      <button type="button" className="btn btn-primary !h-8" onClick={() => onOpen(d.id)}>เปิด</button>
                      <button type="button" className="btn !h-8" aria-label={`ลบร่าง ${d.no || ''}`} onClick={() => onDelete(d.id)}>ลบ</button>
                    </span>
                  </td>
                </tr>
              ))}
              {!drafts.length && <tr><td colSpan={6} className={`${td} text-muted`}>ไม่มีร่าง — ฟอร์มที่กรอกแล้วยังไม่ได้บันทึกลง Access จะถูกเก็บเป็นร่างให้อัตโนมัติ</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
