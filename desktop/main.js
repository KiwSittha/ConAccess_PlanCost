// desktop/main.js — โปรแกรม PlanCost (Electron)
//
// มี 2 โหมด:
//   1) ในเครื่อง (local)  — เครื่องนี้มีฐานข้อมูล/Excel (โฟลเดอร์ BackendAccess) → เปิด API (../start-api.js) ให้เอง
//        - API ใช้ Node.js ที่ติดตั้งในเครื่อง (ต้องมีคำสั่ง node) เพราะแพ็กเกจ odbc ถูกคอมไพล์มาสำหรับ Node ตัวนั้น
//        - ถ้า API เปิดอยู่แล้ว (เช่น เครื่องกลางเปิดไว้ตอนล็อกอิน) จะใช้ตัวนั้นเลย ไม่เปิดซ้ำ
//   2) ต่อเครื่องกลาง (remote) — เครื่องผู้ใช้ทั่วไป ไม่มีฐานข้อมูล: หน้าจออยู่ในตัวแอป ส่งคำขอไป API ของเครื่องกลาง (ดู proxy.js)
//        - เปิดครั้งแรกจะถามที่อยู่เครื่องกลาง แล้วถามชื่อผู้ใช้/รหัสผ่าน (เก็บแบบเข้ารหัสด้วย Windows)
//        - เปลี่ยนได้จากเมนู ไฟล์ → ตั้งค่าเครื่องกลาง
//
// ตั้งค่าเพิ่มได้ใน ../.env (โหมดในเครื่อง): PORT (ค่าเริ่มต้น 8000), DB_PATH, NODE_BIN

const { app, BrowserWindow, ipcMain, shell, dialog, Menu, safeStorage } = require('electron');
const { startProxy } = require('./proxy');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

// โฟลเดอร์ BackendAccess: ตอนรันจากโค้ด (npm start) = โฟลเดอร์แม่ของ desktop/
// ตอนเป็นไฟล์ PlanCost.exe (npm run dist) = โฟลเดอร์ที่วางไฟล์ exe ไว้ → ให้วาง exe ไว้ในโฟลเดอร์ BackendAccess
const BACKEND = app.isPackaged ? (process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath)) : path.resolve(__dirname, '..');
const env = readEnv(path.join(BACKEND, '.env'));
const PORT = Number(process.env.PORT || env.PORT || 8000);
const LOCAL_BASE = `http://127.0.0.1:${PORT}`;
let BASE = LOCAL_BASE;        // ที่อยู่ที่หน้าต่างโหลด (โหมดต่อเครื่องกลาง = ตัวกลางในเครื่อง)
let PROXY_BASE = '';          // ตัวกลางสำหรับหน้าตั้งค่า / โหมดต่อเครื่องกลาง
// หน้าจอที่รวมมากับแอป: ตอนเป็น .exe อยู่ใน resources/public · ตอนรันจากโค้ดใช้ ../public
const UI_DIR = app.isPackaged ? path.join(process.resourcesPath, 'public') : path.resolve(__dirname, '..', 'public');
// เครื่องนี้มี backend เองไหม (วาง .exe ไว้ในโฟลเดอร์ BackendAccess หรือรันจากโค้ด)
const LOCAL_AVAILABLE = fs.existsSync(path.join(BACKEND, 'server.js')) && fs.existsSync(path.join(BACKEND, 'start-api.js'));
// โฟลเดอร์เก็บ PDF: ลองตามลำดับ แล้วใช้ที่แรกที่สร้างและเขียนไฟล์ได้
//   1) PDF_DIR ใน .env (ถ้าตั้งไว้)
//   2) เอกสาร\PlanCost PDF  — บางเครื่องย้ายโฟลเดอร์เอกสารไป OneDrive แล้ว path เดิมสร้างโฟลเดอร์ไม่ได้ (ENOENT)
//   3) โฟลเดอร์เอกสารจริงใน OneDrive (%OneDrive%\Documents หรือ \เอกสาร)
//   4) BackendAccess\PDF
let pdfDirCache = null;
function pdfDirCandidates() {
  const list = [];
  if (process.env.PDF_DIR || env.PDF_DIR) list.push(process.env.PDF_DIR || env.PDF_DIR);
  try { list.push(path.join(app.getPath('documents'), 'PlanCost PDF')); } catch { /* ไม่มีโฟลเดอร์เอกสาร */ }
  for (const od of [process.env.OneDriveCommercial, process.env.OneDrive].filter(Boolean)) {
    for (const docs of ['Documents', 'เอกสาร']) list.push(path.join(od, docs, 'PlanCost PDF'));
  }
  list.push(path.join(BACKEND, 'PDF'));
  return [...new Set(list)];
}
function usable(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
    return true;
  } catch { return false; }
}
// โฟลเดอร์ที่ผู้ใช้เลือกบันทึก PDF ครั้งล่าสุด (จำไว้ในไฟล์ตั้งค่าของโปรแกรม) → ครั้งต่อไปหน้าต่างบันทึกเปิดที่นี่
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } }
function writeSettings(patch) { try { fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...patch }, null, 2)); } catch { /* จำไม่ได้ก็ไม่เป็นไร */ } }

