// หน้า "PDF ล่าสุด": PDF ที่สร้างจากเครื่องนี้ในรอบนี้
import { openPdfItem, printPdfItem, saveAsPdfItem } from '../lib/pdf';

export default function PdfsView({ hidden, pdfs, onChange, toast }) {
  return (
    <section className={hidden ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
      <div className="px-6 pt-5 pb-2.5">
        <h1 className="m-0 text-[22px] font-bold">PDF ล่าสุด</h1>
        <p className="mt-0.5 mb-0 text-[13px] text-muted">PDF ที่สร้างจากเครื่องนี้</p>
      </div>
      <div className="mx-6 mb-4 overflow-auto rounded-lg border border-line bg-white shadow-[0_1px_2px_rgba(16,24,40,.06)]">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:border-b [&>th]:border-line [&>th]:bg-bg [&>th]:px-2.5 [&>th]:py-[9px] [&>th]:text-left [&>th]:font-semibold [&>th]:text-muted">
              <th>ไฟล์</th><th>สร้างเมื่อ</th><th></th>
            </tr>
          </thead>
          <tbody className="[&_td]:border-t [&_td]:border-row [&_td]:px-2.5 [&_td]:py-[9px]">
            {pdfs.length ? pdfs.map((p, i) => (
              <tr key={i}>
                <td>{p.name}<div className="small">{p.path || 'ยังไม่ได้บันทึก'}</div></td>
                <td className="whitespace-nowrap">{p.time.toLocaleString('th-TH')}</td>
                <td className="flex gap-1.5 whitespace-nowrap">
                  <button className="btn" type="button" onClick={() => openPdfItem(p)}>เปิด</button>
                  <button className="btn" type="button" onClick={() => printPdfItem(p)}>พิมพ์</button>
                  <button className="btn" type="button" onClick={async () => { if (await saveAsPdfItem(p, toast)) onChange(); }}>บันทึกเป็น…</button>
                </td>
              </tr>
            )) : <tr><td colSpan={3} className="text-muted">ยังไม่มี PDF ในรอบนี้</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
