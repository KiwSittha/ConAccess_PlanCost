// App.jsx — โปรแกรม PlanCost (หน้ารายการ, ฟอร์ม, ตรวจสอบก่อนบันทึก, สร้าง PDF)
// ใช้ API เดิม: /api/t-data (Access) และ /api/plancost (Excel)
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, json, desktop, setDirtyCheck } from '../lib/api';
import { M, DB_INPUTS } from '../lib/mapping';
import { FormContext } from '../form/FormContext';
import Sidebar from './Sidebar';
import ListView from './ListView';
import FormView from './FormView';
import PdfsView from './PdfsView';
import ReviewDialog from './ReviewDialog';
import PdfDialog from './PdfDialog';
import DraftsView from './DraftsView';
import { Toast } from './ui';
import { applyTextSize, savedTextSize } from '../lib/textSize';
import { DRAFTS_KEY, newDraftId, listDrafts, getDraft, draftForRecord, putDraft, removeDraft, rememberOpen, rememberedOpen, whenText } from '../lib/drafts';

// ---------- spec → ค่าเริ่มต้น ----------
function defaults(spec) {
  const inputs = {};
  for (const i of spec.inputs) {
    if (i.locked) continue;
    const init = String(i.formula ? '' : (i.initial ?? '')).trim();
    inputs[i.id] = M.PLACEHOLDERS.has(init) || init === '' ? '' : String(i.initial);
  }
  const controls = {};
  for (const c of spec.controls) {
    if (c.link === 'Setup!F3') continue; // ตัวเลือกรายงาน — กำหนดตอนสร้าง PDF
    if (c.kind === 'radio' && c.initial) controls[c.link] = c.value;
    if (c.kind === 'check') controls[c.link] = !!c.initial;
    if (c.kind === 'select') controls[c.link] = c.initial || 1;
  }
  const extras = {};
  for (const x of M.EXTRAS) extras[x.id] = x.today ? M.todayText() : '';
  return { inputs, controls, extras };
}

// ช่องที่มีค่ามาจาก Access → พื้นเขียวอ่อน (จนกว่าจะแก้)
function loadedSet(form) {
  const s = new Set();
  for (const [k, v] of Object.entries(form.inputs)) if (v && DB_INPUTS.has(k)) s.add(k);
  for (const [k, v] of Object.entries(form.extras)) if (v) s.add(k);
  return s;
}

