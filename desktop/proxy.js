// desktop/proxy.js — ตัวกลางในเครื่องผู้ใช้ สำหรับโหมด "ต่อเครื่องกลาง"
//
// แอปเปิดหน้าจอจาก http://127.0.0.1:<port>/app/ เหมือนเดิม แต่:
//   - หน้าจอ (public/) อยู่ในตัวแอปเอง ไม่ได้โหลดจากเครื่องกลาง
//   - คำขอ /api/... ส่งต่อไปเครื่องกลาง พร้อมแนบชื่อผู้ใช้/รหัสผ่านที่เก็บไว้ (หน้าเว็บไม่เห็นรหัส)
//   - /api/login  ตรวจรหัสกับเครื่องกลางแล้วเก็บไว้ในเครื่อง (เข้ารหัสด้วย Windows)
//   - /api/logout ลบรหัสที่เก็บไว้
//   - /__desktop/... หน้าตั้งค่าที่อยู่เครื่องกลาง

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};
const TIMEOUT_MS = 240000; // สร้าง PDF ครั้งแรกอาจนาน

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 5 * 1024 * 1024) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}
// ที่อยู่เครื่องกลาง: เติม http:// ถ้าไม่ได้ใส่, ตัด / ท้าย, ยอมเฉพาะ http/https
function normalizeServer(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('ยังไม่ได้ใส่ที่อยู่เครื่องกลาง');
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) && !/^https?:\/\//i.test(s)) throw new Error('ที่อยู่ต้องขึ้นต้นด้วย http:// หรือ https://');
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const u = new URL(s);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('ที่อยู่ต้องขึ้นต้นด้วย http:// หรือ https://');
  if (!u.port && u.protocol === 'http:' && /^\d+\.\d+\.\d+\.\d+$|^[\w-]+$/.test(u.hostname)) u.port = '8000'; // IP / ชื่อเครื่องในวง LAN → พอร์ต 8000
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
}
function authHeader(creds) {
  if (!creds || !creds.password) return null;
  if (creds.username) return `Basic ${Buffer.from(`${creds.username}:${creds.password}`, 'utf8').toString('base64')}`;
  return `Bearer ${creds.password}`;
}

/**
 * @param {object} o
 * @param {string} o.uiDir        โฟลเดอร์ public/ ที่รวมมากับแอป
 * @param {string} o.setupFile    หน้าตั้งค่า (desktop/setup.html)
 * @param {() => string|null} o.getServer
 * @param {(url: string) => void} o.setServer
 * @param {() => object|null} o.getCreds
 * @param {(creds: object|null) => void} o.setCreds
 * @param {boolean} [o.localAvailable]  เครื่องนี้มีฐานข้อมูลเอง (ให้เลือก "ใช้เครื่องนี้" ได้)
 * @param {(mode: string) => void} [o.onModeChange]
 */
