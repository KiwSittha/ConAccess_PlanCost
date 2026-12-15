// vite.config.js — หน้าจอ PlanCost (React + Tailwind)
// npm run build → เขียนลง ../public:
//   public/app/index.html    หน้าโปรแกรม
//   public/login.html        หน้าเข้าสู่ระบบ
//   public/app/assets/*      JS/CSS (เปิดได้โดยไม่ต้องใส่รหัส เพราะหน้าเข้าสู่ระบบต้องใช้ — ไม่มีข้อมูลลับ)
// ไฟล์อื่นใน public/ (ฟอนต์, plancost.mapping.js, logo) ไม่ถูกแตะ
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

const api = process.env.PLANCOST_API || 'http://localhost:8000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: '/',
  build: {
    outDir: resolve(__dirname, '../public'),
    emptyOutDir: false,               // public/ มีไฟล์อื่นอยู่ด้วย — scripts/clean.js ลบเฉพาะของที่ build ครั้งก่อนสร้าง
    assetsDir: 'app/assets',
    rollupOptions: {
      input: { app: resolve(__dirname, 'app/index.html'), login: resolve(__dirname, 'login.html') },
    },
  },
  // npm run dev: เปิด http://localhost:5173/app/ โดยใช้ API จริงที่ PLANCOST_API (ค่าเริ่มต้น localhost:8000)
  server: {
    proxy: {
      '/api': api,
      '/plancost.mapping.js': api,
      '/logo.jpeg': api,
      '/app/fonts': api,
    },
  },
});