// โหมด: ตั้งไว้ใน settings.json · ไม่ได้ตั้ง = มี backend ในเครื่องก็ใช้ในเครื่อง ไม่มีก็ต่อเครื่องกลาง
function currentMode() {
  const m = readSettings().mode;
  if (m === 'local' && LOCAL_AVAILABLE) return 'local';
  if (m === 'remote') return 'remote';
  return LOCAL_AVAILABLE ? 'local' : 'remote';
}
// ชื่อผู้ใช้/รหัสผ่านเครื่องกลาง: เข้ารหัสด้วย Windows (DPAPI) ก่อนเก็บ · เครื่องที่เข้ารหัสไม่ได้ → จำไว้แค่ตอนเปิดโปรแกรม
let memCreds = null;
function getCreds() {
  if (memCreds) return memCreds;
  const enc = readSettings().creds;
  if (!enc || !safeStorage.isEncryptionAvailable()) return null;
  try { memCreds = JSON.parse(safeStorage.decryptString(Buffer.from(enc, 'base64'))); } catch { memCreds = null; }
  return memCreds;
}
function setCreds(c) {
  memCreds = c;
  if (!c) return writeSettings({ creds: null });
  if (safeStorage.isEncryptionAvailable()) writeSettings({ creds: safeStorage.encryptString(JSON.stringify(c)).toString('base64') });
}
function startDir() {
  const last = readSettings().lastPdfDir;
  if (last && fs.existsSync(last)) return last;
  try { return pdfDir(); } catch { return app.getPath('home'); }
}

function pdfDir() {
  if (pdfDirCache && usable(pdfDirCache)) return pdfDirCache;
  pdfDirCache = pdfDirCandidates().find(usable) || null;
  if (!pdfDirCache) throw new Error('หาโฟลเดอร์สำหรับเก็บ PDF ไม่ได้ (ตั้ง PDF_DIR ใน .env ได้)');
  return pdfDirCache;
}

let api = null;      // process ของ API ที่โปรแกรมเปิดเอง
let win = null;

function readEnv(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  } catch { /* ไม่มีไฟล์ .env */ }
  return out;
}

function get(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 1500 }, (res) => { res.resume(); resolve(res.statusCode); });
    req.on('error', () => resolve(0));
    req.on('timeout', () => { req.destroy(); resolve(0); });
  });
}

