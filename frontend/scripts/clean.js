// ลบไฟล์ที่ build ครั้งก่อนสร้างไว้ (public/app/assets) ก่อน build ใหม่ — ไม่แตะไฟล์อื่นใน public/
import { rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/app/assets');
rmSync(dir, { recursive: true, force: true });
console.log('ล้าง', dir);
