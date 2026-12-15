// desktop/preload.js — คำสั่งที่หน้าโปรแกรม (public/app/app.js) เรียกใช้ได้ผ่าน window.desktop
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  info: () => ipcRenderer.invoke('info'),
  savePdf: (name, data) => ipcRenderer.invoke('savePdf', name, data),   // เก็บอัตโนมัติ (ไม่ได้ใช้แล้ว เก็บไว้ให้หน้ารุ่นเก่า)
  saveAs: (name, data) => ipcRenderer.invoke('saveAs', name, data),     // ถามที่เก็บ (จำโฟลเดอร์ล่าสุด) → { path } หรือ null
  tempPdf: (name, data) => ipcRenderer.invoke('tempPdf', name, data),   // ไฟล์ชั่วคราวไว้เปิด/พิมพ์ → { path }
  openPath: (p) => ipcRenderer.invoke('openPath', p),                   // เปิดด้วยโปรแกรมดู PDF ของเครื่อง
  printPdf: (p) => ipcRenderer.invoke('printPdf', p),                   // เปิดในหน้าต่างที่มีปุ่มพิมพ์
  showPdfFolder: () => ipcRenderer.invoke('showPdfFolder'),
});
