// test/e2e/plancost.e2e.test.js — E2E ทดสอบหน้าเว็บ PlanCost ผ่านเบราว์เซอร์จริง (Playwright + node:test)
//
// ต้องเปิด API ไว้ก่อน แล้วรัน:
//   E2E_URL=http://<ip>:8000 E2E_PASSWORD=<รหัสกลาง> node --test test/e2e/
// ใช้ IP ของเครื่อง (ไม่ใช่ localhost) เพื่อให้หน้า login ทำงาน — คำขอจาก 127.0.0.1 ข้ามรหัสผ่านเสมอ
// เทสต์เขียนลงฐานข้อมูลจริงที่ API ต่ออยู่ → ใช้กับฐานทดสอบเท่านั้น

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const BASE = process.env.E2E_URL || 'http://127.0.0.1:8000';
const PASS = process.env.E2E_PASSWORD || '';
const RUN = 'E2E-' + Date.now().toString(36).toUpperCase().slice(-6);
const SHOTS = process.env.E2E_SHOTS || null;

let browser;
let authState;
const problems = []; // console error / pageerror / 5xx ที่เจอระหว่างทุกเทสต์

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 850 }, acceptDownloads: true, storageState: opts.anon ? undefined : authState, ...opts.ctx });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => problems.push(`pageerror ${page.url()}: ${e.message}`));
  page.on('console', (m) => { if ((m.type() === 'error' && !/401|429|Failed to load resource/.test(m.text())) || /Content Security Policy/i.test(m.text())) problems.push(`console ${page.url()}: ${m.text()}`); });
  page.on('response', (r) => { if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`); });
  return page;
}
const shot = (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

async function login(page, password = PASS) {
  await page.goto(BASE + '/app/');
  await page.waitForURL(/login\.html/);
  await page.fill('input[type=password]', password);
  await page.click('button:has-text("เข้าใช้งาน")');
}

// เรียก API ตรงด้วย cookie ของผู้ใช้ที่ล็อกอินแล้ว เพื่อตรวจว่าค่าลงฐานข้อมูลจริง
async function apiFind(page, no) {
  const res = await page.request.get(`${BASE}/api/t-data?q=${encodeURIComponent(no)}&limit=5`);
  assert.equal(res.status(), 200);
  const rows = await res.json();
  const hit = rows.find((r) => r['เลขที่ต้นทุน'] === no);
  if (!hit) return null;
  return (await page.request.get(`${BASE}/api/t-data/${hit.ID}`)).json();
}
async function apiCreate(page, body) {
  const res = await page.request.post(`${BASE}/api/t-data`, { data: body });
  assert.equal(res.status(), 201, await res.text());
  return (await res.json()).id;
}

async function openNewForm(page) {
  await page.goto(BASE + '/app/');
  await page.click('button:has-text("+ ฟอร์มใหม่"), a:has-text("+ ฟอร์มใหม่")');
  await page.getByPlaceholder('กรอกข้อมูล').first().waitFor();
}
// ใน dialog ต้องติ๊ก "ตรวจแล้ว ข้อมูลถูกต้อง" ก่อน ปุ่มยืนยันถึงจะกดได้
async function confirmSave(page, { ifPossible = false } = {}) {
  const tick = page.getByLabel(/ตรวจแล้ว ข้อมูลถูกต้อง/);
  const confirm = page.locator('button:has-text("ยืนยันบันทึก")');
  if (ifPossible) {
    if (!(await tick.count()) || !(await tick.isEnabled())) return false;
    await tick.check();
    if (!(await confirm.isEnabled())) return false;
    await confirm.click(); await page.waitForTimeout(500); return true;
  }
  await tick.check();
  await confirm.click();
  return true;
}

before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-proxy-server'] });
  const page = await newPage({ anon: true });
  await login(page);
  await page.waitForURL(/\/app\//);
  authState = await page.context().storageState();
  await page.context().close();
  // ข้อมูลตั้งต้นสำหรับเทสต์รายการ/ค้นหา
  const p = await newPage();
  await apiCreate(p, { 'เลขที่ต้นทุน': `${RUN}-A`, 'โครงการ': 'โครงการค้นหา Alpha', 'ชื่อลูกค้า1': 'ลูกค้าอัลฟา', KVA: '100', 'Status-Cost': 'W', SO: 'SO-A' });
  await apiCreate(p, { 'เลขที่ต้นทุน': `${RUN}-B`, 'โครงการ': 'โครงการค้นหา Beta', 'ชื่อลูกค้า1': 'ลูกค้าเบต้า', KVA: '250', 'Status-Cost': 'C', SO: 'SO-B' });
  await p.context().close();
});
after(async () => { await browser?.close(); });

// ---------------------------------------------------------------------------
describe('E2E: เข้าสู่ระบบ / ออกจากระบบ', () => {
  it('ยังไม่ล็อกอิน → เปิด /app/ ถูกพาไปหน้า login พร้อม next=', async () => {
    const page = await newPage({ anon: true });
    await page.goto(BASE + '/app/');
    assert.match(page.url(), /login\.html\?next=%2Fapp%2F/);
    await page.context().close();
  });

  it('รหัสผิด → เห็นข้อความ error และยังอยู่หน้า login', async () => {
    const page = await newPage({ anon: true });
    await login(page, 'wrong-password');
    await page.getByText(/รหัสผ่านไม่ถูกต้อง|ไม่ถูกต้อง/).waitFor();
    assert.match(page.url(), /login\.html/);
    await page.context().close();
  });

  it('รหัสถูก → เข้าหน้าแอป และ API ที่ไม่มี cookie ได้ 401', async () => {
    const page = await newPage({ anon: true });
    await login(page);
    await page.waitForURL(/\/app\//);
    await page.getByText('รายการใบสอบถาม').first().waitFor();
    const anon = await (await browser.newContext()).request.get(`${BASE}/api/t-data?limit=1`);
    assert.equal(anon.status(), 401);
    await page.context().close();
  });

  it('ออกจากระบบ → กลับไปหน้า login และเปิด /app/ ไม่ได้อีก', async () => {
    const page = await newPage({ anon: true });
    await login(page);
    await page.waitForURL(/\/app\//);
    await page.click('text=ออกจากระบบ');
    await page.waitForURL(/login\.html/);
    await page.goto(BASE + '/app/');
    assert.match(page.url(), /login\.html/);
    await page.context().close();
  });
});

// ---------------------------------------------------------------------------
describe('E2E: หน้ารายการ', () => {
  it('แสดงรายการที่มีในฐานข้อมูล และคลิกแล้วเห็นรายละเอียด', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    const row = page.locator('tr', { hasText: `${RUN}-B` });
    await row.waitFor();
    await row.click();
    const detail = page.getByRole('button', { name: 'เปิดแก้ไข' });
    await detail.waitFor();
    await page.getByText('โครงการค้นหา Beta').last().waitFor();
    await page.getByText('250 kVA').waitFor();
    await shot(page, 'e2e-list-detail');
    await page.context().close();
  });

  it('ค้นหาด้วยชื่อลูกค้า → เหลือเฉพาะรายการที่ตรง', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: `${RUN}-A` }).waitFor();
    await page.getByPlaceholder(/ค้นหา/).fill('ลูกค้าเบต้า');
    await page.locator('tr', { hasText: `${RUN}-A` }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('tr', { hasText: `${RUN}-B` }).count(), 1);
    await page.context().close();
  });

  it('กรองสถานะ C → ไม่เห็นรายการสถานะ W', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: `${RUN}-A` }).waitFor();
    await page.locator('select').first().selectOption({ label: 'C — เสร็จแล้ว' });
    await page.locator('tr', { hasText: `${RUN}-A` }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('tr', { hasText: `${RUN}-B` }).count(), 1);
    await page.context().close();
  });

  it('ค้นหาคำที่ไม่มี → แสดง "ไม่พบรายการ"', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    await page.getByPlaceholder(/ค้นหา/).fill('ไม่มีคำนี้แน่นอน-zzz');
    await page.getByText('ไม่พบรายการ').waitFor();
    await page.context().close();
  });

  it('คำค้นมีอักขระพิเศษ % _ [ \' → ไม่ error (ไม่หลุดเป็น wildcard/SQL)', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    for (const q of ['%', '_', '[', "'", "' OR '1'='1"]) {
      await page.getByPlaceholder(/ค้นหา/).fill(q);
      await page.getByText('ไม่พบรายการ').waitFor({ timeout: 5000 });
    }
    await page.context().close();
  });
});

// ---------------------------------------------------------------------------
describe('E2E: สร้าง / แก้ไขใบสอบถาม', () => {
  const NO = `${RUN}-NEW`;

  it('ฟอร์มใหม่ → กรอก → ตรวจสอบและบันทึก → ลงฐานข้อมูลจริง และขึ้นในรายการ', async () => {
    const page = await newPage();
    await openNewForm(page);
    await page.getByPlaceholder('กรอกข้อมูล').first().fill(NO);
    await page.getByLabel('โครงการ / Bid No.').fill('โครงการ E2E สร้างใหม่');
    await page.getByLabel('ผู้เปิดประมูล / ลูกค้า').fill('ลูกค้า E2E');
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText('เลขที่ต้นทุนไม่ซ้ำกับรายการอื่น').waitFor();
    await shot(page, 'e2e-save-dialog');
    await confirmSave(page);
    await page.waitForFunction(() => !document.querySelector('button') || ![...document.querySelectorAll('button')].some((b) => /ยืนยันบันทึก/.test(b.textContent)));

    const row = await apiFind(page, NO);
    assert.ok(row, 'ต้องมีแถวใหม่ในฐานข้อมูล');
    assert.equal(row['โครงการ'], 'โครงการ E2E สร้างใหม่');
    assert.equal(row['ชื่อลูกค้า1'], 'ลูกค้า E2E');

    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: NO }).waitFor();
    await page.context().close();
  });

  it('เปิดแก้ไขรายการเดิม → ค่าเดิมโหลดกลับมาในฟอร์ม → แก้ → บันทึก → ฐานข้อมูลเปลี่ยน', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: NO }).click();
    await page.getByRole('button', { name: 'เปิดแก้ไข' }).click();
    const proj = page.getByLabel('โครงการ / Bid No.');
    await proj.waitFor();
    assert.equal(await proj.inputValue(), 'โครงการ E2E สร้างใหม่');
    await proj.fill('โครงการ E2E แก้แล้ว');
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    // ใน dialog ต้องเห็นค่าเดิม → ค่าใหม่
    await page.getByText('โครงการ E2E แก้แล้ว').last().waitFor();
    await confirmSave(page);
    await page.waitForTimeout(500);
    const row = await apiFind(page, NO);
    assert.equal(row['โครงการ'], 'โครงการ E2E แก้แล้ว');
    assert.equal(row['ชื่อลูกค้า1'], 'ลูกค้า E2E', 'ช่องที่ไม่ได้แก้ต้องไม่เปลี่ยน');
    await page.context().close();
  });

  it('ฟอร์มใหม่ใช้เลขที่ซ้ำ → dialog เตือนซ้ำ และไม่สร้างแถวที่สอง', async () => {
    const page = await newPage();
    await openNewForm(page);
    await page.getByPlaceholder('กรอกข้อมูล').first().fill(NO);
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText(/มีอยู่แล้ว/).first().waitFor();
    assert.equal(await page.locator('button:has-text("ยืนยันบันทึก")').isEnabled(), false, 'เลขซ้ำต้องกดยืนยันไม่ได้');
    await shot(page, 'e2e-duplicate');
    await confirmSave(page, { ifPossible: true });
    const res = await page.request.get(`${BASE}/api/t-data?q=${encodeURIComponent(NO)}&limit=10`);
    assert.equal((await res.json()).filter((r) => r['เลขที่ต้นทุน'] === NO).length, 1);
    await page.context().close();
  });

  it('ไม่กรอกเลขที่ → บันทึกไม่ได้ และบอกว่าต้องกรอก', async () => {
    const page = await newPage();
    await openNewForm(page);
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText(/ต้องกรอก|กรอกเลขที่|ยังไม่ได้กรอก/).first().waitFor({ timeout: 5000 });
    await page.context().close();
  });

  it('วันที่รูปแบบผิด → ระบบเตือน ไม่บันทึกค่าเพี้ยน', async () => {
    const page = await newPage();
    await openNewForm(page);
    await page.getByPlaceholder('กรอกข้อมูล').first().fill(`${RUN}-BADDATE`);
    await page.getByPlaceholder('วว/ดด/ปป').first().fill('31/02/69');
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText(/วันที่|ไม่ถูกต้อง/).first().waitFor({ timeout: 5000 });
    await shot(page, 'e2e-baddate');
    await confirmSave(page, { ifPossible: true });
    const row = await apiFind(page, `${RUN}-BADDATE`);
    if (row) assert.ok(!row['DUEDATE-Cost'] || !/-03-0[23]/.test(String(row['DUEDATE-Cost'])), `31/02 ต้องไม่กลายเป็นวันที่ 2–3 มี.ค.: ${row['DUEDATE-Cost']}`);
    await page.context().close();
  });
});

// ---------------------------------------------------------------------------
describe('E2E: สร้าง PDF', () => {
  it('จากหน้ารายละเอียด กด PDF ใบสอบถามต้นทุน → ได้ไฟล์ PDF', async () => {
    const page = await newPage();
    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: `${RUN}-A` }).click();
    const [resp] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/plancost/pdf'), { timeout: 30000 }),
      (async () => {
        await page.getByRole('button', { name: 'PDF ใบสอบถามต้นทุน' }).click();
        // ปุ่มนี้พาไปหน้าฟอร์มแล้วเปิดหน้าต่างเลือกรายงาน (เลือกใบต้นทุนไว้ให้แล้ว)
        await page.getByRole('button', { name: 'สร้าง PDF', exact: true }).click();
      })(),
    ]);
    // 200 = PDF, 422 = Excel ตรวจแล้วข้อมูลไม่ครบ (ต้องมีปุ่มพิมพ์ต่อ)
    assert.ok([200, 422].includes(resp.status()), `ได้ ${resp.status()}`);
    if (resp.status() === 200) assert.match(resp.headers()['content-type'], /pdf/);
    await page.waitForTimeout(800);
    await shot(page, 'e2e-pdf');
    await page.context().close();
  });
});

// ---------------------------------------------------------------------------
describe('E2E: แบบร่าง (เก็บในเบราว์เซอร์ก่อนบันทึกลง Access)', () => {
  const D = `${RUN}-DRAFT`;
  let page;
  const dialogs = [];
  before(async () => {
    page = await newPage();
    page.on('dialog', (d) => { dialogs.push(`${d.type()}: ${d.message()}`); d.accept(); });
  });
  after(async () => { await page.context().close(); });
  const badge = () => page.locator('nav[aria-label="เมนูหลัก"] a[href="#drafts"] span[aria-label]');

  it('กดบันทึกร่าง → มีร่าง 1 รายการ แต่ยังไม่มีใน Access', async () => {
    await openNewForm(page);
    await page.getByPlaceholder('กรอกข้อมูล').first().fill(D);
    await page.getByLabel('โครงการ / Bid No.').fill('โครงการร่าง');
    await page.click('button:has-text("บันทึกร่าง")');
    await page.getByText(/บันทึกร่างแล้ว/).waitFor();
    assert.equal(await badge().innerText(), '1');
    assert.equal(await apiFind(page, D), null, 'ร่างต้องยังไม่ลง Access');
    await page.getByText(/ร่าง · ยังไม่ได้บันทึกลง Access/).first().waitFor();
    await shot(page, 'draft-saved');
  });

  it('พิมพ์ต่อ (ไม่กดบันทึก) แล้วรีเฟรช → กลับมาที่ร่างเดิม ค่าที่พิมพ์ล่าสุดยังอยู่ และไม่ถูกถาม', async () => {
    await page.getByLabel('ผู้เปิดประมูล / ลูกค้า').fill('ลูกค้าร่าง auto');
    await page.waitForTimeout(1500); // เก็บร่างอัตโนมัติหลังหยุดพิมพ์ 1 วินาที
    const before = dialogs.length;
    await page.reload();
    const proj = page.getByLabel('โครงการ / Bid No.');
    await proj.waitFor();
    assert.equal(await proj.inputValue(), 'โครงการร่าง');
    assert.equal(await page.getByLabel('ผู้เปิดประมูล / ลูกค้า').inputValue(), 'ลูกค้าร่าง auto');
    assert.equal(await page.getByPlaceholder('กรอกข้อมูล').first().inputValue(), D);
    assert.equal(dialogs.length, before, 'รีเฟรชแล้วต้องไม่มีหน้าต่างถาม');
  });

  it('พิมพ์แล้วรีเฟรชทันที (ก่อนครบ 1 วินาที) → ค่ายังอยู่ เพราะเก็บตอนออกจากหน้า', async () => {
    await page.getByLabel('ชื่อผู้ขอ').fill('ผู้ขอเร็ว');
    await page.reload();
    await page.getByLabel('ชื่อผู้ขอ').waitFor();
    assert.equal(await page.getByLabel('ชื่อผู้ขอ').inputValue(), 'ผู้ขอเร็ว');
  });

  it('ออกจากฟอร์มไปหน้ารายการ → ไม่ถาม และร่างอยู่ในหน้าแบบร่าง', async () => {
    const before = dialogs.length;
    await page.click('a:has-text("‹ รายการ")');
    await page.getByRole('heading', { name: 'รายการใบสอบถาม' }).waitFor();
    assert.equal(dialogs.length, before);
    await page.goto(BASE + '/app/#drafts');
    const row = page.locator('tr[data-draft]', { hasText: D });
    await row.waitFor();
    assert.match(await row.innerText(), /รายการใหม่/);
    await shot(page, 'draft-list');
  });

  it('เปิดร่าง → ตรวจสอบและบันทึก → ลง Access แล้วร่างถูกลบ', async () => {
    await page.locator('tr[data-draft]', { hasText: D }).getByRole('button', { name: 'เปิด' }).click();
    await page.getByLabel('โครงการ / Bid No.').waitFor();
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText('เลขที่ต้นทุนไม่ซ้ำกับรายการอื่น').waitFor();
    await confirmSave(page);
    await page.getByText(/บันทึกแล้ว/).first().waitFor();
    const row = await apiFind(page, D);
    assert.ok(row, 'ต้องลง Access แล้ว');
    assert.equal(row['โครงการ'], 'โครงการร่าง');
    assert.equal(row['ชื่อลูกค้า1'], 'ลูกค้าร่าง auto');
    assert.equal(await badge().count(), 0, 'ไม่เหลือร่าง');
  });

  it('แก้รายการเดิมแล้วออก → เป็นร่างของรายการนั้น · หน้ารายการขึ้น "มีร่าง" · เปิดอีกครั้งถามว่าจะเปิดร่างไหม', async () => {
    await page.keyboard.press('Escape');
    await page.goto(BASE + '/app/');
    await page.locator('tr', { hasText: D }).first().dblclick();
    const proj = page.getByLabel('โครงการ / Bid No.');
    await proj.waitFor();
    await proj.fill('โครงการร่าง แก้รอบสอง');
    await page.waitForTimeout(1300);
    await page.click('a:has-text("‹ รายการ")');
    const listRow = page.locator('tr', { hasText: D }).first();
    await listRow.getByText('มีร่าง').waitFor();
    const n = dialogs.length;
    await listRow.dblclick();
    await proj.waitFor();
    assert.match(dialogs[n] || '', /มีร่างที่ยังไม่ได้บันทึกลง Access/);
    assert.equal(await proj.inputValue(), 'โครงการร่าง แก้รอบสอง', 'ตอบตกลง = เปิดร่าง');
  });

  it('ระหว่างที่ร่างค้างอยู่ มีคนแก้รายการนั้นใน Access → ตอนยืนยันระบบเตือนก่อนเขียนทับ', async () => {
    const row = await apiFind(page, D);
    await page.request.put(`${BASE}/api/t-data/${row.ID}`, { data: { 'โครงการ': 'คนอื่นแก้' } });
    await page.click('button:has-text("ตรวจสอบและบันทึก")');
    await page.getByText(/มีคนแก้รายการนี้หลังจากที่คุณเปิด/).waitFor();
    await shot(page, 'draft-conflict');
    await page.click('button:has-text("กลับไปแก้")');
  });

  it('ลบร่าง → หายจากหน้าแบบร่าง และข้อมูลใน Access ไม่เปลี่ยน', async () => {
    await page.goto(BASE + '/app/#drafts');
    const r = page.locator('tr[data-draft]', { hasText: D });
    await r.waitFor();
    await r.getByRole('button', { name: /ลบ/ }).click();
    await r.waitFor({ state: 'detached' });
    assert.equal((await apiFind(page, D))['โครงการ'], 'คนอื่นแก้');
  });
});

// ---------------------------------------------------------------------------
describe('E2E: ความพร้อมใช้งานทั่วไป', () => {
  it('จอมือถือ 390px: หน้ารายการไม่ล้นแนวนอน', async () => {
    const page = await newPage({ ctx: { viewport: { width: 390, height: 844 } } });
    await page.goto(BASE + '/app/');
    await page.getByText('รายการใบสอบถาม').first().waitFor();
    await shot(page, 'e2e-mobile');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `หน้ากว้างเกินจอ ${overflow}px`);
    await page.context().close();
  });

  it('ช่องกรอกในฟอร์มทุกช่องมีชื่อที่ screen reader อ่านได้ (label / aria-label)', async () => {
    const page = await newPage();
    await openNewForm(page);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]), select, textarea')]
      .filter((el) => el.offsetParent !== null)
      .filter((el) => !(el.labels && el.labels.length) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby') && !el.title)
      .map((el) => el.placeholder || el.name || el.id || el.type));
    if (unnamed.length) console.log(`   ℹ️  ช่องที่ไม่มีชื่อ ${unnamed.length} ช่อง เช่น ${unnamed.slice(0, 5).join(', ')}`);
    assert.ok(unnamed.length === 0, `ช่องไม่มี label ${unnamed.length} ช่อง`);
    await page.context().close();
  });

  it('ฟอร์มแบบเดิม /plancost.html เปิดได้', async () => {
    const page = await newPage();
    const res = await page.goto(BASE + '/plancost.html');
    assert.equal(res.status(), 200);
    await page.waitForLoadState('networkidle');
    await page.context().close();
  });

  it('ใส่รหัสผิดเกิน 10 ครั้ง → ถูกล็อก 5 นาที (429) และหน้าเว็บบอกผู้ใช้', async () => {
    // รันท้ายสุดเพราะทำให้ IP นี้ล็อกอินไม่ได้ 5 นาที
    const page = await newPage({ anon: true });
    await page.goto(BASE + '/login.html');
    for (let i = 0; i < 11; i++) {
      await page.fill('input[type=password]', 'bad-' + i);
      await page.click('button:has-text("เข้าใช้งาน")');
      await page.waitForTimeout(150);
    }
    await page.getByText(/หลายครั้ง|รอ 5 นาที/).waitFor({ timeout: 5000 });
    await page.context().close();
  });

  it('ตลอดทุกเทสต์: ไม่มี JavaScript error และไม่มี HTTP 5xx', () => {
    assert.deepEqual(problems, []);
  });
});