export default function App() {
  const [spec, setSpec] = useState(null);
  const [fatal, setFatal] = useState(null);
  const [view, setView] = useState('list');
  const [nav, setNav] = useState('list');
  const [mode, setMode] = useState('cost'); // cost = สอบถามต้นทุน, production = สอบถามการผลิตหม้อแปลง
  const [form, setForm] = useState({ inputs: {}, controls: {}, extras: {} });
  const [rec, setRec] = useState({ id: null, row: null }); // รายการใน T-Data (id null = ฟอร์มใหม่) + แถวตอนเปิด
  const [untouched, setUntouched] = useState(new Set()); // ตัวเลือกที่ค่าใน Access ตรงกับฟอร์มไม่ได้ → ไม่เขียนทับจนกว่าจะแก้เอง
  const [loaded, setLoaded] = useState(new Set());
  const [invalid, setInvalid] = useState(new Set());
  const [dirty, setDirtyState] = useState(false);
  const [checks, setChecks] = useState(null); // ผลตรวจล่าสุดจาก Excel (null = ยังไม่ได้ตรวจ)
  const [pdfs, setPdfs] = useState([]);
  const [info, setInfo] = useState({ dbName: '', server: '' });
  const [db, setDb] = useState({ kind: '', text: 'กำลังเชื่อมต่อ Access…' });
  const [excel, setExcel] = useState(undefined);
  const [auth, setAuth] = useState(null);
  const [statusText, setStatusText] = useState('กำลังเตรียมโปรแกรม…');
  const [textSize, setTextSize] = useState(savedTextSize);
  const [toast, setToastState] = useState(null);
  const [review, setReview] = useState(false);
  const [pdfDlg, setPdfDlg] = useState(null); // รายงานที่เลือกตอนเปิดหน้าต่าง PDF
  const [listReload, setListReload] = useState(0);
  const [selected, setSelected] = useState(null);
  const [scrollTop, setScrollTop] = useState(0);
  // แบบร่าง (lib/drafts.js): ฟอร์มที่แก้แล้วยังไม่ได้บันทึกลง Access เก็บในเบราว์เซอร์อัตโนมัติ
  const [draftId, setDraftId] = useState(null);
  const [draftSaved, setDraftSaved] = useState(null);
  const [drafts, setDrafts] = useState(() => listDrafts());
  const refreshDrafts = useCallback(() => setDrafts(listDrafts()), []);

  const dirtyRef = useRef(false);
  const setDirty = (v) => { dirtyRef.current = v; setDirtyState(v); };
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => setDirtyCheck(() => dirtyRef.current), []);
  // ค่าล่าสุดสำหรับเก็บร่าง (เรียกได้จาก event อย่าง beforeunload โดยไม่ติดค่าเก่า)
  const stateRef = useRef({});
  stateRef.current = { form, rec, untouched, mode, draftId };
  const draftSig = useRef(null); // เนื้อหาร่างที่เก็บล่าสุด — ไม่เปลี่ยนก็ไม่ต้องเก็บซ้ำ

  const toastTimer = useRef();
  const showToast = useCallback((msg, kind = '') => {
    setToastState({ msg, kind });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastState(null), kind === 'err' ? 8000 : 4000);
  }, []);

  // ---------- แบบร่าง ----------
  const resetDraft = useCallback(() => {
    stateRef.current.draftId = null;
    setDraftId(null); setDraftSaved(null); rememberOpen(null);
    draftSig.current = null;
  }, []);
  // เก็บฟอร์มเป็นร่าง · manual = กดปุ่มเอง (แจ้งผล) · คืน id ของร่าง หรือ null ถ้าเก็บไม่ได้
  const saveDraft = useCallback(({ manual = false } = {}) => {
    const s = stateRef.current;
    if (!manual && !dirtyRef.current) return s.draftId || 'clean';
    const content = { recId: s.rec.id || null, mode: s.mode, form: s.form, untouched: [...s.untouched] };
    const sig = JSON.stringify(content);
    if (!manual && s.draftId && sig === draftSig.current) return s.draftId;
    const id = s.draftId || newDraftId();
    const now = new Date().toISOString();
    const prev = getDraft(id);
    const inputs = s.form.inputs || {};
    const draft = {
      v: 1, id, ...content, recRow: s.rec.row || null,
      no: String(inputs.N2 || '').trim(), project: String(inputs.K10 || '').trim(), customer: String(inputs.K8 || '').trim(),
      created: (prev && prev.created) || now, updated: now,
    };
    try { putDraft(draft); } catch {
      if (manual) showToast('เก็บร่างไม่ได้ — พื้นที่ในเบราว์เซอร์เต็มหรือถูกปิดไว้ ลองลบร่างเก่าในหน้าแบบร่าง', 'err');
      return null;
    }
    draftSig.current = sig;
    if (s.draftId !== id) { stateRef.current.draftId = id; setDraftId(id); rememberOpen(id); }
    setDraftSaved(now);
    refreshDrafts();
    if (manual) showToast('บันทึกร่างแล้ว — ยังไม่ได้บันทึกลง Access (ร่างเก็บในเบราว์เซอร์เครื่องนี้)');
    return id;
  }, [showToast, refreshDrafts]);

  // ---------- แก้ค่าในฟอร์ม ----------
  const unmark = (id) => {
    setInvalid((s) => { if (!s.has(id)) return s; const n = new Set(s); n.delete(id); return n; });
    setLoaded((s) => { if (!s.has(id)) return s; const n = new Set(s); n.delete(id); return n; });
  };
  const setInput = useCallback((id, value) => {
    setForm((f) => {
      const inputs = { ...f.inputs, [id]: value };
      // ช่องที่ใช้คอลัมน์เดียวกัน (IMPULSE HV/LV หมวด 3 กับ 6) → อีกช่องตามให้
      for (const s of M.SHARED) if (s.inputs.includes(id)) for (const o of s.inputs) inputs[o] = value;
      return { ...f, inputs };
    });
    unmark(id);
    setDirty(true);
  }, []);
  const setExtra = useCallback((id, value) => {
    setForm((f) => ({ ...f, extras: { ...f.extras, [id]: value } }));
    unmark(id);
    setDirty(true);
  }, []);
  const setControl = useCallback((link, value) => {
    setForm((f) => ({ ...f, controls: { ...f.controls, [link]: value } }));
    setUntouched((u) => {
      if (!u.size) return u;
      const n = new Set(u); n.delete(link);
      for (const g of M.GROUPS) if (g.includes(link)) for (const l of g) n.delete(l);
      return n;
    });
    setDirty(true);
  }, []);
  const markInvalid = useCallback((ids) => setInvalid((s) => new Set([...s, ...ids])), []);

  // ---------- เปิด / ล้างฟอร์ม ----------
  const newForm = useCallback(() => {
    setForm(defaults(spec));
    setRec({ id: null, row: null });
    resetDraft();
    setUntouched(new Set()); setLoaded(new Set()); setInvalid(new Set()); setChecks(null);
    setDirty(false);
    setScrollTop((n) => n + 1);
    setStatusText('ฟอร์มใหม่');
  }, [spec, resetDraft]);

  const loadRecord = useCallback(async (id) => {
    setStatusText('กำลังโหลด…');
    const res = await api('GET', `/api/t-data/${id}`);
    if (!res.ok) { showToast(`โหลดไม่สำเร็จ: ${(await json(res)).error || res.status}`, 'err'); setStatusText('พร้อม'); return false; }
    const row = await res.json();
    const f = defaults(spec);
    Object.assign(f.inputs, Object.fromEntries(Object.entries(M.fromRecord(row)).filter(([, v]) => v !== undefined)));
    const { values, unmatched } = M.fromRecordControls(row);
    Object.assign(f.controls, values);
    Object.assign(f.extras, M.fromRecordExtras(row));
    setForm(f);
    setRec({ id: row.ID, row });
    resetDraft();
    setUntouched(new Set(unmatched)); setLoaded(loadedSet(f)); setInvalid(new Set()); setChecks(null);
    setDirty(false);
    setScrollTop((n) => n + 1);
    setStatusText(`เปิด ${row['เลขที่ต้นทุน'] || ''} (ID ${row.ID})`);
    return true;
  }, [spec, showToast, resetDraft]);

  // เปิดร่าง: ค่าในร่างทับค่าเริ่มต้น (ถ้าแม่แบบมีช่องใหม่ ช่องนั้นได้ค่าเริ่มต้น)
  const openDraft = useCallback((id) => {
    const d = getDraft(id);
    if (!d) { showToast('ไม่พบร่างนี้ (อาจถูกลบจากแท็บอื่น)', 'err'); refreshDrafts(); return false; }
    if (viewRef.current === 'form' && dirtyRef.current && stateRef.current.draftId !== id) saveDraft();
    const f = defaults(spec);
    const src = d.form || {};
    const next = { inputs: { ...f.inputs, ...(src.inputs || {}) }, controls: { ...f.controls, ...(src.controls || {}) }, extras: { ...f.extras, ...(src.extras || {}) } };
    setForm(next);
    setRec({ id: d.recId || null, row: d.recRow || null });
    setUntouched(new Set(d.untouched || [])); setLoaded(new Set()); setInvalid(new Set()); setChecks(null);
    if (d.mode === 'cost' || d.mode === 'production') setMode(d.mode);
    stateRef.current.draftId = d.id;
    setDraftId(d.id); setDraftSaved(d.updated); rememberOpen(d.id);
    draftSig.current = JSON.stringify({ recId: d.recId || null, mode: d.mode, form: next, untouched: d.untouched || [] });
    setDirty(true);
    setScrollTop((n) => n + 1);
    setStatusText(`ร่าง ${d.no || '(ยังไม่มีเลขที่)'} · ${d.recId ? `แก้รายการ ID ${d.recId}` : 'รายการใหม่'} · ยังไม่ได้บันทึกลง Access`);
    history.replaceState(null, '', '#form');
    setView('form'); setNav('drafts');
    return true;
  }, [spec, showToast, refreshDrafts, saveDraft]);

  const deleteDraft = useCallback((id) => {
    const d = getDraft(id);
    if (!d) { refreshDrafts(); return; }
    if (!confirm(`ลบร่าง ${d.no || '(ยังไม่มีเลขที่)'} ทิ้งเลยไหม? ลบแล้วกู้คืนไม่ได้`)) return;
    removeDraft(id);
    if (stateRef.current.draftId === id) resetDraft();
    refreshDrafts();
    showToast('ลบร่างแล้ว');
  }, [refreshDrafts, resetDraft, showToast]);

  // ---------- ไปหน้าต่าง ๆ (#list #new #form #pdfs) ----------
  // ออกจากฟอร์มที่ยังไม่ได้บันทึกลง Access → เก็บเป็นร่างให้ (ถามเฉพาะเมื่อเก็บร่างไม่ได้)
  const confirmLeave = (msg) => {
    if (!dirtyRef.current) return true;
    const had = !!stateRef.current.draftId;
    if (saveDraft()) { if (!had || viewRef.current === 'form') showToast('เก็บฟอร์มที่ยังไม่ได้บันทึกไว้ในแบบร่างแล้ว'); return true; }
    return confirm(`${msg}\n(เก็บเป็นร่างไม่ได้ — ข้อมูลที่ยังไม่ได้บันทึกจะหาย)`);
  };
  const route = useCallback(() => {
    const h = location.hash.replace('#', '') || 'list';
    const inForm = viewRef.current === 'form';
    if (h === 'new') {
      if (inForm && !confirmLeave('ล้างฟอร์มที่กรอกไว้?')) { location.hash = '#form'; return; }
      newForm(); setView('form'); setNav('new'); history.replaceState(null, '', '#form'); return;
    }
    if (h === 'form') { setView('form'); return; }
    if (inForm && !confirmLeave('ข้อมูลในฟอร์มยังไม่ได้บันทึก ออกจากฟอร์มเลยไหม?')) { history.replaceState(null, '', '#form'); return; }
    if (h === 'pdfs') { setView('pdfs'); setNav('pdfs'); return; }
    if (h === 'drafts') { setView('drafts'); setNav('drafts'); refreshDrafts(); return; }
    setView('list'); setNav('list'); setListReload((n) => n + 1);
  }, [newForm, refreshDrafts]); // eslint-disable-line react-hooks/exhaustive-deps

  const openRecord = useCallback(async (id, thenPdf) => {
    if (viewRef.current === 'form' && !confirmLeave('ข้อมูลในฟอร์มยังไม่ได้บันทึก เปิดรายการอื่นเลยไหม?')) return;
    const existing = draftForRecord(id);
    if (existing && confirm(`รายการนี้มีร่างที่ยังไม่ได้บันทึกลง Access (แก้ล่าสุด ${whenText(existing.updated)})\n\nตกลง = เปิดร่าง\nยกเลิก = เปิดข้อมูลจาก Access (ร่างยังเก็บไว้)`)) {
      if (openDraft(existing.id) && thenPdf) setPdfDlg(thenPdf);
      return;
    }
    if (await loadRecord(id)) {
      history.replaceState(null, '', '#form');
      setView('form'); setNav('list');
      if (thenPdf) setPdfDlg(thenPdf);
    }
  }, [loadRecord, openDraft]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- สถานะการเชื่อมต่อ ----------
  const ping = useCallback(async () => {
    try {
      const r = await api('GET', '/api/t-data?limit=1&recent=1');
      if (r.ok) setDb({ kind: 'ok', text: 'Access เชื่อมต่อแล้ว' });
      else if (r.status === 503) setDb({ kind: 'wait', text: 'Access ถูกล็อก (Design View?)' });
      else setDb({ kind: 'bad', text: 'ต่อ Access ไม่ได้' });
    } catch { setDb({ kind: 'bad', text: 'ติดต่อ API ไม่ได้' }); }
  }, []);
  const refreshExcel = useCallback(async () => {
    try { const r = await api('GET', '/api/plancost/excel'); setExcel(r.ok ? await r.json() : null); } catch { setExcel(null); }
  }, []);
  // Excel กำลังเปิด/พัก/สร้าง → ถามบ่อยขึ้น
  useEffect(() => {
    if (!excel || !['starting', 'stopping', 'busy'].includes(excel.state)) return undefined;
    const t = setTimeout(refreshExcel, 1500);
    return () => clearTimeout(t);
  }, [excel, refreshExcel]);

  // ---------- เริ่มต้น ----------
  useEffect(() => {
    (async () => {
      try {
        const res = await api('GET', '/api/plancost/spec');
        if (res.status === 401) return; // ไปหน้าใส่รหัสแล้ว
        const data = await json(res);
        if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { detail: data.detail, setup: data.setup || [502, 504].includes(res.status) });
        setSpec(data);
      } catch (err) { setFatal(err); return; }
      if (desktop) { try { const i = await desktop.info(); setInfo({ dbName: i.dbName || '', server: i.server || '' }); } catch { /* ไม่มีข้อมูล */ } }
      api('GET', '/api/auth').then((r) => (r.ok ? r.json() : null)).then((a) => {
        setAuth(a);
        if (a && a.db) setInfo((i) => (i.dbName ? i : { ...i, dbName: a.db }));
      }).catch(() => {});
      ping(); refreshExcel();
    })();
    const t = setInterval(() => { ping(); refreshExcel(); }, 30000);
    // รีเฟรช / ปิดแท็บ: เก็บร่างทันที (localStorage เขียนเสร็จในตัว) — ถามเฉพาะเมื่อเก็บไม่ได้
    const beforeUnload = (e) => { if (dirtyRef.current && !flushRef.current()) { e.preventDefault(); e.returnValue = ''; } };
    const onHide = () => { if (document.visibilityState === 'hidden' && dirtyRef.current) flushRef.current(); };
    // ร่างถูกแก้/ลบจากแท็บอื่น
    const onStorage = (e) => { if (e.key === DRAFTS_KEY) setDrafts(listDrafts()); };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(t);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('storage', onStorage);
    };
  }, [ping, refreshExcel]);

  const flushRef = useRef(() => true);
  flushRef.current = () => !!saveDraft();
  // เก็บร่างอัตโนมัติ 1 วินาทีหลังหยุดพิมพ์
  useEffect(() => {
    if (!dirty) return undefined;
    const t = setTimeout(() => saveDraft(), 1000);
    return () => clearTimeout(t);
  }, [form, mode, untouched, dirty, saveDraft]);

  // spec พร้อม → ฟอร์มใหม่ แล้วเริ่มดู hash
  useEffect(() => {
    if (!spec) return undefined;
    // รีเฟรชตอนเปิดร่างอยู่ → กลับมาที่ร่างเดิม (อ่านก่อน newForm ซึ่งล้างค่านี้)
    const rid = rememberedOpen();
    newForm();
    setStatusText('พร้อม');
    if (location.hash === '#form' && rid && getDraft(rid)) openDraft(rid);
    else route();
    window.addEventListener('hashchange', route);
    return () => window.removeEventListener('hashchange', route);
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- หลังบันทึก / สร้าง PDF ----------
  const afterSave = useCallback((id, row) => {
    // บันทึกลง Access แล้ว → ร่างไม่ต้องใช้แล้ว
    if (stateRef.current.draftId) { removeDraft(stateRef.current.draftId); resetDraft(); refreshDrafts(); }
    setRec({ id, row });
    setSelected(id);
    setDirty(false);
    setLoaded(loadedSet(form));
    setListReload((n) => n + 1);
  }, [form, resetDraft, refreshDrafts]);
  const addPdf = useCallback((item) => setPdfs((p) => [item, ...p]), []);
  const updatePdf = useCallback(() => setPdfs((p) => [...p]), []);

  const draftRecIds = useMemo(() => new Set(drafts.filter((d) => d.recId).map((d) => d.recId)), [drafts]);
  const ctx = useMemo(() => ({ spec, form, mode, loaded, invalid, setInput, setExtra, setControl }), [spec, form, mode, loaded, invalid, setInput, setExtra, setControl]);

  if (fatal) {
    return (
      <div className="max-w-[640px] p-10">
        <h2 className="text-xl font-bold">เปิดโปรแกรมไม่ได้</h2>
        <p>{fatal.message}</p>
        {fatal.detail && <p className="small">{fatal.detail}</p>}
        <p className="flex gap-2">
          <button className="btn btn-primary" type="button" onClick={() => location.reload()}>ลองใหม่</button>
          {fatal.setup && <a className="btn" href="/setup.html">ตั้งค่าเครื่องกลาง</a>}
        </p>
      </div>
    );
  }
  if (!spec) return <div className="p-10 text-muted">กำลังเตรียมโปรแกรม…</div>;

  const logout = async () => {
    if (!confirmLeave('ข้อมูลที่ยังไม่ได้บันทึกจะหาย ออกจากระบบเลยไหม')) return;
    dirtyRef.current = false;
    await api('POST', '/api/logout');
    location.href = '/login.html';
  };

  return (
    <FormContext.Provider value={ctx}>
      <div className="flex h-[calc(100vh/var(--ui-zoom,1))]">
        <Sidebar nav={nav} db={db} excel={excel} auth={auth} onLogout={logout} draftCount={drafts.length} textSize={textSize} onTextSize={(id) => setTextSize(applyTextSize(id))} />
        <main className="flex min-w-0 flex-1 flex-col bg-canvas">
          <ListView
            hidden={view !== 'list'} reload={listReload} selected={selected} setSelected={setSelected}
            onOpen={openRecord} setDb={setDb} draftRecIds={draftRecIds}
          />
          <FormView
            hidden={view !== 'form'} recordId={rec.id} dirty={dirty} checks={checks} setMode={setMode} scrollReset={scrollTop}
            onReview={() => setReview(true)} onPdf={() => setPdfDlg(mode)}
            onDraft={() => saveDraft({ manual: true })} draftSaved={draftId ? draftSaved : null}
          />
          <DraftsView hidden={view !== 'drafts'} drafts={drafts} onOpen={openDraft} onDelete={deleteDraft} />
          <PdfsView hidden={view !== 'pdfs'} pdfs={pdfs} onChange={updatePdf} toast={showToast} />
          <footer className="flex h-7 flex-none items-center gap-[18px] border-t border-line bg-white px-4 text-xs text-muted">
            <span>{statusText}</span>
            <span>{info.dbName ? `${info.server ? `เครื่องกลาง ${info.server} · ` : ''}ฐานข้อมูล: ${info.dbName}` : ''}</span>
            <span>แม่แบบ: PlanCost2020UI-Rev10.xlsm</span>
          </footer>
        </main>
      </div>
      {review && (
        <ReviewDialog
          spec={spec} form={form} rec={rec} untouched={untouched} checks={checks} dbName={info.dbName}
          markInvalid={markInvalid} onClose={() => setReview(false)} onSaved={afterSave}
          onOpenDup={async (id) => { setReview(false); setDirty(false); await openRecord(id); }}
          onPdf={() => { setReview(false); setPdfDlg(mode); }}
        />
      )}
      {pdfDlg && (
        <PdfDialog
          spec={spec} form={form} initialReport={pdfDlg} onClose={() => setPdfDlg(null)}
          setChecks={setChecks} refreshExcel={refreshExcel} setExcel={setExcel} markInvalid={markInvalid}
          addPdf={addPdf} updatePdf={updatePdf} toast={showToast}
        />
      )}
      <Toast toast={toast} />
    </FormContext.Provider>
  );
}
