// lib/drafts.js — แบบร่าง: ฟอร์มที่ยังไม่ได้บันทึกลง Access เก็บไว้ในเบราว์เซอร์ของเครื่องนี้ (localStorage)
//
// - รีเฟรช / ปิดแท็บ / ปิดเครื่อง ร่างยังอยู่
// - อยู่เฉพาะเบราว์เซอร์และที่อยู่เว็บที่ใช้เปิด (localhost, IP ในวงแลน, ลิงก์ Tunnel แยกกันคนละที่เก็บ)
// - ล้างข้อมูลเบราว์เซอร์ / โหมดไม่ระบุตัวตน = ร่างหาย
const KEY = 'plancost.drafts.v1';
const OPEN = 'plancost.openDraft'; // ร่างที่เปิดอยู่ในแท็บนี้ (รีเฟรชแล้วกลับมาที่ร่างเดิม)

function readAll() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
// โยน error ถ้าพื้นที่เต็มหรือเบราว์เซอร์ไม่ให้เก็บ — ผู้เรียกแจ้งผู้ใช้
function writeAll(all) { localStorage.setItem(KEY, JSON.stringify(all)); }

export const DRAFTS_KEY = KEY;
export const newDraftId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const listDrafts = () => Object.values(readAll()).sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
export const getDraft = (id) => (id ? readAll()[id] || null : null);
export const draftForRecord = (recId) => (recId ? listDrafts().find((d) => d.recId === recId) || null : null);
export function putDraft(d) { const all = readAll(); all[d.id] = d; writeAll(all); }
export function removeDraft(id) {
  const all = readAll();
  if (!all[id]) return;
  delete all[id];
  try { writeAll(all); } catch { /* ลบไม่ได้ก็ไม่เป็นไร */ }
}
export function rememberOpen(id) { try { if (id) sessionStorage.setItem(OPEN, id); else sessionStorage.removeItem(OPEN); } catch { /* ไม่มี sessionStorage */ } }
export function rememberedOpen() { try { return sessionStorage.getItem(OPEN); } catch { return null; } }

// เวลาแบบสั้น: วันนี้ 14:05 / 13 ธ.ค. 14:05
export function whenText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const t = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `วันนี้ ${t}` : `${d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} ${t}`;
}