async function startApi() {
  // 200 = API เปิดอยู่ · 401 = API ของเครื่องกลางที่ต้องใช้รหัส (คำขอจากเครื่องนี้เองไม่ต้อง แต่เผื่อไว้)
  if ([200, 401].includes(await get(`${BASE}/api/plancost/spec`))) return 'existing';
  const node = process.env.NODE_BIN || env.NODE_BIN || 'node';
  api = spawn(node, ['start-api.js'], { cwd: BACKEND, env: { ...process.env, PORT: String(PORT) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const logFile = path.join(BACKEND, 'logs', 'desktop-api.log');
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  api.stdout.pipe(log);
  api.stderr.pipe(log);
  let failed = null;
  api.on('error', (err) => { failed = err; });
  for (let i = 0; i < 60; i++) {           // รอสูงสุด 30 วินาที
    if (failed) throw new Error(`เปิด API ไม่ได้: ${failed.message} (ติดตั้ง Node.js แล้วหรือยัง? หรือกำหนด NODE_BIN ใน .env)`);
    if ((await get(`${BASE}/api/plancost/spec`)) === 200) return 'started';
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`API ไม่ตอบที่ ${BASE} ภายใน 30 วินาที — ดูรายละเอียดใน logs\\desktop-api.log`);
}

function uniquePath(dir, name) {
  const safe = name.replace(/[\\/:*?"<>|\r\n]/g, '').trim() || 'PlanCost.pdf';
  let p = path.join(dir, safe);
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(safe); const base = safe.slice(0, -ext.length);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  p = path.join(dir, `${base}_${stamp}${ext}`);
  return p;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1100, minHeight: 700,
    title: 'PlanCost — ใบสอบถามต้นทุน / การผลิต',
    icon: path.join(UI_DIR, 'logo.jpeg'),
    backgroundColor: '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadURL(currentMode() === 'remote' ? `${BASE}/` : `${BASE}/app/`);
  // ลิงก์ภายนอกเปิดในเบราว์เซอร์ ไม่เปิดในโปรแกรม
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:') || url.startsWith(BASE) || (PROXY_BASE && url.startsWith(PROXY_BASE))) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

// ---------- คำสั่งจากหน้าโปรแกรม (ดู preload.js) ----------
ipcMain.handle('info', () => {
  let dir = ''; try { dir = pdfDir(); } catch { /* ยังไม่มีที่เก็บ */ }
  if (currentMode() === 'remote') {
    const s = readSettings().server || '';
    let host = s; try { host = new URL(s).host; } catch { /* ยังไม่ได้ตั้ง */ }
    return { dbName: '', server: host, base: BASE, pdfDir: dir, mode: 'remote' };
  }
  return { dbName: path.basename(env.DB_PATH || process.env.DB_PATH || ''), base: BASE, pdfDir: dir, mode: 'local' };
});
ipcMain.handle('savePdf', (e, name, data) => {
  const p = uniquePath(pdfDir(), name);
  fs.writeFileSync(p, Buffer.from(data));
  return { path: p };
});
// ถามที่เก็บทุกครั้ง (เปิดที่โฟลเดอร์ที่เลือกครั้งล่าสุด) → { path } หรือ null ถ้ากดยกเลิก
ipcMain.handle('saveAs', async (e, name, data) => {
  const r = await dialog.showSaveDialog(win, { title: 'บันทึก PDF', defaultPath: path.join(startDir(), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  const file = /\.pdf$/i.test(r.filePath) ? r.filePath : `${r.filePath}.pdf`;
  fs.writeFileSync(file, Buffer.from(data));
  writeSettings({ lastPdfDir: path.dirname(file) });
  return { path: file };
});
// ไฟล์ชั่วคราวไว้เปิด/พิมพ์ PDF ที่ยังไม่ได้บันทึก
ipcMain.handle('tempPdf', (e, name, data) => {
  const dir = path.join(app.getPath('temp'), 'PlanCost PDF');
  fs.mkdirSync(dir, { recursive: true });
  const p = uniquePath(dir, name);
  fs.writeFileSync(p, Buffer.from(data));
  return { path: p };
});
ipcMain.handle('openPath', async (e, p) => shell.openPath(p));
ipcMain.handle('printPdf', (e, p) => {
  // เปิด PDF ในหน้าต่างของโปรแกรม แล้วกดปุ่มพิมพ์ของตัวดู PDF ได้เลย
  const w = new BrowserWindow({ width: 900, height: 1000, title: path.basename(p), parent: win, webPreferences: { plugins: true } });
  w.loadURL(`file:///${p.replace(/\\/g, '/')}`);
  return true;
});
ipcMain.handle('showPdfFolder', () => shell.openPath(startDir()));

function relaunch() { app.relaunch(); quitting = true; app.exit(0); }

app.whenReady().then(async () => {
  // ตัวกลางในเครื่อง (ใช้ทั้งโหมดต่อเครื่องกลาง และหน้าตั้งค่า)
  try {
    const p = await startProxy({
      uiDir: UI_DIR,
      setupFile: path.join(__dirname, 'setup.html'),
      getServer: () => readSettings().server || null,
      setServer: (server) => {
        const wasLocal = currentMode() === 'local';
        writeSettings({ server, mode: 'remote' });
        if (wasLocal) setTimeout(relaunch, 300); // เปลี่ยนจากโหมดในเครื่อง → เปิดโปรแกรมใหม่
      },
      getCreds,
      setCreds,
      localAvailable: LOCAL_AVAILABLE,
      onModeChange: (mode) => { writeSettings({ mode }); setTimeout(relaunch, 300); },
    });
    PROXY_BASE = p.base;
  } catch (err) {
    dialog.showErrorBox('PlanCost เปิดไม่ได้', `เปิดตัวกลางในเครื่องไม่ได้: ${err.message}`);
    app.quit();
    return;
  }

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'ไฟล์', submenu: [
      { label: 'เปิดโฟลเดอร์ PDF', click: () => shell.openPath(startDir()) },
      { label: 'ตั้งค่าเครื่องกลาง…', click: () => win && win.loadURL(`${PROXY_BASE}/setup.html`) },
      { type: 'separator' }, { role: 'quit', label: 'ออก' } ] },
    { label: 'มุมมอง', submenu: [{ role: 'reload', label: 'โหลดใหม่' }, { role: 'zoomIn', label: 'ขยาย' }, { role: 'zoomOut', label: 'ย่อ' }, { role: 'resetZoom', label: 'ขนาดปกติ' }, { type: 'separator' }, { role: 'toggleDevTools', label: 'เครื่องมือนักพัฒนา' }] },
  ]));
  if (currentMode() === 'remote') {
    BASE = PROXY_BASE;
  } else {
    try {
      await startApi();
    } catch (err) {
      // เปิด API ในเครื่องไม่ได้ → ให้เลือกต่อเครื่องกลางแทนได้
      const r = await dialog.showMessageBox({ type: 'error', title: 'PlanCost', message: 'เปิดฐานข้อมูลในเครื่องนี้ไม่ได้', detail: err.message, buttons: ['ต่อเครื่องกลางแทน', 'ออก'], defaultId: 0, cancelId: 1 });
      if (r.response !== 0) { app.quit(); return; }
      writeSettings({ mode: 'remote' });
      BASE = PROXY_BASE;
    }
  }
  createWindow();
});

app.on('window-all-closed', () => app.quit());
// ก่อนออก: ปิด Excel ที่เปิดค้างไว้ (ปุ่มในโปรแกรม) แล้วค่อยปิด API ทั้งชุด (start-api.js + server.js)
var quitting = false; // eslint-disable-line no-var -- ใช้ใน relaunch() ที่ประกาศก่อนหน้า
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  quitting = true;
  // ปิด Excel ค้างเฉพาะเมื่อแอปนี้เป็นคนเปิด API เอง — ถ้าเป็นเครื่องกลางที่คนอื่นใช้อยู่ ไม่ไปปิดให้
  if (!api) { app.quit(); return; }
  fetch(`${LOCAL_BASE}/api/plancost/excel`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":false}', signal: AbortSignal.timeout(20000) })
    .catch(() => {})
    .finally(() => {
      if (api && !api.killed) {
        if (process.platform === 'win32') spawn('taskkill', ['/PID', String(api.pid), '/T', '/F'], { windowsHide: true });
        else api.kill();
      }
      app.quit();
    });
});
