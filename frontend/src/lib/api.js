// เรียก API ของเครื่องกลาง (หรือตัวกลางในโปรแกรม .exe ที่ส่งต่อให้)
// 401 = ต้องใส่รหัสใหม่ → ไปหน้าเข้าสู่ระบบ แล้วกลับมาหน้าเดิม

let isDirty = () => false;
/** ให้ api() รู้ว่ามีข้อมูลที่ยังไม่ได้บันทึก (ถามก่อนพาไปหน้าเข้าสู่ระบบ) */
export function setDirtyCheck(fn) { isDirty = fn; }

export async function api(method, url, body, extraHeaders = {}) {
  const res = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && url.startsWith('/api/') && !url.startsWith('/api/login')) {
    if (isDirty() && !confirm('ต้องใส่รหัสผ่านใหม่ ข้อมูลที่ยังไม่ได้บันทึกจะหาย ไปหน้าใส่รหัสเลยไหม')) return res;
    location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.hash)}`;
  }
  return res;
}

export const json = async (res) => { try { return await res.json(); } catch { return {}; } };

/** มีเมื่อเปิดในโปรแกรม (Electron) — ดู desktop/preload.js */
export const desktop = typeof window !== 'undefined' ? window.desktop || null : null;
