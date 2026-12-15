// static-cache.js — ส่งไฟล์หน้าเว็บแบบบีบอัด gzip และบอกเบราว์เซอร์ว่าเก็บไฟล์ไว้ได้นานแค่ไหน
//
// - /app/assets/*  ชื่อไฟล์มี hash (build ใหม่ = ชื่อใหม่) → เก็บได้ 1 ปี ไม่ต้องถามเซิร์ฟเวอร์อีก
// - /app/fonts/*   ฟอนต์ไม่ค่อยเปลี่ยน → 30 วัน · รูป → 1 วัน
// - อย่างอื่น (หน้า .html, plancost.js, plancost.mapping.js) → no-cache = ถามทุกครั้ง (ไม่เปลี่ยนได้ 304)
//   อัปเดตโปรแกรมแล้วผู้ใช้ได้ของใหม่ทันที
// - JS/CSS/HTML/JSON/SVG ที่ใหญ่กว่า 1KB บีบอัด gzip ครั้งแรกที่มีคนขอ แล้วจำไว้ (ไฟล์เปลี่ยนก็บีบใหม่เอง)
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const TYPES = {
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};
const MIN_BYTES = 1024;            // เล็กกว่านี้บีบแล้วไม่คุ้ม
const MAX_BYTES = 5 * 1024 * 1024; // ใหญ่กว่านี้ส่งแบบเดิม (ไม่เก็บในหน่วยความจำ)

function cacheControl(urlPath) {
  if (urlPath.startsWith('/app/assets/')) return 'public, max-age=31536000, immutable';
  if (urlPath.startsWith('/app/fonts/')) return 'public, max-age=2592000';
  if (/\.(jpe?g|png|gif|ico|webp)$/i.test(urlPath)) return 'public, max-age=86400';
  return 'no-cache';
}

// ตัวเลือกของ express.static: ตั้ง Cache-Control ตามชนิดไฟล์ (ใช้กับไฟล์ที่ไม่ได้บีบอัด)
function staticOptions(root) {
  const base = path.resolve(root);
  return {
    setHeaders(res, file) {
      const rel = '/' + path.relative(base, file).split(path.sep).join('/');
      res.setHeader('Cache-Control', cacheControl(rel));
      if (TYPES[path.extname(file).toLowerCase()]) res.setHeader('Vary', 'Accept-Encoding');
    },
  };
}

// middleware: ส่งไฟล์ที่บีบอัดแล้ว (ถ้าเบราว์เซอร์รับ gzip) ไม่อย่างนั้นปล่อยให้ express.static ส่งตามเดิม
function gzipStatic(root) {
  const base = path.resolve(root);
  const cache = new Map(); // ไฟล์ → { mtimeMs, size, gz, etag }
  return function gzipStaticMiddleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const type = TYPES[path.extname(req.path).toLowerCase()];
    if (!type || !/\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''))) return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    if (rel.includes('\0') || rel.split(/[\\/]/).includes('..')) return next(); // ให้ express.static ปฏิเสธเอง
    const file = path.join(base, rel);
    if (!file.startsWith(base + path.sep)) return next();
    let st;
    try { st = fs.statSync(file); } catch { return next(); }
    if (!st.isFile() || st.size < MIN_BYTES || st.size > MAX_BYTES) return next();

    let e = cache.get(file);
    if (!e || e.mtimeMs !== st.mtimeMs || e.size !== st.size) {
      let gz;
      try { gz = zlib.gzipSync(fs.readFileSync(file), { level: 9 }); } catch { return next(); }
      e = { mtimeMs: st.mtimeMs, size: st.size, gz, etag: `W/"gz-${crypto.createHash('sha1').update(gz).digest('base64url').slice(0, 20)}"` };
      cache.set(file, e);
    }
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', cacheControl(rel));
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', e.etag);
    const inm = String(req.headers['if-none-match'] || '');
    if (inm && inm.split(',').map((s) => s.trim()).includes(e.etag)) { res.statusCode = 304; return res.end(); }
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', e.gz.length);
    if (req.method === 'HEAD') return res.end();
    return res.end(e.gz);
  };
}

module.exports = { gzipStatic, staticOptions, cacheControl };
