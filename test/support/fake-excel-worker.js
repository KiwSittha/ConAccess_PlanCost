// test/support/fake-excel-worker.js — จำลอง excel/excel-worker.ps1 (โปรโตคอลบรรทัด stdin/stdout) ไว้เทสต์ excel/warm.js
// ใช้กับ PLANCOST_WORKER_CMD='["node","test/support/fake-excel-worker.js"]'
// FAKE_WORKER_DIE_ON=<n> = ปิดตัวเองตอนได้งานที่ n (จำลอง Excel ถูกปิด)
const fs = require('node:fs');
const readline = require('node:readline');
let n = 0;
const dieOn = Number(process.env.FAKE_WORKER_DIE_ON) || 0;
const say = (s) => process.stdout.write(s + '\n');
setTimeout(() => say('READY 4242'), 30);
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  line = line.trim();
  if (line === 'quit') process.exit(0);
  if (!line) return;
  n++;
  if (n === dieOn) { process.stderr.write('Excel หายไป'); process.exit(3); }
  const delay = Number(process.env.FAKE_WORKER_DELAY_MS) || 0;
  if (delay) { const until = Date.now() + delay; while (Date.now() < until) { /* จำลอง Excel ทำงาน */ } }
  const cfg = JSON.parse(fs.readFileSync(line, 'utf8'));
  fs.writeFileSync(cfg.output, `%PDF-1.4\n% warm ${n} writes=${cfg.writes.length}\n%%EOF\n`);
  fs.writeFileSync(cfg.result, JSON.stringify({ ok: true, warnings: [], timings: { excelStart: 0, open: 0, write: 1, calc: 1, check: 1, export: 1 }, warm: true }));
  say('DONE');
  setTimeout(() => say('READY 4242'), 20);
});
rl.on('close', () => process.exit(0));
