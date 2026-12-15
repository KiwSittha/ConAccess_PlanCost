// เปิด / พิมพ์ / บันทึก PDF ที่สร้างแล้ว — ในโปรแกรม .exe ใช้ window.desktop, ในเบราว์เซอร์ใช้ของเบราว์เซอร์
import { desktop } from './api';

const bufOf = async (item) => item.buf || (await (await fetch(item.url)).arrayBuffer());

// ไฟล์ที่ยังไม่ได้บันทึก: เขียนเป็นไฟล์ชั่วคราวไว้เปิด/พิมพ์
async function localPath(item) {
  if (item.path) return item.path;
  if (!item.tmp) item.tmp = (await desktop.tempPdf(item.name, await bufOf(item))).path;
  return item.tmp;
}

export async function openPdfItem(item) {
  if (desktop) desktop.openPath(await localPath(item));
  else window.open(item.url, '_blank');
}

export async function printPdfItem(item) {
  if (desktop) return desktop.printPdf(await localPath(item));
  const f = document.createElement('iframe');
  f.style.display = 'none';
  f.src = item.url;
  f.onload = () => { try { f.contentWindow.print(); } catch { window.open(item.url, '_blank'); } };
  document.body.appendChild(f);
  return undefined;
}

/** ถามที่บันทึก (โปรแกรมจำโฟลเดอร์ล่าสุด) · คืน true ถ้าบันทึกแล้ว — item.path จะเป็นที่อยู่ไฟล์ */
export async function saveAsPdfItem(item, toast) {
  if (desktop) {
    let r = null;
    try { r = await desktop.saveAs(item.name, await bufOf(item)); }
    catch (err) { toast(`บันทึกไม่สำเร็จ: ${String(err.message || err).replace(/^Error invoking remote method '\w+': (Error: )?/, '')}`, 'err'); }
    if (r && r.path) { item.path = r.path; toast(`บันทึกที่ ${r.path}`, 'ok'); return true; }
    return false;
  }
  const a = document.createElement('a');
  a.href = item.url; a.download = item.name; a.click();
  return false;
}
