// plancost.js — หน้าฟอร์มใบสอบถามต้นทุน / การผลิต
// วาดหน้าตาตามชีต "หน้าแรก" จาก /api/plancost/spec, โหลด/บันทึกผ่าน /api/t-data, สร้าง PDF ผ่าน /api/plancost/pdf

(() => {
  const M = window.PlanCostMapping;
  const $ = (id) => document.getElementById(id);
  const state = { spec: null, recordId: null, fields: new Map(), radios: new Map(), checks: new Map(), selects: new Map(), extras: new Map(), untouched: new Set(), dirty: false };

  // ---------- ข้อความแจ้งผู้ใช้ ----------
  function showMessage(kind, html, actions = []) {
    const box = $('message');
    box.className = `message ${kind}`;
    box.innerHTML = html;
    if (actions.length) {
      const row = document.createElement('div');
      row.className = 'msg-actions';
      for (const a of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = a.label;
        if (a.primary) b.className = 'primary';
        b.onclick = a.onClick;
        row.appendChild(b);
      }
      box.appendChild(row);
    }
    box.hidden = false;
    if (kind === 'ok' && !html.includes('<a ')) setTimeout(() => { if (box.innerHTML.includes(html.slice(0, 20))) box.hidden = true; }, 5000);
  }
  const hideMessage = () => { $('message').hidden = true; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function busy(on, text) {
    $('busy').hidden = !on;
    $('busyText').textContent = text || 'กำลังทำงาน…';
    for (const id of ['btnNew', 'btnSave', 'btnCost', 'btnProd']) $(id).disabled = on;
  }

  async function api(method, url, body) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return res;
  }
  async function json(res) {
    try { return await res.json(); } catch { return {}; }
  }

  // ---------- วาดชีต ----------
  function render(spec) {
    const sheet = $('sheet');
    sheet.innerHTML = '';
    const colX = [0];
    spec.cols.forEach((w, i) => colX.push(colX[i] + w));
    const rowY = [0];
    spec.rows.forEach((h, i) => rowY.push(rowY[i] + h));
    sheet.style.width = `${colX[colX.length - 1]}px`;
    sheet.style.height = `${rowY[rowY.length - 1]}px`;
    const rect = (r, c, rs = 1, cs = 1) => ({
      left: colX[c - 1], top: rowY[r - 1],
      width: colX[Math.min(c - 1 + cs, spec.cols.length)] - colX[c - 1],
      height: rowY[Math.min(r - 1 + rs, spec.rows.length)] - rowY[r - 1],
    });
    const place = (el, b) => Object.assign(el.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });

    // ช่องที่มีของอยู่แล้ว (ข้อความ หรือช่องกรอก) — ใช้คำนวณว่าข้อความล้นไปทับช่องข้างๆ ได้แค่ไหน (กติกาเดียวกับ Excel)
    const occupied = new Set();
    for (const c of spec.cells) {
      if (c.t) for (let k = 0; k < (c.cs || 1); k++) occupied.add(`${c.r},${c.c + k}`);
    }
    for (const f of spec.inputs) {
      const [c1, r1, c2, r2] = bounds(f.range);
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) occupied.add(`${r},${c}`);
    }
    const spillWidth = (c, own) => {
      const cs = c.cs || 1;
      const al = (c.s && c.s.al) || 'left';
      let right = 0;
      let left = 0;
      if (al !== 'right') for (let k = c.c + cs; k <= spec.cols.length && !occupied.has(`${c.r},${k}`); k++) right += spec.cols[k - 1];
      if (al !== 'left') for (let k = c.c - 1; k >= 1 && !occupied.has(`${c.r},${k}`); k--) left += spec.cols[k - 1];
      if (al === 'center') { const m = Math.min(left, right); left = m; right = m; }
      return { left, width: own + left + right };
    };

    // พื้นหลัง เส้นขอบ และข้อความคงที่
    const frag = document.createDocumentFragment();
    for (const c of spec.cells) {
      const el = document.createElement('div');
      el.className = 'cell';
      place(el, rect(c.r, c.c, c.rs, c.cs));
      const s = c.s || {};
      if (s.bg) el.style.background = s.bg;
      if (s.fg) el.style.color = s.fg;
      if (s.b) el.style.fontWeight = '700';
      if (s.sz) el.style.fontSize = `${s.sz}pt`;
      if (s.fn) el.style.fontFamily = `"${s.fn}", var(--sheet-font)`;
      if (s.al) el.classList.add(s.al);
      if (s.bd) {
        const line = '1px solid #4b5563';
        if (s.bd.includes('l')) el.style.borderLeft = line;
        if (s.bd.includes('r')) el.style.borderRight = line;
        if (s.bd.includes('t')) el.style.borderTop = line;
        if (s.bd.includes('b')) el.style.borderBottom = line;
      }
      if (c.t) {
        const own = rect(c.r, c.c, c.rs, c.cs).width;
        const spill = spillWidth(c, own);
        const t = document.createElement('span');
        t.className = 'txt';
        t.textContent = c.t;
        t.style.maxWidth = `${spill.width}px`;
        if (s.al === 'center') t.style.marginLeft = `${-spill.left}px`, t.style.marginRight = `${-spill.left}px`;
        if (s.al === 'right') t.style.marginLeft = `${-spill.left}px`;
        el.appendChild(t);
      }
      frag.appendChild(el);
    }

    if (spec.logo) {
      const img = document.createElement('img');
      img.src = 'logo.jpeg';
      img.alt = '';
      img.className = 'logo';
      place(img, { left: spec.logo.x, top: spec.logo.y, width: spec.logo.w, height: spec.logo.h });
      frag.appendChild(img);
    }

    // ช่องกรอก (เรียงตามแถว/คอลัมน์ ให้กด Tab ไล่ตามลำดับเหมือนใน Excel)
    for (const f of spec.inputs) {
      const [c1, r1, c2, r2] = bounds(f.range);
      const box = rect(r1, c1, r2 - r1 + 1, c2 - c1 + 1);
      // ช่องที่มีตัวเลือกตายตัว (เช่น Hz: 50 / 60) แสดงเป็น dropdown
      const choices = (M.FIELDS.find((m) => m.input === f.id) || {}).choices;
      const el = document.createElement(choices ? 'select' : f.multiline ? 'textarea' : 'input');
      if (choices) {
        for (const v of choices) {
          const opt = document.createElement('option');
          opt.value = v;
          opt.textContent = v;
          el.appendChild(opt);
        }
      }
      el.className = 'field';
      el.id = `in-${f.id}`;
      el.dataset.id = f.id;
      if (!f.multiline && !choices) el.type = 'text';
      el.setAttribute('aria-label', f.label ? `${f.label} (${f.id})` : f.id);
      el.title = `${f.label || ''} [${f.id}]`.trim();
      if (f.formula) {
        el.classList.add('auto');
        el.placeholder = (f.hint || '').trim() || 'อัตโนมัติ';
      }
      if (box.width > 260) el.classList.add('left');
      if (f.locked) {
        el.readOnly = true;
        el.tabIndex = -1;
        el.classList.add('locked');
        el.title = `${el.title} — ล็อกไว้ใน Excel แก้ไม่ได้`;
      }
      place(el, { left: box.left + 1, top: box.top + 1, width: box.width - 2, height: box.height - 2 });
      el.addEventListener('focus', () => {
        if (el.select && M.PLACEHOLDERS.has(el.value.trim())) el.select();
      });
      el.addEventListener('input', () => { state.dirty = true; el.classList.remove('invalid', 'saved'); });
      state.fields.set(f.id, { def: f, el });
      frag.appendChild(el);
    }

    // ปุ่มเลือก / ช่องติ๊ก / dropdown
    for (const c of spec.controls) {
      const wrap = document.createElement('label');
      wrap.className = 'ctl';
      if (c.kind === 'select') {
        place(wrap, { left: c.x, top: c.y, width: c.w, height: c.h });
        const sel = document.createElement('select');
        sel.setAttribute('aria-label', c.link);
        // ตัวเลือกจาก Excel + ตัวเลือกที่เพิ่มในโปรแกรม (เช่น ชนิดตัวนำ "อื่นๆ")
        const extra = (M.CONTROLS.find((k) => k.link === c.link) || {}).extraOptions || [];
        [...c.options, ...extra].forEach((o, i) => {
          const opt = document.createElement('option');
          opt.value = String(i + 1);
          opt.textContent = o || '—';
          sel.appendChild(opt);
        });
        sel.addEventListener('change', () => { state.dirty = true; touch(c.link); });
        wrap.appendChild(sel);
        state.selects.set(c.link, { def: c, el: sel });
      } else {
        place(wrap, { left: c.x, top: c.y, width: Math.max(c.w, 18), height: c.h });
        const input = document.createElement('input');
        input.type = c.kind === 'radio' ? 'radio' : 'checkbox';
        if (c.kind === 'radio') {
          input.name = `grp-${c.link}`;
          input.addEventListener('change', () => { touch(c.link); });
          input.value = String(c.value);
          if (!state.radios.has(c.link)) state.radios.set(c.link, []);
          state.radios.get(c.link).push({ def: c, el: input });
        } else {
          state.checks.set(c.link, { def: c, el: input });
        }
        input.setAttribute('aria-label', c.text || c.link);
        input.addEventListener('change', () => { state.dirty = true; touch(c.link); });
        wrap.appendChild(input);
      }
      frag.appendChild(wrap);
    }
    // ช่องที่มีเฉพาะในโปรแกรม (ไม่ขึ้นใน PDF) เช่น วันที่รับ
    for (const x of M.EXTRAS) {
      const wrap = document.createElement('label');
      wrap.className = 'extra-field';
      place(wrap, { left: x.x, top: x.y, width: x.w, height: x.h });
      const text = document.createElement('span');
      text.textContent = x.label;
      const el = document.createElement('input');
      el.type = 'text';
      el.className = 'field';
      el.id = x.id;
      el.placeholder = x.type === 'date' ? '15/10/68' : '';
      el.title = `${x.label} — บันทึกลง Access (${x.column}) ไม่พิมพ์ใน PDF${x.type === 'date' ? ' · รูปแบบ วว/ดด/ปป' : ''}`;
      el.addEventListener('input', () => { state.dirty = true; el.classList.remove('invalid', 'saved'); });
      wrap.append(text, el);
      state.extras.set(x.id, { def: x, el });
      frag.appendChild(wrap);
    }

    // ช่องที่ใช้คอลัมน์เดียวกัน (IMPULSE HV/LV ในหมวด 3 และ 6) → พิมพ์ช่องหนึ่ง อีกช่องตามให้
    for (const s of M.SHARED) {
      for (const id of s.inputs) {
        const f = state.fields.get(id);
        if (!f) continue;
        f.el.addEventListener('input', () => {
          for (const other of s.inputs) {
            const o = state.fields.get(other);
            if (o && other !== id) { o.el.value = f.el.value; o.el.classList.remove('invalid', 'saved'); }
          }
        });
      }
    }

    // ปุ่มเลือกที่เพิ่มในโปรแกรม (ไม่มีใน Excel) เช่น ROUTINE TEST "มอก.384"
    for (const k of M.CONTROLS) {
      for (const x of k.extraRadios || []) {
        const wrap = document.createElement('label');
        wrap.className = 'ctl ctl-extra';
        place(wrap, { left: x.x, top: x.y, width: 160, height: x.h });
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = `grp-${k.link}`;
        input.value = String(x.value);
        input.setAttribute('aria-label', x.label);
        input.addEventListener('change', () => { state.dirty = true; touch(k.link); });
        const text = document.createElement('span');
        text.textContent = x.label;
        wrap.append(input, text);
        if (!state.radios.has(k.link)) state.radios.set(k.link, []);
        state.radios.get(k.link).push({ def: { link: k.link, value: x.value, initial: false }, el: input });
        frag.appendChild(wrap);
      }
    }
    sheet.appendChild(frag);
  }

  function bounds(range) {
    const [a, b] = range.split(':');
    const parse = (ref) => {
      const m = ref.match(/^([A-Z]+)(\d+)$/);
      let col = 0;
      for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
      return [col, Number(m[2])];
    };
    const [c1, r1] = parse(a);
    const [c2, r2] = parse(b || a);
    return [c1, r1, c2, r2];
  }

  // ผู้ใช้แก้ตัวเลือกแล้ว → บันทึกได้ (ตัวเลือกที่ทำงานเป็นชุด เช่น สี ต้องปลดทั้งชุด)
  function touch(link) {
    state.untouched.delete(link);
    for (const g of M.GROUPS) if (g.includes(link)) for (const l of g) state.untouched.delete(l);
  }

  // ---------- ค่าเริ่มต้น / อ่านค่า ----------
  function resetForm() {
    for (const { def, el } of state.fields.values()) {
      el.value = def.formula ? '' : (def.initial || '');
      el.classList.remove('invalid', 'saved');
    }
    for (const items of state.radios.values()) for (const { def, el } of items) el.checked = !!def.initial;
    for (const { def, el } of state.checks.values()) el.checked = !!def.initial;
    for (const { def, el } of state.selects.values()) { el.value = String(def.initial || 1); el.classList.remove('saved'); }
    for (const { def, el } of state.extras.values()) {
      el.value = def.today ? M.todayText() : '';
      el.classList.remove('invalid', 'saved');
    }
    state.untouched = new Set();
    state.recordId = null;
    state.dirty = false;
    updateInfo();
  }

  function readInputs() {
    const out = {};
    for (const [id, { def, el }] of state.fields) if (!def.locked) out[id] = el.value; // ช่องที่ล็อกใน Excel ไม่ส่ง
    return out;
  }

  function readExtras() {
    const out = {};
    for (const [id, { el }] of state.extras) out[id] = el.value;
    return out;
  }

  function readControls() {
    const out = {};
    for (const [link, items] of state.radios) {
      const on = items.find((i) => i.el.checked);
      if (on) out[link] = Number(on.el.value);
    }
    for (const [link, { el }] of state.checks) out[link] = el.checked;
    for (const [link, { el }] of state.selects) out[link] = Number(el.value);
    return out;
  }

  function updateInfo(row) {
    const info = $('recordInfo');
    if (!state.recordId) info.textContent = 'ฟอร์มใหม่ (ยังไม่ได้บันทึก)';
    else info.textContent = `ID ${state.recordId}${row ? ` · ${row['เลขที่ต้นทุน'] || ''}` : ''}`;
  }

  function markFields(ids, cls) {
    for (const id of ids) {
      const f = state.fields.get(id) || state.extras.get(id);
      if (f) f.el.classList.add(cls);
    }
  }

  // ---------- โหลดข้อมูลจาก Access ----------
  async function loadRecord(id) {
    if (state.dirty && !confirm('ข้อมูลที่แก้ไว้ยังไม่ได้บันทึก โหลดรายการใหม่เลยไหม?')) return;
    busy(true, 'กำลังโหลด…');
    try {
      const res = await api('GET', `/api/t-data/${id}`);
      if (!res.ok) return showMessage('err', `โหลดไม่สำเร็จ: ${esc((await json(res)).error || res.status)}`);
      const row = await res.json();
      resetForm();
      const values = M.fromRecord(row);
      for (const [cell, v] of Object.entries(values)) {
        const f = state.fields.get(cell);
        if (f && v !== '') { f.el.value = v; f.el.classList.add('saved'); }
      }
      for (const [id, v] of Object.entries(M.fromRecordExtras(row))) {
        const x = state.extras.get(id);
        if (x) { x.el.value = v; if (v) x.el.classList.add('saved'); }
      }
      // ตัวเลือกที่จับคู่กับ Access (ตำแหน่ง Tap, ชนิดตัวนำ, มาตรฐาน Loss, TYPE, LOADING TYPE)
      const { values: ctl, unmatched } = M.fromRecordControls(row);
      for (const [link, v] of Object.entries(ctl)) {
        const s = state.selects.get(link);
        if (s) { s.el.value = String(v); s.el.classList.add('saved'); }
        for (const r of state.radios.get(link) || []) r.el.checked = r.def.value === v;
        const ck = state.checks.get(link);
        if (ck) ck.el.checked = v === true;
      }
      state.untouched = new Set(unmatched); // ค่าใน Access ที่ตรงกับตัวเลือกไม่ได้ → ไม่เขียนทับ จนกว่าจะเลือกใหม่
      state.recordId = row.ID;
      state.dirty = false;
      updateInfo(row);
      showMessage('ok', `โหลดเลขที่ ${esc(row['เลขที่ต้นทุน'] || '')} แล้ว — ช่องขอบเขียวคือค่าที่มาจาก Access (ช่องอื่นไม่ได้บันทึกไว้ ใช้สำหรับพิมพ์อย่างเดียว)`);
    } finally {
      busy(false);
    }
  }

  // ---------- บันทึกลง Access ----------
  async function save() {
    hideMessage();
    const controls = readControls();
    for (const link of state.untouched) delete controls[link];
    const { body, errors } = M.toRecord(readInputs(), controls, readExtras());
    if (Object.keys(errors).length) {
      markFields(Object.keys(errors), 'invalid');
      return showMessage('err', `ยังบันทึกไม่ได้:<ul>${Object.entries(errors).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>`);
    }
    busy(true, 'กำลังบันทึก…');
    try {
      const res = state.recordId
        ? await api('PUT', `/api/t-data/${state.recordId}`, body)
        : await api('POST', '/api/t-data', body);
      const data = await json(res);
      if (res.status === 201) state.recordId = data.id;
      if (res.ok) {
        state.dirty = false;
        markFields(M.FIELDS.map((f) => f.input), 'saved');
        updateInfo({ 'เลขที่ต้นทุน': body['เลขที่ต้นทุน'] });
        return showMessage('ok', 'บันทึกลง Access แล้ว');
      }
      if (res.status === 409) {
        return showMessage('warn', `เลขที่ ${esc(body['เลขที่ต้นทุน'])} มีอยู่แล้วใน Access`, [
          { label: 'เปิดรายการนั้น', primary: true, onClick: () => { state.dirty = false; loadRecord(data.id); } },
        ]);
      }
      if (res.status === 400 && data.errors) {
        const byCol = new Map(M.FIELDS.filter((f) => f.column).map((f) => [f.column, f.input]));
        markFields(Object.keys(data.errors).map((c) => byCol.get(c)).filter(Boolean), 'invalid');
        return showMessage('err', `Access ไม่รับข้อมูล:<ul>${Object.entries(data.errors).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>`);
      }
      showMessage('err', `บันทึกไม่สำเร็จ (${res.status}): ${esc(data.error || '')}`);
    } catch (err) {
      showMessage('err', `ติดต่อ API ไม่ได้: ${esc(err.message)}`);
    } finally {
      busy(false);
    }
  }

  // ---------- PDF ----------
  async function exportPdf(report, force = false) {
    hideMessage();
    const title = report === 'cost' ? 'ใบสอบถามต้นทุน' : 'ใบสอบถามการผลิต';
    const win = window.open('', '_blank'); // เปิดแท็บไว้ก่อน กันเบราว์เซอร์บล็อก popup
    busy(true, `Excel กำลังสร้าง ${title}…`);
    try {
      const res = await api('POST', '/api/plancost/pdf', { report, inputs: readInputs(), controls: readControls(), force });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const cd = res.headers.get('Content-Disposition') || '';
        const m = cd.match(/filename\*=UTF-8''([^;]+)/);
        const name = m ? decodeURIComponent(m[1]) : `${title}.pdf`;
        if (win) win.location.href = url;
        const warn = res.headers.get('X-PlanCost-Warnings');
        const note = warn ? ` (พิมพ์ทั้งที่ยังไม่ครบ: ${esc(JSON.parse(decodeURIComponent(warn)).join(', '))})` : '';
        showMessage(warn ? 'warn' : 'ok', `สร้าง ${esc(title)} แล้ว${note} — <a href="${url}" download="${esc(name)}">ดาวน์โหลด ${esc(name)}</a>`);
        setTimeout(() => URL.revokeObjectURL(url), 10 * 60000);
        return;
      }
      if (win) win.close();
      const data = await json(res);
      if (res.status === 422) {
        return showMessage('warn', `Excel ตรวจแล้วข้อมูลยังไม่ครบ:<ul>${(data.checks || []).map((c) => `<li><b>${esc(c.title)}</b> ${esc(c.message || '')}</li>`).join('')}</ul>`, [
          { label: 'กลับไปแก้', primary: true, onClick: hideMessage },
          { label: 'พิมพ์ต่อไปเลย', onClick: () => exportPdf(report, true) },
        ]);
      }
      if (res.status === 400 && data.errors) {
        markFields(Object.keys(data.errors), 'invalid');
        return showMessage('err', `ข้อมูลไม่ถูกต้อง:<ul>${Object.entries(data.errors).map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`).join('')}</ul>`);
      }
      showMessage('err', `สร้าง PDF ไม่สำเร็จ (${res.status}): ${esc(data.error || '')}${data.detail ? `<br><small>${esc(data.detail)}</small>` : ''}`);
    } catch (err) {
      if (win) win.close();
      showMessage('err', `ติดต่อ API ไม่ได้: ${esc(err.message)}`);
    } finally {
      busy(false);
    }
  }

  // ---------- ค้นหา ----------
  let searchTimer;
  let searchSeq = 0;
  function setupSearch() {
    const input = $('search');
    const list = $('results');
    input.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const q = input.value.trim();
      if (!q) { list.hidden = true; return; }
      searchTimer = setTimeout(async () => {
        const seq = ++searchSeq;
        const res = await api('GET', `/api/t-data?limit=20&q=${encodeURIComponent(q)}`);
        if (seq !== searchSeq) return;
        const rows = res.ok ? await res.json() : [];
        list.innerHTML = rows.length
          ? rows.map((r) => `<li data-id="${r.ID}">${esc(r['เลขที่ต้นทุน'] || '')} <small>แก้ไขครั้งที่ ${esc(r['แก้ไขครั้งที่'] ?? '-')} · ${esc(r['โครงการ'] || r['ชื่อลูกค้า1'] || '')}</small></li>`).join('')
          : '<li aria-disabled="true"><small>ไม่พบ</small></li>';
        list.hidden = false;
      }, 250);
    });
    list.addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      list.hidden = true;
      input.value = '';
      loadRecord(Number(li.dataset.id));
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('.search')) list.hidden = true; });
  }

  // ---------- เริ่มต้น ----------
  async function init() {
    busy(true, 'กำลังเตรียมฟอร์ม…');
    try {
      const res = await api('GET', '/api/plancost/spec');
      state.spec = await res.json();
      render(state.spec);
      resetForm();
    } catch (err) {
      showMessage('err', `โหลดฟอร์มไม่ได้: ${esc(err.message)}`);
    } finally {
      busy(false);
    }
    $('btnNew').onclick = () => { if (!state.dirty || confirm('ล้างฟอร์มที่กรอกไว้?')) { resetForm(); hideMessage(); } };
    $('btnSave').onclick = save;
    $('btnCost').onclick = () => exportPdf('cost');
    $('btnProd').onclick = () => exportPdf('production');
    $('zoom').onchange = (e) => {
      const z = Number(e.target.value);
      const sheet = $('sheet');
      sheet.style.transform = `scale(${z})`;
      $('sheetWrap').style.width = `${parseFloat(sheet.style.width) * z}px`;
      $('sheetWrap').style.height = `${parseFloat(sheet.style.height) * z}px`;
    };
    window.addEventListener('beforeunload', (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });
    setupSearch();
    const id = new URLSearchParams(location.search).get('id');
    if (id && /^\d+$/.test(id)) loadRecord(Number(id));
  }

  init();
})();
