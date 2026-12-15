// tools/users.js — จัดการผู้ใช้รายคนของ PlanCost
//
//   node tools/users.js                 เมนู (ใช้ผ่าน server\users.bat)
//   node tools/users.js list
//   node tools/users.js add <ชื่อ>        (ถามรหัสผ่าน)
//   node tools/users.js passwd <ชื่อ>     เปลี่ยนรหัส
//   node tools/users.js disable <ชื่อ>    ปิดสิทธิ์ชั่วคราว
//   node tools/users.js enable <ชื่อ>
//   node tools/users.js remove <ชื่อ>
//
// มีผลทันที ไม่ต้องเปิด API ใหม่ · เปลี่ยนรหัส/ปิดสิทธิ์ = คนนั้นต้องเข้าใหม่ทุกเครื่อง

const readline = require('node:readline');
const users = require('../users');

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => { rl.close(); r(a.trim()); }));
}
// พิมพ์รหัสโดยไม่แสดงบนจอ
function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) rl.output.write(s); else if (s === '\r\n' || s === '\n') rl.output.write(s); };
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}
async function askNewPassword() {
  for (;;) {
    const a = await askHidden('  รหัสผ่าน (อย่างน้อย 6 ตัว): ');
    if (a.length < 6) { console.log('  สั้นเกินไป'); continue; }
    const b = await askHidden('  พิมพ์อีกครั้ง: ');
    if (a !== b) { console.log('  สองครั้งไม่ตรงกัน'); continue; }
    return a;
  }
}
function show() {
  const list = users.list();
  if (!list.length) { console.log('  (ยังไม่มีผู้ใช้)'); return; }
  for (const u of list) console.log(`  ${u.disabled ? '✘' : '✔'} ${u.name.padEnd(20)} ${u.disabled ? 'ปิดสิทธิ์' : 'ใช้งานได้'}   สร้าง ${String(u.created || '').slice(0, 10)}`);
}

async function run(cmd, name) {
  switch (cmd) {
    case 'list': show(); return;
    case 'add': users.add(name, await askNewPassword()); console.log(`  ✔ เพิ่ม ${name} แล้ว`); return;
    case 'passwd': if (!users.list().some((u) => u.name.toLowerCase() === name.toLowerCase())) throw new Error(`ไม่มีผู้ใช้ ${name}`);
      users.setPassword(name, await askNewPassword()); console.log(`  ✔ เปลี่ยนรหัส ${name} แล้ว (ต้องเข้าใหม่ทุกเครื่อง)`); return;
    case 'disable': users.setDisabled(name, true); console.log(`  ✔ ปิดสิทธิ์ ${name} แล้ว`); return;
    case 'enable': users.setDisabled(name, false); console.log(`  ✔ เปิดสิทธิ์ ${name} แล้ว`); return;
    case 'remove': users.remove(name); console.log(`  ✔ ลบ ${name} แล้ว`); return;
    default: throw new Error(`ไม่รู้จักคำสั่ง ${cmd}`);
  }
}

async function menu() {
  for (;;) {
    console.log('\n=== ผู้ใช้ PlanCost ===');
    show();
    console.log('\n  1) เพิ่มผู้ใช้   2) เปลี่ยนรหัส   3) ปิดสิทธิ์   4) เปิดสิทธิ์   5) ลบผู้ใช้   0) ออก');
    const c = await ask('เลือก: ');
    if (c === '0' || c === '') return;
    const cmd = { 1: 'add', 2: 'passwd', 3: 'disable', 4: 'enable', 5: 'remove' }[c];
    if (!cmd) continue;
    const name = await ask('  ชื่อผู้ใช้: ');
    if (!name) continue;
    if (cmd === 'remove' && (await ask(`  ลบ ${name} จริงไหม (y/n): `)).toLowerCase() !== 'y') continue;
    try { await run(cmd, name); } catch (err) { console.log(`  ✘ ${err.message}`); }
  }
}

(async () => {
  const [cmd, name] = process.argv.slice(2);
  try {
    if (!cmd) await menu();
    else { if (cmd !== 'list' && !name) throw new Error('ต้องระบุชื่อผู้ใช้'); await run(cmd, name); }
  } catch (err) { console.error(`✘ ${err.message}`); process.exitCode = 1; }
})();
