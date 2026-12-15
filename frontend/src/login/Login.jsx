// หน้าเข้าสู่ระบบ (/login.html) — ชื่อผู้ใช้ + รหัสผ่าน → cookie 30 วัน แล้วกลับไปหน้าที่ตั้งใจเปิด
import { useEffect, useRef, useState } from 'react';

// กลับไปหน้าที่ตั้งใจเปิด (เฉพาะหน้าในเว็บนี้)
const nextRaw = new URLSearchParams(location.search).get('next') || '/app/';
const next = /^\/(?!\/)/.test(nextRaw) ? nextRaw : '/app/';

export default function Login() {
  const [users, setUsers] = useState(null); // { needUser, shared } เมื่อมีบัญชีผู้ใช้รายคน
  const [server, setServer] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const userEl = useRef();
  const pwEl = useRef();

  useEffect(() => {
    // ในแอป PlanCost ที่ต่อเครื่องกลาง: บอกว่าต่อเครื่องไหน และเปลี่ยนได้
    fetch('/__desktop/config').then((r) => (r.ok ? r.json() : null)).then((c) => { if (c && c.server) setServer(c.server); }).catch(() => {});
    fetch('/api/auth').then((r) => r.json()).then((a) => {
      if (a.ok) { location.replace(next); return; }
      if (a.usernames) { setUsers({ needUser: !a.shared, shared: !!a.shared }); setTimeout(() => userEl.current && userEl.current.focus()); }
      else pwEl.current && pwEl.current.focus();
    }).catch(() => pwEl.current && pwEl.current.focus());
  }, []);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: username.trim(), password }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) { location.replace(next); return; }
      setErr(d.error || `เข้าไม่ได้ (HTTP ${r.status})`);
    } catch (ex) { setErr(`ติดต่อเครื่องกลางไม่ได้: ${ex.message}`); }
    setBusy(false);
    pwEl.current && pwEl.current.select();
  }

  const field = 'h-10 w-full rounded-lg border border-line-2 px-3 focus:border-accent focus:outline-2 focus:outline-offset-1 focus:outline-accent';
  return (
    <div className="grid min-h-[calc(100vh/var(--ui-zoom,1))] place-items-center bg-[#F4F6F9]">
      <form onSubmit={submit} className="w-[min(380px,calc(100vw/var(--ui-zoom,1)-32px))] rounded-xl border border-[#E4E7EB] bg-white p-7 shadow-[0_8px_24px_rgba(15,23,42,.06)]">
        <div className="mb-5 flex items-center gap-2.5">
          <div className="grid size-[34px] place-items-center rounded-lg bg-accent font-semibold text-white">P</div>
          <div><h1 className="m-0 text-lg font-bold">PlanCost</h1><div className="text-xs text-[#616E7C]">ใบสอบถามต้นทุน / การผลิต</div></div>
        </div>
        {users && (
          <div>
            <label htmlFor="user" className="mb-1.5 block font-semibold">ชื่อผู้ใช้</label>
            <input id="user" ref={userEl} className={field} autoComplete="username" autoCapitalize="off" spellCheck="false" required={users.needUser} value={username} onChange={(e) => setUsername(e.target.value)} />
            {users.shared ? <div className="mt-1 mb-3 text-xs text-[#616E7C]">เว้นว่างได้ ถ้าใช้รหัสกลาง</div> : <div className="mb-3" />}
          </div>
        )}
        <label htmlFor="pw" className="mb-1.5 block font-semibold">รหัสผ่าน</label>
        <input id="pw" ref={pwEl} type="password" className={field} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="submit" disabled={busy} className="mt-4 h-10 w-full cursor-pointer rounded-lg bg-accent font-semibold text-white hover:bg-accent-dark disabled:cursor-default disabled:opacity-60">เข้าใช้งาน</button>
        {err && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[13px] text-red-700">{err}</div>}
        <div className="mt-3.5 text-xs leading-normal text-[#616E7C]">
          {server ? 'ขอชื่อผู้ใช้/รหัสผ่านจากผู้ดูแลเครื่องกลาง · แอปจะจำไว้จนกว่าจะกดออกจากระบบ' : 'ขอรหัสผ่านจากผู้ดูแลเครื่องกลาง · เครื่องนี้จะจำไว้ 30 วัน'}
        </div>
        {server && <div className="mt-3.5 text-xs text-[#616E7C]">เครื่องกลาง: <b>{server}</b> · <a className="text-accent" href="/setup.html">เปลี่ยน</a></div>}
      </form>
    </div>
  );
}