function startProxy(o) {
  async function remote(pathAndQuery, init = {}, creds = o.getCreds()) {
    const server = o.getServer();
    if (!server) throw Object.assign(new Error('ยังไม่ได้ตั้งที่อยู่เครื่องกลาง'), { setup: true });
    const headers = { ...(init.headers || {}) };
    const auth = authHeader(creds);
    if (auth) headers.Authorization = auth;
    return fetch(server + pathAndQuery, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(init.timeout || TIMEOUT_MS) });
  }

  async function handleApi(req, res, url) {
    const p = url.pathname;
    try {
      if (p === '/api/login' && req.method === 'POST') {
        let body = {};
        try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { /* ว่าง */ }
        const creds = { username: String(body.username || '').trim(), password: String(body.password || '') };
        const r = await remote('/api/auth', { timeout: 15000 }, creds);
        const a = await r.json().catch(() => ({}));
        if (r.ok && a.ok) { o.setCreds(creds); return sendJson(res, 200, { ok: true, user: a.user }); }
        return sendJson(res, 401, { error: creds.username || !a.shared ? 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' : 'รหัสผ่านไม่ถูกต้อง' });
      }
      if (p === '/api/logout' && req.method === 'POST') { o.setCreds(null); return sendJson(res, 200, { ok: true }); }

      const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
      const headers = {};
      for (const h of ['content-type', 'accept', 'x-pdf-ticket']) if (req.headers[h]) headers[h] = req.headers[h];
      const r = await remote(url.pathname + url.search, { method: req.method, headers, body });
      const out = {};
      for (const h of ['content-type', 'content-disposition', 'cache-control', 'www-authenticate', 'x-plancost-warnings']) { const v = r.headers.get(h); if (v) out[h] = v; }
      const buf = Buffer.from(await r.arrayBuffer());
      out['content-length'] = buf.length;
      res.writeHead(r.status, out);
      res.end(buf);
    } catch (err) {
      if (err.setup) return sendJson(res, 503, { error: err.message, setup: '/setup.html' });
      const timeout = err.name === 'TimeoutError' || err.name === 'AbortError';
      sendJson(res, timeout ? 504 : 502, { error: timeout ? 'เครื่องกลางตอบช้าเกินไป' : `ติดต่อเครื่องกลางไม่ได้ (${o.getServer()})`, detail: String(err.cause && err.cause.code || err.message) });
    }
  }

  async function handleDesktop(req, res, url) {
    if (url.pathname === '/__desktop/config' && req.method === 'GET') {
      const c = o.getCreds();
      return sendJson(res, 200, { server: o.getServer(), user: c ? (c.username || 'รหัสกลาง') : null, localAvailable: !!o.localAvailable });
    }
    let body = {};
    try { body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch { /* ว่าง */ }
    if (url.pathname === '/__desktop/test' && req.method === 'POST') {
      // ลองต่อที่อยู่ที่กรอก (ยังไม่บันทึก)
      let server;
      try { server = normalizeServer(body.server); } catch (err) { return sendJson(res, 400, { error: err.message }); }
      try {
        const r = await fetch(`${server}/api/auth`, { signal: AbortSignal.timeout(10000), redirect: 'manual' });
        const a = await r.json().catch(() => null);
        if (!a || typeof a.ok !== 'boolean') return sendJson(res, 502, { error: 'ที่อยู่นี้ไม่ใช่เครื่องกลาง PlanCost', server });
        return sendJson(res, 200, { server, required: a.required, usernames: a.usernames, shared: a.shared });
      } catch (err) {
        return sendJson(res, 502, { error: `ติดต่อ ${server} ไม่ได้ — เครื่องกลางเปิดอยู่ไหม? อยู่ในเครือข่ายเดียวกันหรือต่อ VPN แล้วหรือยัง?`, detail: String(err.cause && err.cause.code || err.message), server });
      }
    }
    if (url.pathname === '/__desktop/server' && req.method === 'POST') {
      if (body.mode === 'local') { o.onModeChange && o.onModeChange('local'); return sendJson(res, 200, { ok: true }); }
      try {
        const server = normalizeServer(body.server);
        if (server !== o.getServer()) o.setCreds(null); // เปลี่ยนเครื่องกลาง → ใส่รหัสใหม่
        o.setServer(server);
        return sendJson(res, 200, { ok: true, server });
      } catch (err) { return sendJson(res, 400, { error: err.message }); }
    }
    sendJson(res, 404, { error: 'not found' });
  }

  function handleStatic(req, res, url) {
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405); return res.end(); }
    let p = decodeURIComponent(url.pathname);
    if (p === '/') { res.writeHead(302, { Location: o.getServer() ? '/app/' : '/setup.html' }); return res.end(); }
    if (p === '/setup.html') return sendFile(res, o.setupFile);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.resolve(o.uiDir, `.${p}`);
    if (!file.startsWith(path.resolve(o.uiDir) + path.sep)) { res.writeHead(403); return res.end(); }
    sendFile(res, file);
  }
  function sendFile(res, file) {
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('ไม่พบไฟล์'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Content-Length': buf.length, 'Cache-Control': 'no-cache' });
      res.end(buf);
    });
  }

  let base = '';
  const srv = http.createServer((req, res) => {
    // รับเฉพาะคำขอจากหน้าต่างของแอปเอง: Host ต้องตรง (กัน DNS rebinding)
    // และคำขอที่แก้ข้อมูลต้องมาจาก origin เดียวกัน (กันเว็บอื่นในเครื่องสั่งผ่านตัวกลางนี้)
    if (req.headers.host !== base.slice('http://'.length)) { res.writeHead(403); return res.end(); }
    const origin = req.headers.origin;
    if (!['GET', 'HEAD'].includes(req.method) && origin && origin !== base) { res.writeHead(403); return res.end(); }
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) { res.writeHead(403); return res.end(); }
    const url = new URL(req.url, 'http://127.0.0.1');
    // หน้าแอปยังไม่ได้ตั้งเครื่องกลาง → ไปหน้าตั้งค่าก่อน
    if (!o.getServer() && url.pathname.startsWith('/app/') && !/^\/app\/(fonts|assets)\//.test(url.pathname)) {
      res.writeHead(302, { Location: '/setup.html' }); return res.end();
    }
    if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);
    if (url.pathname.startsWith('/__desktop/')) return handleDesktop(req, res, url);
    return handleStatic(req, res, url);
  });
  return new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${srv.address().port}`; resolve({ server: srv, base }); });
  });
}

module.exports = { startProxy, normalizeServer };
