// app.js — โปรแกรม PlanCost (หน้ารายการ, ฟอร์ม, ตรวจสอบก่อนบันทึก, สร้าง PDF)
// ใช้ API เดิม: /api/t-data (Access) และ /api/plancost (Excel)
// การจับคู่ช่องกับคอลัมน์ใน Access อยู่ที่ ../plancost.mapping.js — ไฟล์เดียวกับที่เทสต์ใช้

(() => {
  const M = window.PlanCostMapping;
  const F = window.PlanCostForm;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const desktop = window.desktop || null; // มีเมื่อเปิดในโปรแกรม (Electron) — ดู desktop/preload.js

  const state = {
    spec: null,
    view: 'list',
    mode: 'cost',            // cost = สอบถามต้นทุน, production = สอบถามการผลิตหม้อแปลง
    recordId: null,          // ID ใน T-Data (null = ฟอร์มใหม่)
    row: null,               // แถวจาก Access ตอนเปิด (ไว้เทียบว่าอะไรเปลี่ยน)
    inputs: {}, controls: {}, extras: {},
    untouched: new Set(),    // ตัวเลือกที่ค่าใน Access ตรงกับฟอร์มไม่ได้ → ไม่เขียนทับจนกว่าจะแก้เอง
    dirty: false,
    list: [], selected: null,
    checks: null,            // ผลตรวจล่าสุดจาก Excel
    pdfs: [],
    dbName: '',
  };

  // ---------- เครื่องมือ ----------
  async function api(method, url, body, extraHeaders = {}) {
    const res = await fetch(url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...extraHeaders }, body: body ? JSON.stringify(body) : undefined });
    // เครื่องกลางต้องใช้รหัสผ่าน (หมดอายุ / เปลี่ยนรหัส) → ไปหน้าใส่รหัส แล้วกลับมาที่เดิม
    if (res.status === 401 && url.startsWith('/api/') && !url.startsWith('/api/login')) {
      if (state.dirty && !confirm('ต้องใส่รหัสผ่านใหม่ ข้อมูลที่ยังไม่ได้บันทึกจะหาย ไปหน้าใส่รหัสเลยไหม')) return res;
      location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.hash)}`;
    }
    return res;
  }
  const json = async (res) => { try { return await res.json(); } catch { return {}; } };
  function toast(msg, kind = '') {
    const t = $('#toast');
    t.className = `toast ${kind}`;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, kind === 'err' ? 8000 : 4000);
  }
  const status = (t) => { $('#statusText').textContent = t; };
  // แสดงค่าในตารางเทียบ: asBool = คอลัมน์ Yes/No
  const fmtCell = (v, asBool) => {
    if (asBool) return yes(v) ? '✔ ติ๊ก' : '✘ ไม่ติ๊ก';
    if (v === null || v === undefined || v === '') return '';
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return M.formatDate(String(v));
    return String(v);
  };
  const yes = (v) => v === true || v === 1 || v === -1 || v === '1';

  // ---------- spec → ค่าเริ่มต้น ----------
  const specSelects = () => new Map(state.spec.controls.filter((c) => c.kind === 'select').map((c) => [c.link, c]));
  function defaults() {
    const inputs = {};
    for (const i of state.spec.inputs) {
      if (i.locked) continue;
      const init = i.formula ? '' : (i.initial ?? '');
      inputs[i.id] = M.PLACEHOLDERS.has(String(init).trim()) || String(init).trim() === '' ? '' : String(init);
    }
    const controls = {};
    for (const c of state.spec.controls) {
      if (c.link === 'Setup!F3') continue; // ตัวเลือกรายงาน — กำหนดตอนสร้าง PDF
      if (c.kind === 'radio' && c.initial) controls[c.link] = c.value;
      if (c.kind === 'check') controls[c.link] = !!c.initial;
      if (c.kind === 'select') controls[c.link] = c.initial || 1;
    }
    const extras = {};
    for (const x of M.EXTRAS) extras[x.id] = x.today ? M.todayText() : '';
    return { inputs, controls, extras };
  }

  // ช่อง/ตัวเลือกที่บันทึกลง Access (ไว้ทำขอบสีน้ำเงิน)
  const DB_INPUTS = new Set([
    ...M.FIELDS.map((f) => f.input),
    ...M.SHARED.flatMap((s) => s.inputs),
    ...M.TEXT_CHOICES.filter((c) => c.other).map((c) => c.other.input),
    ...M.PAINT.parts.map((p) => p.input), M.PAINT.other,
  ]);
  const DB_LINKS = new Set([
    ...M.CONTROLS.map((c) => c.link), ...M.TEXT_CHOICES.map((c) => c.link), ...M.CHECK_BOOL.map((c) => c.link),
    ...M.CHECK_TEXT.map((c) => c.link), M.WITNESS.has, M.WITNESS.how, M.PAINT.kind, M.PAINT.std, ...M.PAINT.parts.map((p) => p.link),
    F.HZ.link,
  ]);

  // ---------- ฟอร์ม: วาด / ผูกค่า ----------
  function renderForm() {
    const body = $('#formBody');
    body.innerHTML = F.SECTIONS.map((s) => s.html()).join('');
    $('#secNav').innerHTML = F.SECTIONS.map((s) => `<a href="#${s.id}" data-sec="${s.id}">${esc(s.nav)}<span class="warn" hidden></span></a>`).join('');

    // ตัวเลือกของ dropdown จาก spec (+ ตัวเลือกที่เพิ่มในโปรแกรม เช่น ชนิดตัวนำ "อื่นๆ")
    const selects = specSelects();
    for (const el of $$('[data-sel]')) {
      const link = el.dataset.sel;
      let options;
      if (link === F.HZ.link) options = F.HZ.options;
      else {
        const def = selects.get(link);
        if (!def) { console.warn('ไม่มี dropdown', link); continue; }
        const extra = (M.CONTROLS.find((c) => c.link === link) || {}).extraOptions || [];
        options = [...def.options, ...extra];
      }
      el.innerHTML = options.map((o, i) => `<option value="${link === F.HZ.link ? esc(o) : i + 1}">${esc(o || '—')}</option>`).join('');
    }
    // ขอบสีน้ำเงิน = บันทึกลง Access
    for (const el of $$('[data-in]')) if (DB_INPUTS.has(el.dataset.in)) el.classList.add('db');
    for (const el of $$('[data-extra]')) el.classList.add('db');
    for (const el of $$('[data-sel]')) if (DB_LINKS.has(el.dataset.sel)) el.classList.add('db');
    for (const el of $$('[data-radio],[data-check]')) if (DB_LINKS.has(el.dataset.radio || el.dataset.check)) el.closest('.opt').classList.add('db');
    // ช่องที่ไม่มีใน spec = ผิดพลาดตอนเขียนฟอร์ม
    const ids = new Set(state.spec.inputs.map((i) => i.id));
    for (const el of $$('[data-in]')) if (!ids.has(el.dataset.in)) console.warn('ไม่มีช่อง', el.dataset.in, 'ใน spec');
  }

  function applyState() {
    for (const el of $$('[data-in]')) { el.value = state.inputs[el.dataset.in] ?? ''; el.classList.remove('invalid'); }
    for (const el of $$('[data-extra]')) { el.value = state.extras[el.dataset.extra] ?? ''; el.classList.remove('invalid'); }
    for (const el of $$('[data-sel]')) {
      const link = el.dataset.sel;
      el.value = link === F.HZ.link ? (state.inputs[F.HZ.input] || '') : String(state.controls[link] ?? '');
      if (el.selectedIndex < 0 && link !== F.HZ.link) el.selectedIndex = -1;
    }
    for (const el of $$('[data-radio]')) el.checked = state.controls[el.dataset.radio] === Number(el.value);
    for (const el of $$('[data-check]')) el.checked = state.controls[el.dataset.check] === true;
    setMode(state.mode, false);
    markLoaded();
    updateSaveState();
  }

  // ช่องที่ค่ามาจาก Access ตอนเปิด → พื้นเขียวอ่อน
  function markLoaded() {
    for (const el of $$('.in.loaded')) el.classList.remove('loaded');
    if (!state.row) return;
    for (const el of $$('[data-in],[data-extra]')) if (el.value && el.classList.contains('db')) el.classList.add('loaded');
  }

  function touch(link) {
    state.untouched.delete(link);
    for (const g of M.GROUPS) if (g.includes(link)) for (const l of g) state.untouched.delete(l);
  }
  function setDirty() { state.dirty = true; updateSaveState(); }
  function updateSaveState() {
    const el = $('#saveState');
    if (state.dirty) { el.className = 'save-state dirty'; el.textContent = '● มีการแก้ที่ยังไม่ได้บันทึก'; }
    else if (state.recordId) { el.className = 'save-state saved'; el.textContent = `✓ ID ${state.recordId} บันทึกแล้ว`; }
    else { el.className = 'save-state'; el.textContent = 'ฟอร์มใหม่ (ยังไม่ได้บันทึก)'; }
  }

  function bindForm() {
    const view = $('#view-form');
    view.addEventListener('input', (e) => {
      const el = e.target;
      if (el.dataset.in) {
        const id = el.dataset.in;
        state.inputs[id] = el.value;
        el.classList.remove('invalid', 'loaded');
        // ช่องที่ใช้คอลัมน์เดียวกัน (IMPULSE HV/LV หมวด 3 กับ 6) → อีกช่องตามให้
        for (const s of M.SHARED) {
          if (!s.inputs.includes(id)) continue;
          for (const other of s.inputs) if (other !== id) {
            state.inputs[other] = el.value;
            const o = $(`[data-in="${other}"]`);
            if (o) o.value = el.value;
          }
        }
        setDirty();
      } else if (el.dataset.extra) {
        state.extras[el.dataset.extra] = el.value;
        el.classList.remove('invalid', 'loaded');
        setDirty();
      }
    });
    view.addEventListener('change', (e) => {
      const el = e.target;
      if (el.dataset.sel) {
        if (el.dataset.sel === F.HZ.link) state.inputs[F.HZ.input] = el.value;
        else { state.controls[el.dataset.sel] = Number(el.value); touch(el.dataset.sel); }
        setDirty();
      } else if (el.dataset.radio) {
        state.controls[el.dataset.radio] = Number(el.value); touch(el.dataset.radio); setDirty();
      } else if (el.dataset.check) {
        state.controls[el.dataset.check] = el.checked; touch(el.dataset.check); setDirty();
      }
    });
    for (const b of $$('.seg button')) b.addEventListener('click', () => { setMode(b.dataset.setmode); });
    $('#secNav').addEventListener('click', (e) => {
      const a = e.target.closest('a[data-sec]');
      if (!a) return;
      e.preventDefault();
      goSection(a.dataset.sec);
    });
    $('#checkList').addEventListener('click', (e) => { const li = e.target.closest('li[data-sec]'); if (li) goSection(li.dataset.sec); });
    $('#formBody').addEventListener('scroll', highlightNav, { passive: true });
    for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) $('#formBody').addEventListener(ev, () => { if (navClicked) { navClicked = null; } }, { passive: true });
    $('#btnReview').addEventListener('click', openReview);
    $('#btnPdf').addEventListener('click', () => openPdf());
  }

  // หมวดที่กดเลือกจากเมนู: ให้เป็นหมวดปัจจุบันจนกว่าผู้ใช้จะเลื่อนเอง (หมวดท้าย ๆ เลื่อนขึ้นไปบนสุดไม่ได้)
  let navClicked = null;
  function goSection(id) {
    navClicked = id;
    let target = document.getElementById(id);
    if (id === 'sec-11' && state.mode === 'cost') target = document.getElementById('sec-11-off');
    if (target) target.scrollIntoView({ block: 'start' });
    highlightNav();
  }

  // หมวดที่อยู่ช่วงบนของจอ (ราวหนึ่งในสามของความสูง) = หมวดที่กำลังดู
  function highlightNav() {
    const body = $('#formBody');
    const rect = body.getBoundingClientRect();
    const top = rect.top + Math.min(160, rect.height * 0.3);
    let current = null;
    for (const s of $$('.sec', body)) {
      if (s.offsetParent === null) continue;
      if (s.getBoundingClientRect().top <= top) current = s.id === 'sec-11-off' ? 'sec-11' : s.id;
    }
    if (navClicked) current = navClicked;
    else if (body.scrollTop > 0 && body.scrollTop + body.clientHeight >= body.scrollHeight - 4) current = 'sec-11'; // เลื่อนถึงล่างสุด
    for (const a of $$('#secNav a')) a.classList.toggle('active', a.dataset.sec === (current || 'sec-0'));
  }

  function setMode(mode, mark = true) {
    state.mode = mode;
    document.body.classList.toggle('mode-cost', mode === 'cost');
    document.body.classList.toggle('mode-production', mode === 'production');
    for (const b of $$('.seg button')) b.setAttribute('aria-checked', String(b.dataset.setmode === mode));
    if (mark) highlightNav();
  }

  // ---------- เปิด / ล้างฟอร์ม ----------
  function newForm() {
    Object.assign(state, defaults(), { recordId: null, row: null, untouched: new Set(), dirty: false, checks: null });
    applyState();
    renderChecks();
    $('#formBody').scrollTop = 0;
    status('ฟอร์มใหม่');
  }

  async function loadRecord(id) {
    status('กำลังโหลด…');
    const res = await api('GET', `/api/t-data/${id}`);
    if (!res.ok) { toast(`โหลดไม่สำเร็จ: ${(await json(res)).error || res.status}`, 'err'); status('พร้อม'); return false; }
    const row = await res.json();
    Object.assign(state, defaults(), { recordId: row.ID, row, untouched: new Set(), dirty: false, checks: null });
    Object.assign(state.inputs, Object.fromEntries(Object.entries(M.fromRecord(row)).filter(([, v]) => v !== undefined)));
    const { values, unmatched } = M.fromRecordControls(row);
    Object.assign(state.controls, values);
    state.untouched = new Set(unmatched);
    Object.assign(state.extras, M.fromRecordExtras(row));
    applyState();
    renderChecks();
    $('#formBody').scrollTop = 0;
    status(`เปิด ${row['เลขที่ต้นทุน'] || ''} (ID ${row.ID})`);
    return true;
  }

  // ---------- สิ่งที่ส่ง ----------
  function pdfPayload(report, force) {
    const inputs = {};
    for (const i of state.spec.inputs) if (!i.locked) inputs[i.id] = state.inputs[i.id] ?? '';
    const controls = {};
    const known = new Set(state.spec.controls.map((c) => c.link));
    for (const [k, v] of Object.entries(state.controls)) if (known.has(k) && k !== 'Setup!F3') controls[k] = v;
    return { report, inputs, controls, force: !!force };
  }
  function recordPayload() {
    const controls = { ...state.controls };
    for (const link of state.untouched) delete controls[link];
    return M.toRecord(state.inputs, controls, state.extras);
  }

  // ชื่อที่คนอ่านเข้าใจของแต่ละคอลัมน์ (เอาจากป้ายในฟอร์ม)
  function columnLabels() {
    const labelOf = (el) => {
      if (!el) return '';
      const fld = el.closest('.fld');
      if (fld) return $('.lbl', fld).textContent.trim();
      const xt = el.closest('.xt-v, .gt-v');
      if (xt) {
        const parent = xt.parentElement; const idx = [...parent.children].filter((c) => c.matches('.xt-v')).indexOf(xt);
        const heads = [...parent.children].filter((c) => c.matches('.xt-h'));
        if (heads[idx]) return heads[idx].textContent.trim();
      }
      const grp = el.closest('.group');
      if (grp) return $('.group-title', grp).textContent.trim();
      const sec = el.closest('.sec');
      return sec ? $('h2', sec).textContent.trim() : '';
    };
    const map = {};
    for (const f of M.FIELDS) {
      if (f.column) map[f.column] = labelOf($(`[data-in="${f.input}"]`)) || f.input;
      else if (f.type === 'hz') { map.Hz50 = 'Hz = 50'; map.Hz60 = 'Hz = 60'; }
    }
    for (const c of M.CONTROLS) {
      if (c.bools) {
        for (const [n, col] of Object.entries(c.bools)) {
          const opts = (specSelects().get(c.link) || {}).options;
          const radio = $(`[data-radio="${c.link}"][value="${n}"]`);
          const name = radio ? radio.nextElementSibling.textContent.trim() : opts ? ([...opts, ...(c.extraOptions || [])][n - 1]) : n;
          map[col] = `${c.label}: ${name}`;
        }
      } else map[c.column] = c.label;
    }
    for (const c of [...M.TEXT_CHOICES, ...M.CHECK_BOOL, ...M.CHECK_TEXT]) map[c.column] = c.label;
    map[M.WITNESS.column] = '9. การเข้าดูการทดสอบ';
    for (const [n, col] of Object.entries(M.PAINT.stdBools)) map[col] = `สีมาตรฐาน: ${M.PAINT.STD_OPTIONS[n - 1].replace(/\s+/g, ' ')}`;
    map[M.PAINT.special] = 'สีพิเศษ'; map[M.PAINT.specialText] = 'สีพิเศษ (ชนิด / เฉด / ความหนา)'; map[M.PAINT.stdText] = 'สี: อื่นๆ / สีมาตรฐานอื่น';
    for (const s of M.SHARED) map[s.column] = s.label;
    for (const x of M.EXTRAS) map[x.column] = x.label;
    return map;
  }

  // เทียบค่า (Access เก็บ Yes/No เป็น -1/0, วันที่มีเวลาต่อท้าย)
  function sameValue(oldV, newV) {
    if (typeof newV === 'boolean') return yes(oldV) === newV;
    if (newV === null) return oldV === null || oldV === undefined || String(oldV).trim() === '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(newV))) return String(oldV || '').slice(0, 10) === newV;
    if (typeof newV === 'number') return Number(oldV) === newV;
    return String(oldV ?? '').trim() === String(newV).trim();
  }

  // ---------- ตรวจสอบก่อนบันทึก ----------
  const dlgReview = { open: false };
  async function openReview() {
    const { body, errors } = recordPayload();
    const dlg = $('#dlgReview');
    // ชื่อไฟล์ฐานข้อมูลมาจาก .env (รู้เฉพาะตอนเปิดในโปรแกรม) — มีคำว่า TEST = ฐานข้อมูลทดสอบ
    const kind = !state.dbName ? 'test' : /TEST/i.test(state.dbName) ? 'test' : 'live';
    const what = !state.dbName ? 'ฐานข้อมูล Access' : kind === 'live' ? 'ฐานข้อมูลจริง' : 'ฐานข้อมูลทดสอบ';
    $('#rvTitle').textContent = `ตรวจสอบก่อนบันทึก — ${body['เลขที่ต้นทุน'] || '(ยังไม่มีเลขที่)'}`;
    $('#rvSub').innerHTML = `บันทึกลง <span class="pill ${kind}">${what}${state.dbName ? ' · ' + esc(state.dbName) : ''}</span> ตาราง T-Data · ${state.recordId ? `แก้รายการ ID ${state.recordId}` : 'เพิ่มรายการใหม่'}`;
    dlg.hidden = false;
    dlgReview.open = true;
    const out = $('#rvBody');
    out.innerHTML = '<div class="center"><div class="spin"></div><div>กำลังตรวจข้อมูล…</div></div>';

    // 1) ค่าผิดรูปแบบ
    for (const id of Object.keys(errors)) { const el = $(`[data-in="${id}"],[data-extra="${id}"]`); if (el) el.classList.add('invalid'); }
    const checks = [];
    if (Object.keys(errors).length) {
      checks.push({ kind: 'err', text: `ข้อมูลไม่ถูกต้อง ${Object.keys(errors).length} ช่อง: ${Object.entries(errors).map(([k, v]) => `${labelForInput(k)} — ${v}`).join(' · ')}` });
    } else checks.push({ kind: 'ok', text: 'ชนิดข้อมูลถูกต้องทุกช่อง (ตัวเลข วันที่ ความยาว)' });

    // 2) เลขที่ซ้ำ
    let dup = null;
    const no = body['เลขที่ต้นทุน'];
    if (no) {
      const r = await api('GET', `/api/t-data?limit=50&q=${encodeURIComponent(no)}`);
      if (r.ok) {
        dup = (await r.json()).find((x) => String(x['เลขที่ต้นทุน'] || '').trim().toUpperCase() === no.trim().toUpperCase() && x.ID !== state.recordId) || null;
        checks.push(dup ? { kind: 'err', text: `เลขที่ ${no} มีอยู่แล้ว (ID ${dup.ID})` } : { kind: 'ok', text: 'เลขที่ต้นทุนไม่ซ้ำกับรายการอื่น' });
      } else if (r.status === 503) checks.push({ kind: 'err', text: 'ฐานข้อมูลถูกล็อก (อาจมีคนเปิดตารางใน Design View) — ลองใหม่อีกครั้ง' });
      else checks.push({ kind: 'warn', text: 'ตรวจเลขที่ซ้ำไม่ได้ ระบบจะตรวจอีกครั้งตอนบันทึก' });
    }

    // 3) มีคนแก้รายการนี้หลังจากเปิดไหม
    let current = null;
    let changedByOthers = [];
    if (state.recordId) {
      const r = await api('GET', `/api/t-data/${state.recordId}`);
      if (r.ok) {
        current = await r.json();
        changedByOthers = Object.keys(body).filter((k) => String(current[k] ?? '') !== String(state.row[k] ?? ''));
        checks.push(changedByOthers.length
          ? { kind: 'warn', text: `มีคนแก้รายการนี้หลังจากที่คุณเปิด ${changedByOthers.length} ช่อง — ถ้าบันทึกจะเขียนทับ` }
          : { kind: 'ok', text: 'ไม่มีใครแก้รายการนี้หลังจากที่คุณเปิด' });
      } else if (r.status === 404) checks.push({ kind: 'err', text: 'รายการนี้ถูกลบไปแล้ว' });
    }
    // 4) คำเตือนจาก Excel ครั้งล่าสุด
    if (state.checks && state.checks.length) checks.push({ kind: 'warn', text: `Check Err: ${state.checks.map((c) => c.title).join(', ')} ยังไม่ครบ (บันทึกได้)` });
    if (state.untouched.size) checks.push({ kind: 'warn', text: `ตัวเลือก ${state.untouched.size} รายการในข้อมูลเดิมไม่ตรงกับฟอร์ม จะไม่ถูกเขียนทับ` });

    const base = current || state.row || {};
    const labels = columnLabels();
    const rows = Object.keys(body).map((col) => ({ col, label: labels[col] || col, old: base[col], val: body[col], chg: !sameValue(base[col], body[col]) }));
    const changed = rows.filter((r) => r.chg);
    const nothing = !!state.recordId && changed.length === 0; // เปิดรายการเดิมแล้วไม่ได้แก้อะไร
    if (nothing) checks.push({ kind: 'wait', text: 'ไม่มีช่องที่เปลี่ยนจากข้อมูลใน Access — ไม่ต้องบันทึก' });
    const blocked = Object.keys(errors).length > 0 || !!dup || checks.some((c) => c.kind === 'err') || nothing;
    let onlyChanged = true;

    const draw = () => {
      const shown = onlyChanged ? changed : rows;
      out.innerHTML = `
        <div><h3 class="group-title">ผลตรวจข้อมูล</h3>
          <ul class="checklist">${checks.map((c) => `<li class="${c.kind}"><span class="i">${c.kind === 'ok' ? '✓' : c.kind === 'err' ? '✕' : '!'}</span><span>${esc(c.text)}</span></li>`).join('')}</ul></div>
        <div>
          <div class="hrow" style="justify-content:space-between;margin-bottom:8px"><h3 class="group-title">สิ่งที่จะเปลี่ยนในฐานข้อมูล · ${changed.length} ช่อง</h3>
            <label class="inline"><input type="checkbox" id="rvOnly" ${onlyChanged ? 'checked' : ''}> แสดงเฉพาะช่องที่เปลี่ยน</label></div>
          <div class="diff-wrap"><table class="diff"><thead><tr><th style="width:36%">ช่อง (คอลัมน์ใน T-Data)</th><th>ค่าเดิม</th><th>ค่าใหม่</th></tr></thead><tbody>
            ${shown.length ? shown.map((r) => `<tr class="${r.chg ? 'chg' : ''}"><td>${esc(r.label)}<div class="colname">${esc(r.col)}</div></td><td class="old">${esc(fmtCell(r.old, typeof r.val === 'boolean')) || (state.recordId ? '(ว่าง)' : '—')}</td><td class="new">${esc(fmtCell(r.val, typeof r.val === 'boolean')) || '(ว่าง)'}</td></tr>`).join('') : '<tr><td colspan="3" class="muted">ไม่มีช่องที่เปลี่ยน</td></tr>'}
          </tbody></table></div>
          <p class="small" style="margin:8px 0 0">ช่องอื่นในฟอร์มใช้แค่ตอนพิมพ์ PDF ไม่ถูกส่งไปฐานข้อมูล</p>
        </div>
        <div class="dlg-foot">
          <label class="inline grow"><input type="checkbox" id="rvConfirm" ${blocked ? 'disabled' : ''}> ตรวจแล้ว ข้อมูลถูกต้อง พร้อมบันทึกลงฐานข้อมูล</label>
          <button class="btn" type="button" data-close>กลับไปแก้</button>
          <button class="btn primary" type="button" id="rvSave" disabled>${nothing ? 'ไม่มีอะไรต้องบันทึก' : `ยืนยันบันทึก ${changed.length} ช่อง`}</button>
        </div>`;
      $('#rvOnly').onchange = (e) => { onlyChanged = e.target.checked; draw(); };
      $('#rvConfirm').onchange = (e) => { $('#rvSave').disabled = !e.target.checked || blocked; };
      $('#rvSave').onclick = () => doSave(body, changed.length);
    };
    draw();
  }
  function labelForInput(id) {
    const el = $(`[data-in="${id}"],[data-extra="${id}"]`);
    if (!el) return id;
    const fld = el.closest('.fld'); if (fld) return $('.lbl', fld).textContent.trim();
    const grp = el.closest('.group'); if (grp) return $('.group-title', grp).textContent.trim();
    const inl = el.closest('.inline'); if (inl) return inl.firstChild.textContent.trim();
    return id;
  }

  async function doSave(body, n) {
    const out = $('#rvBody');
    out.innerHTML = '<div class="center"><div class="spin"></div><div><b>กำลังบันทึกลง Access…</b></div><div class="small">ถ้ามีคนแก้รายการนี้ไปก่อน ระบบจะไม่เขียนทับเงียบ ๆ</div></div>';
    let res, data;
    try {
      res = state.recordId ? await api('PUT', `/api/t-data/${state.recordId}`, body) : await api('POST', '/api/t-data', body);
      data = await json(res);
    } catch (err) {
      out.innerHTML = `<div class="box-err">ติดต่อ API ไม่ได้: ${esc(err.message)}</div><div class="dlg-foot"><button class="btn" data-close type="button">ปิด</button></div>`;
      return;
    }
    if (res.status === 409) {
      out.innerHTML = `<div class="box-err">เลขที่ ${esc(body['เลขที่ต้นทุน'])} มีอยู่แล้วใน Access</div><div class="dlg-foot"><button class="btn" data-close type="button">กลับไปแก้</button>${data.id ? `<button class="btn primary" type="button" id="rvOpenDup">เปิดรายการนั้น</button>` : ''}</div>`;
      if (data.id) $('#rvOpenDup').onclick = async () => { closeDialogs(); state.dirty = false; await loadRecord(data.id); };
      return;
    }
    if (!res.ok) {
      const detail = data.errors ? `<ul>${Object.entries(data.errors).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>` : '';
      out.innerHTML = `<div class="box-err">บันทึกไม่สำเร็จ (${res.status}) ${esc(data.error || '')}${detail}</div><div class="dlg-foot"><button class="btn" data-close type="button">ปิด</button></div>`;
      return;
    }
    if (res.status === 201) {
      state.recordId = data.id;
      for (const a of $$('.nav-item')) a.classList.toggle('active', a.dataset.nav === 'list');
    }
    state.selected = state.recordId;
    // อ่านกลับมาเทียบว่าลงครบ
    const back = await api('GET', `/api/t-data/${state.recordId}`);
    const row = back.ok ? await back.json() : null;
    const mismatch = row ? Object.keys(body).filter((k) => !sameValue(row[k], body[k])) : [];
    state.row = row || state.row;
    state.dirty = false;
    updateSaveState();
    markLoaded();
    const time = new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
    out.innerHTML = `
      <div class="box-ok">✓ บันทึกแล้ว ${n} ช่อง · ID ${state.recordId} · ${time}</div>
      <p class="muted" style="margin:0">${row ? (mismatch.length ? `อ่านค่ากลับจากฐานข้อมูลแล้ว มี ${mismatch.length} ช่องที่ไม่ตรง: ${esc(mismatch.join(', '))}` : 'อ่านค่ากลับจากฐานข้อมูลแล้ว ตรงกับที่ส่งไปทุกช่อง') : 'บันทึกแล้ว แต่อ่านค่ากลับมาตรวจไม่ได้'}</p>
      <div class="dlg-foot"><button class="btn" type="button" id="rvPdf">สร้าง PDF</button><button class="btn primary" type="button" data-close>กลับไปที่ฟอร์ม</button></div>`;
    $('#rvPdf').onclick = () => { closeDialogs(); openPdf(); };
    loadList(true);
  }

  // ---------- สร้าง PDF ----------
  let pdfReport = 'cost';
  function openPdf(report) {
    pdfReport = report || state.mode;
    const dlg = $('#dlgPdf');
    dlg.hidden = false;
    $('#pdfTitle').textContent = `สร้าง PDF — ${state.inputs.N2 || '(ยังไม่มีเลขที่)'}`;
    drawPdfChoose();
  }
  const REPORTS = { cost: { title: 'ใบสอบถามราคาต้นทุน', sheet: 'ชีต ต้นทุน · 2 หน้า' }, production: { title: 'ใบสอบถามการผลิต', sheet: 'ชีต ใบสอบถามการผลิต · 2 หน้า' } };
  function drawPdfChoose(checks) {
    const out = $('#pdfBody');
    out.innerHTML = `
      <div><div class="group-title" style="margin-bottom:10px">รายงาน</div>
        <div class="report-pick">${Object.entries(REPORTS).map(([k, r]) => `<button type="button" data-report="${k}" aria-pressed="${k === pdfReport}"><b>${r.title}</b><span>${r.sheet}</span></button>`).join('')}</div></div>
      ${checks ? `<div class="box-warn"><b>Excel ตรวจแล้ว ยังไม่ครบ ${checks.length} หัวข้อ</b><ul style="margin:6px 0 10px;padding-left:20px;line-height:1.7">${checks.map((c) => `<li><b>${esc(c.title)}</b> ${esc(c.message || '')}</li>`).join('')}</ul>
        <label class="inline"><input type="checkbox" id="pdfForce"> สร้าง PDF ต่อแม้ยังไม่ครบ</label></div>` : ''}
      <div class="dlg-foot"><button class="btn" type="button" data-close>${checks ? 'กลับไปแก้' : 'ยกเลิก'}</button><button class="btn primary" type="button" id="pdfGo"${checks ? ' disabled title="ติ๊ก “สร้าง PDF ต่อแม้ยังไม่ครบ” ก่อน"' : ''}>สร้าง PDF</button></div>`;
    for (const b of $$('[data-report]', out)) b.onclick = () => { pdfReport = b.dataset.report; for (const x of $$('[data-report]', out)) x.setAttribute('aria-pressed', String(x === b)); };
    // Excel ตรวจแล้วยังไม่ครบ → ล็อกปุ่มไว้จนกว่าผู้ใช้จะติ๊กยืนยันว่าจะสร้างต่อ
    if (checks) $('#pdfForce').onchange = (e) => { $('#pdfGo').disabled = !e.target.checked; $('#pdfGo').title = e.target.checked ? '' : 'ติ๊ก “สร้าง PDF ต่อแม้ยังไม่ครบ” ก่อน'; };
    $('#pdfGo').onclick = () => { if (checks && !$('#pdfForce').checked) return; makePdf(!!checks); };
  }
  async function makePdf(force) {
    const out = $('#pdfBody');
    const r = REPORTS[pdfReport];
    out.innerHTML = `<div class="center"><div class="spin"></div><div><b id="pdfWaitTitle">กำลังส่งคำขอสร้าง ${r.title}…</b></div><div class="small" id="pdfWaitSub">&nbsp;</div><div class="queue-bar" id="pdfQueueBar" hidden></div></div>`;
    // คิว: ถามเครื่องกลางทุกวินาทีว่าใบนี้รอคิวที่เท่าไร (หลายคนสร้างพร้อมกัน Excel ทำทีละใบ)
    const ticket = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
    let polling = true;
    const sec = (ms) => Math.max(1, Math.round(ms / 1000));
    const drawQueue = (q) => {
      const title = $('#pdfWaitTitle'); const sub = $('#pdfWaitSub'); const bar = $('#pdfQueueBar');
      if (!title || !q || !q.found) return;
      if (q.position > 0) {
        title.textContent = `รอคิวที่ ${q.position + 1} · มี ${q.ahead} ใบก่อนหน้า`;
        sub.textContent = `คนอื่นกำลังสร้าง PDF อยู่ Excel ทำทีละใบ · ประมาณ ${sec(q.waitMs)} วินาทีจะถึงคิว`;
        bar.hidden = false;
        bar.innerHTML = Array.from({ length: Math.min(q.length, 8) }, (_, i) => `<span class="${i === 0 ? 'run' : i === q.position ? 'me' : ''}" title="${i === 0 ? 'กำลังสร้าง' : i === q.position ? 'ใบของคุณ' : 'รอคิว'}"></span>`).join('');
      } else {
        bar.hidden = true;
        title.textContent = `Excel กำลังสร้าง ${r.title}`;
        sub.textContent = q.phase === 'starting' ? 'กำลังเปิด Excel (ใบแรกช้ากว่าเล็กน้อย ใบต่อไปจะเร็ว)…' : `เขียนค่า → คำนวณสูตร → export หน้า 1–2 · ประมาณ ${sec(q.etaMs)} วินาที`;
      }
    };
    (async () => {
      await new Promise((ok) => setTimeout(ok, 300));
      while (polling) {
        try { const qr = await fetch(`/api/plancost/queue?ticket=${ticket}`); if (qr.ok && polling) drawQueue(await qr.json()); } catch { /* ไม่เป็นไร */ }
        await new Promise((ok) => setTimeout(ok, 1000));
      }
    })();
    let res;
    try { res = await api('POST', '/api/plancost/pdf', pdfPayload(pdfReport, force), { 'X-PDF-Ticket': ticket }); }
    catch (err) { polling = false; out.innerHTML = `<div class="box-err">ติดต่อ API ไม่ได้: ${esc(err.message)}</div><div class="dlg-foot"><button class="btn" data-close type="button">ปิด</button></div>`; return; }
    finally { polling = false; }
    if (res.status === 422) {
      const data = await json(res);
      state.checks = data.checks || [];
      renderChecks();
      setExcel('ok');
      drawPdfChoose(state.checks);
      return;
    }
    if (!res.ok) {
      const data = await json(res);
      if (res.status === 501) setExcel('bad', 'Excel: เครื่องนี้ไม่มี Excel');
      if (res.status === 400 && data.errors) for (const id of Object.keys(data.errors)) { const el = $(`[data-in="${id}"]`); if (el) el.classList.add('invalid'); }
      out.innerHTML = `<div class="box-err">สร้าง PDF ไม่สำเร็จ (${res.status}): ${esc(data.error || '')}${data.detail ? `<br><small>${esc(data.detail)}</small>` : ''}${data.errors ? `<ul>${Object.entries(data.errors).map(([k, v]) => `<li>${esc(labelForInput(k))}: ${esc(v)}</li>`).join('')}</ul>` : ''}</div><div class="dlg-foot"><button class="btn" data-close type="button">ปิด</button></div>`;
      return;
    }
    setExcel('ok');
    if (!force) { state.checks = []; renderChecks(); }
    const buf = await res.arrayBuffer();
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename\*=UTF-8''([^;]+)/);
    const name = m ? decodeURIComponent(m[1]) : `${r.title}.pdf`;
    const warn = res.headers.get('X-PlanCost-Warnings');
    const warnList = warn ? JSON.parse(decodeURIComponent(warn)) : [];
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
    const item = { name, path: null, url, buf, time: new Date() };
    state.pdfs.unshift(item);
    renderPdfs();
    out.innerHTML = `
      <div class="box-ok">✓ สร้าง ${esc(name)} แล้ว</div>
      <p class="small" id="pdfWhere" style="margin:0">${desktop ? 'กำลังเปิดหน้าต่างเลือกที่บันทึก…' : ''}</p>
      ${warnList.length ? `<p class="note warn">พิมพ์ทั้งที่ยังไม่ครบ: ${esc(warnList.join(', '))}</p>` : ''}
      <div class="dlg-foot">
        <button class="btn" type="button" id="pdfAgain">สร้างอีกแบบ</button>
        <button class="btn" type="button" id="pdfSaveAs">บันทึกเป็น…</button>
        <button class="btn" type="button" id="pdfPrint">พิมพ์</button>
        <button class="btn primary" type="button" id="pdfOpen">เปิด PDF</button>
      </div>`;
    $('#pdfAgain').onclick = () => { pdfReport = pdfReport === 'cost' ? 'production' : 'cost'; drawPdfChoose(); };
    $('#pdfOpen').onclick = () => openPdfItem(item);
    $('#pdfPrint').onclick = () => printPdfItem(item);
    $('#pdfSaveAs').onclick = () => saveAsPdfItem(item, buf);
    // ในโปรแกรม: ถามที่บันทึกทันที (เปิดที่โฟลเดอร์ที่เลือกครั้งล่าสุด) — กดยกเลิกก็ยังเปิด/พิมพ์ได้
    if (desktop) saveAsPdfItem(item, buf);
  }
  function drawWhere(item) {
    const el = $('#pdfWhere');
    if (!el || !$('#pdfOpen')) return;
    el.innerHTML = item.path ? `บันทึกไว้ที่ <b>${esc(item.path)}</b>` : 'ยังไม่ได้บันทึกไฟล์ — กด “บันทึกเป็น…” เพื่อเลือกที่เก็บ (ยังเปิดหรือพิมพ์ได้)';
  }
  // ไฟล์ที่ยังไม่ได้บันทึก: เขียนเป็นไฟล์ชั่วคราวไว้เปิด/พิมพ์
  async function localPath(item) {
    if (item.path) return item.path;
    if (!item.tmp) item.tmp = (await desktop.tempPdf(item.name, item.buf || await (await fetch(item.url)).arrayBuffer())).path;
    return item.tmp;
  }
  async function openPdfItem(item) { if (desktop) desktop.openPath(await localPath(item)); else window.open(item.url, '_blank'); }
  async function printPdfItem(item) {
    if (desktop) return desktop.printPdf(await localPath(item));
    const f = document.createElement('iframe');
    f.style.display = 'none'; f.src = item.url;
    f.onload = () => { try { f.contentWindow.print(); } catch { window.open(item.url, '_blank'); } };
    document.body.appendChild(f);
  }
  async function saveAsPdfItem(item, buf) {
    if (desktop) {
      let r = null;
      try { r = await desktop.saveAs(item.name, buf || item.buf || await (await fetch(item.url)).arrayBuffer()); }
      catch (err) { toast(`บันทึกไม่สำเร็จ: ${String(err.message || err).replace(/^Error invoking remote method '\w+': (Error: )?/, '')}`, 'err'); }
      if (r && r.path) { item.path = r.path; toast(`บันทึกที่ ${r.path}`, 'ok'); renderPdfs(); }
      drawWhere(item);
      return;
    }
    const a = document.createElement('a'); a.href = item.url; a.download = item.name; a.click();
  }
  function renderPdfs() {
    const tb = $('#pdfTable tbody');
    tb.innerHTML = state.pdfs.length ? state.pdfs.map((p, i) => `<tr data-i="${i}"><td>${esc(p.name)}<div class="small muted">${p.path ? esc(p.path) : 'ยังไม่ได้บันทึก'}</div></td><td>${p.time.toLocaleString('th-TH')}</td><td><button class="btn" data-act="open">เปิด</button> <button class="btn" data-act="print">พิมพ์</button> <button class="btn" data-act="save">บันทึกเป็น…</button></td></tr>`).join('')
      : '<tr><td colspan="3" class="muted">ยังไม่มี PDF ในรอบนี้</td></tr>';
  }

  // หัวข้อในชีต Check Err → หมวดในฟอร์ม
  const CHECK_SECTION = {
    SELLER: 'sec-0', REFERENCE: 'sec-1', 'TECHNICAL DATA': 'sec-2', GUARANTEED: 'sec-3', ACCESSORIES: 'sec-4',
    OTHER: 'sec-5', TEST: 'sec-6', PACKING: 'sec-7', TRANSPORT: 'sec-8', ETC: 'sec-9', APPROVE: 'sec-11',
  };
  function renderChecks() {
    const ul = $('#checkList');
    for (const w of $$('#secNav .warn')) w.hidden = true;
    if (state.checks === null) { ul.innerHTML = '<li class="muted small">ยังไม่ได้ตรวจ — กดสร้าง PDF เพื่อให้ Excel ตรวจ</li>'; return; }
    if (!state.checks.length) { ul.innerHTML = '<li class="ok">Excel ตรวจแล้ว ครบทุกหัวข้อ</li>'; return; }
    for (const c of state.checks) {
      const w = $(`#secNav a[data-sec="${CHECK_SECTION[c.title]}"] .warn`);
      if (w) { w.hidden = false; w.title = c.message || 'ยังไม่ครบ'; }
    }
    ul.innerHTML = state.checks.map((c) => `<li class="bad"${CHECK_SECTION[c.title] ? ` data-sec="${CHECK_SECTION[c.title]}" title="ไปที่หมวดนี้"` : ''}><b>${esc(c.title)}</b> — ${esc(c.message || '')}</li>`).join('');
  }

  function closeDialogs() { for (const d of $$('.overlay')) d.hidden = true; dlgReview.open = false; }

  // ---------- รายการ ----------
  let searchTimer;
  async function loadList(silent) {
    const q = $('#search').value.trim();
    const limit = $('#fLimit').value;
    if (!silent) $('#listCount').textContent = 'กำลังโหลด…';
    const hasNo = $('#fHasNo').checked;
    const url = q ? `/api/t-data?limit=${limit}&search=${encodeURIComponent(q.slice(0, 50))}` : `/api/t-data?limit=${limit}&recent=1${hasNo ? '&hasno=1' : ''}`;
    let res;
    try {
      res = await api('GET', url);
      // API รุ่นเก่า/SQL ไม่รองรับ hasno → โหลดแบบเดิมแล้วกรองแถวว่างในหน้าจอแทน (drawList กรองอยู่แล้ว)
      if (!res.ok && res.status !== 503 && url.includes('&hasno=1')) res = await api('GET', url.replace('&hasno=1', ''));
    } catch (err) { $('#listCount').textContent = `ติดต่อ API ไม่ได้: ${err.message}`; return; }
    if (!res.ok) { const d = await json(res); $('#listCount').textContent = `โหลดไม่สำเร็จ (${res.status}) ${d.error || ''}`; setDb(res.status === 503 ? 'wait' : 'bad', res.status === 503 ? 'Access ถูกล็อก' : 'ต่อ Access ไม่ได้'); return; }
    setDb('ok');
    state.list = await res.json();
    drawList();
  }
  function drawList() {
    const st = $('#fStatus').value;
    const hasNo = $('#fHasNo').checked;
    const noOf = (r) => String(r['เลขที่ต้นทุน'] || '').trim();
    const rows = state.list.filter((r) => (!st || String(r['Status-Cost'] || '').toUpperCase() === st) && (!hasNo || noOf(r)));
    $('#listCount').textContent = `${rows.length.toLocaleString('th-TH')} รายการ${$('#search').value.trim() ? ' ที่ตรงกับคำค้น' : ' ล่าสุด'}`;
    const tb = $('#listTable tbody');
    tb.innerHTML = rows.map((r) => {
      return `<tr data-id="${r.ID}" tabindex="0" class="${state.selected === r.ID ? 'sel' : ''}" title="ดับเบิลคลิกหรือกด Enter เพื่อเปิด"><td>${noOf(r) ? `<b>${esc(noOf(r))}</b>` : `<span class="muted">(ไม่มีเลขที่) · ID ${r.ID}</span>`}</td><td>${esc(r['แก้ไขครั้งที่'] ?? '')}</td><td>${esc(r['โครงการ'])}</td><td>${esc(r['ชื่อลูกค้า1'])}</td><td class="num">${esc(r.KVA)}</td><td>${esc(r.SO)}</td><td>${statusBadge(r['Status-Cost'])}</td></tr>`;
    }).join('') || '<tr><td colspan="7" class="muted">ไม่พบรายการ</td></tr>';
    drawDetail();
  }
  function statusBadge(v) {
    const s = String(v || '').trim().toUpperCase();
    if (!s) return '';
    return `<span class="badge ${s === 'W' || s === 'C' ? s : 'x'}">${s === 'W' ? 'W · กำลังทำ' : s === 'C' ? 'C · เสร็จแล้ว' : esc(s)}</span>`;
  }
  function drawDetail() {
    const r = state.list.find((x) => x.ID === state.selected);
    const d = $('#detail');
    if (!r) { d.innerHTML = '<p class="muted">เลือกรายการทางซ้ายเพื่อดูรายละเอียด</p>'; return; }
    d.innerHTML = `
      <div><div class="small">เลขที่ต้นทุน</div><div class="no">${esc(r['เลขที่ต้นทุน']) || '<span class="muted">(ไม่มีเลขที่)</span>'}</div><div class="muted small">แก้ไขครั้งที่ ${esc(r['แก้ไขครั้งที่'] ?? '-')} · ID ${r.ID}</div></div>
      <dl><dt>โครงการ</dt><dd>${esc(r['โครงการ']) || '—'}</dd><dt>ลูกค้า</dt><dd>${esc(r['ชื่อลูกค้า1']) || '—'}</dd>
        <dt>สเปก</dt><dd>${[r.KVA && `${r.KVA} kVA`, r.PH && `${r.PH} เฟส`].filter(Boolean).map(esc).join(' · ') || '—'}</dd>
        <dt>S/O · W/O</dt><dd>${esc(r.SO) || '—'} · ${esc(r.WO) || '—'}</dd><dt>สถานะ</dt><dd>${statusBadge(r['Status-Cost']) || '—'}</dd></dl>
      <button class="btn primary" type="button" data-act="edit">เปิดแก้ไข</button>
      <button class="btn" type="button" data-act="pdf-cost">PDF ใบสอบถามต้นทุน</button>
      <button class="btn" type="button" data-act="pdf-production">PDF ใบสอบถามการผลิต</button>
      <p class="note">บันทึกลง Access เฉพาะช่องขอบน้ำเงิน ช่องอื่นและบางตัวเลือกจะกลับเป็นค่าเริ่มต้นเมื่อเปิดรายการ</p>`;
  }

  // ---------- ไปหน้าต่าง ๆ ----------
  async function go(view, opts = {}) {
    if (state.view === 'form' && view !== 'form' && state.dirty && !opts.force) {
      if (!confirm('ข้อมูลในฟอร์มยังไม่ได้บันทึก ออกจากฟอร์มเลยไหม?')) { location.hash = '#form'; return; }
    }
    state.view = view;
    for (const v of $$('.view')) v.hidden = v.id !== `view-${view}`;
    for (const a of $$('.nav-item')) a.classList.toggle('active', a.dataset.nav === (opts.nav || view));
    if (view === 'list') loadList();
    if (view === 'form') highlightNav();
  }
  async function openRecord(id, thenPdf) {
    if (state.view === 'form' && state.dirty && !confirm('ข้อมูลในฟอร์มยังไม่ได้บันทึก เปิดรายการอื่นเลยไหม?')) return;
    if (await loadRecord(id)) {
      location.hash = '#form';
      await go('form', { force: true, nav: 'list' });
      if (thenPdf) openPdf(thenPdf);
    }
  }
  function route() {
    const h = location.hash.replace('#', '') || 'list';
    if (h === 'new') {
      if (state.view === 'form' && state.dirty && !confirm('ล้างฟอร์มที่กรอกไว้?')) { location.hash = '#form'; return; }
      newForm(); location.hash = '#form'; go('form', { force: true, nav: 'new' }); return;
    }
    if (h === 'form') { if (state.view !== 'form') go('form'); return; }
    if (h === 'pdfs') { go('pdfs'); return; }
    go('list');
  }

  // ---------- สถานะการเชื่อมต่อ ----------
  function setDb(kind, text) {
    $('#dotDb').className = `dot ${kind}`;
    $('#txtDb').textContent = text || (kind === 'ok' ? 'Access เชื่อมต่อแล้ว' : 'ต่อ Access ไม่ได้');
    $('#statusDb').textContent = state.dbName ? `ฐานข้อมูล: ${state.dbName}` : '';
  }
  // ---------- สถานะ Excel (เปิดค้าง/ปิดเองอัตโนมัติที่เครื่องกลาง ผู้ใช้ไม่ต้องกด) ----------
  const XL_TEXT = {
    off: 'Excel: พัก · เปิดเองเมื่อสร้าง PDF', starting: 'กำลังเปิด Excel…', ready: 'Excel พร้อม',
    preparing: 'Excel พร้อม', busy: 'Excel กำลังสร้าง PDF…', stopping: 'Excel กำลังพัก…',
  };
  const XL_DOT = { off: '', starting: 'wait', ready: 'ok', preparing: 'ok', busy: 'wait', stopping: 'wait' };
  let xlTimer = null;
  function drawExcel(st) {
    state.excel = st;
    const hint = $('#hintXl');
    if (!st) { $('#dotXl').className = 'dot bad'; $('#txtXl').textContent = 'Excel: ตรวจสถานะไม่ได้'; hint.textContent = ''; return; }
    if (st.engine === 'none') { $('#dotXl').className = 'dot bad'; $('#txtXl').textContent = 'Excel: เครื่องกลางไม่มี Excel'; hint.textContent = ''; return; }
    if (st.mode === 'off') { $('#dotXl').className = 'dot'; $('#txtXl').textContent = 'Excel: สร้างแบบปกติ'; hint.textContent = ''; return; }
    $('#dotXl').className = `dot ${XL_DOT[st.state] || ''}`;
    $('#txtXl').textContent = XL_TEXT[st.state] || `Excel: ${st.state}`;
    hint.classList.remove('err');
    if (st.queue > 1) hint.textContent = `คิว PDF ตอนนี้ ${st.queue} ใบ`;
    else if (st.on && st.lastMs) hint.textContent = `PDF ล่าสุด ${(st.lastMs / 1000).toFixed(1)} วินาที · พักเองถ้าไม่มีใครใช้ ${st.idleMin} นาที`;
    else if (st.on) hint.textContent = `พักเองถ้าไม่มีใครใช้ ${st.idleMin} นาที`;
    else hint.textContent = 'ใบแรกช้ากว่าเล็กน้อย ใบต่อไปเร็ว';
    clearTimeout(xlTimer);
    if (['starting', 'stopping', 'busy'].includes(st.state)) xlTimer = setTimeout(refreshExcel, 1500);
  }
  async function refreshExcel() {
    try {
      const r = await api('GET', '/api/plancost/excel');
      drawExcel(r.ok ? await r.json() : null);
    } catch { drawExcel(null); }
  }
  function setExcel(kind) {
    if (kind === 'bad') { drawExcel({ engine: 'none' }); return; }
    refreshExcel();
  }
  async function ping() {
    try {
      const r = await api('GET', '/api/t-data?limit=1&recent=1');
      if (r.ok) setDb('ok'); else if (r.status === 503) setDb('wait', 'Access ถูกล็อก (Design View?)'); else setDb('bad');
    } catch { setDb('bad', 'ติดต่อ API ไม่ได้'); }
  }

  // ---------- เริ่มต้น ----------
  async function init() {
    status('กำลังเตรียมโปรแกรม…');
    try {
      const res = await api('GET', '/api/plancost/spec');
      if (res.status === 401) return; // ไปหน้าใส่รหัสแล้ว
      const data = await json(res);
      if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { detail: data.detail, setup: data.setup || [502, 504].includes(res.status) });
      state.spec = data;
    } catch (err) {
      // แอปที่ต่อเครื่องกลาง: ติดต่อไม่ได้ → มีปุ่มไปหน้าตั้งค่า
      document.body.innerHTML = `<div style="padding:40px;max-width:640px;font-family:inherit"><h2>เปิดโปรแกรมไม่ได้</h2>
        <p>${esc(err.message)}</p>${err.detail ? `<p class="muted small">${esc(err.detail)}</p>` : ''}
        <p style="display:flex;gap:8px"><button class="btn primary" onclick="location.reload()">ลองใหม่</button>
        ${err.setup ? '<a class="btn" href="/setup.html">ตั้งค่าเครื่องกลาง</a>' : ''}</p></div>`;
      return;
    }
    if (desktop) {
      try { const info = await desktop.info(); state.dbName = info.dbName || ''; state.server = info.server || ''; } catch { /* ไม่มีข้อมูล */ }
    }
    renderForm();
    bindForm();
    newForm();

    // รายการ
    $('#search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => loadList(), 300); });
    $('#fStatus').addEventListener('change', drawList);
    $('#fHasNo').addEventListener('change', () => loadList());
    $('#fLimit').addEventListener('change', () => loadList());
    $('#btnReload').addEventListener('click', () => loadList());
    $('#btnNew2').addEventListener('click', () => { location.hash = '#new'; });
    // เลือกแถวโดยไม่วาดตารางใหม่ (ถ้าวาดใหม่ เบราว์เซอร์จะไม่นับคลิกที่สองเป็นดับเบิลคลิก)
    const selectRow = (tr) => {
      state.selected = Number(tr.dataset.id);
      for (const x of $$('#listTable tbody tr.sel')) x.classList.remove('sel');
      tr.classList.add('sel');
      drawDetail();
    };
    $('#listTable').addEventListener('click', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) selectRow(tr); });
    $('#listTable').addEventListener('focusin', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr && state.selected !== Number(tr.dataset.id)) selectRow(tr); });
    $('#listTable').addEventListener('dblclick', (e) => { const tr = e.target.closest('tr[data-id]'); if (tr) openRecord(Number(tr.dataset.id)); });
    $('#listTable').addEventListener('keydown', (e) => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      if (e.key === 'Enter') { e.preventDefault(); openRecord(Number(tr.dataset.id)); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = e.key === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
        if (next && next.dataset.id) next.focus();
      }
    });
    $('#detail').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || !state.selected) return;
      if (b.dataset.act === 'edit') openRecord(state.selected);
      if (b.dataset.act === 'pdf-cost') openRecord(state.selected, 'cost');
      if (b.dataset.act === 'pdf-production') openRecord(state.selected, 'production');
    });
    $('#pdfTable').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); const tr = e.target.closest('tr[data-i]'); if (!b || !tr) return;
      const item = state.pdfs[Number(tr.dataset.i)];
      if (b.dataset.act === 'open') openPdfItem(item);
      if (b.dataset.act === 'print') printPdfItem(item);
      if (b.dataset.act === 'save') saveAsPdfItem(item);
    });
    renderPdfs();

    // หน้าต่าง
    document.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeDialogs(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDialogs(); });
    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('hashchange', route);
    route();
    // เข้าจากเครื่องอื่นด้วยรหัสผ่าน → แสดงปุ่มออกจากระบบ
    api('GET', '/api/auth').then((r) => (r.ok ? r.json() : null)).then((a) => {
      // แอปที่ต่อเครื่องกลาง: ชื่อฐานข้อมูลมาจากเครื่องกลาง
      if (a && a.db && !state.dbName) { state.dbName = a.db; $('#statusDb').textContent = `${state.server ? `เครื่องกลาง ${state.server} · ` : ''}ฐานข้อมูล: ${a.db}`; }
      if (!a || !a.required) return;
      const b = $('#btnLogout'); b.hidden = false;
      if (a.user) b.textContent = `ออกจากระบบ (${a.user})`;
      b.onclick = async () => {
        if (state.dirty && !confirm('ข้อมูลที่ยังไม่ได้บันทึกจะหาย ออกจากระบบเลยไหม')) return;
        await api('POST', '/api/logout'); location.href = '/login.html';
      };
    }).catch(() => {});
    ping();
    refreshExcel();
    setInterval(() => { ping(); refreshExcel(); }, 30000);
    status('พร้อม');
  }

  // ให้เทสต์เรียกดูสถานะได้
  window.__planCost = { state, recordPayload, pdfPayload, loadRecord, newForm };
  init();
})();
