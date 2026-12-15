// sql.js — แปลง ? ในคำสั่ง SQL เป็นค่าจริงแบบปลอดภัย (แยกออกมาจาก db.js เพื่อให้ทดสอบได้โดยไม่ต้องต่อฐานข้อมูล)
//
// driver ของ Access ไม่รองรับการส่งค่าผ่าน ? ของแพ็กเกจ odbc (error IM001)
// จึงแปลงค่าเป็นข้อความ SQL เอง โดย escape ให้ปลอดภัยจาก SQL injection

function toSqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`ค่าตัวเลขไม่ถูกต้อง: ${value}`);
    return String(value);
  }
  if (typeof value === 'boolean') return value ? '-1' : '0'; // Access: True = -1
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) throw new Error('วันที่ไม่ถูกต้อง');
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `#${p(value.getFullYear(), 4)}-${p(value.getMonth() + 1)}-${p(value.getDate())} ` +
      `${p(value.getHours())}:${p(value.getMinutes())}:${p(value.getSeconds())}#`;
  }
  // ข้อความ: ครอบด้วย ' และเปลี่ยน ' ข้างในเป็น '' ตามกฎของ Access
  return `'${String(value).replace(/'/g, "''")}'`;
}

// แทน ? ทีละตัวด้วยค่าใน params — ? ที่อยู่ใน '...' "..." หรือ [...] ของตัวคำสั่งเองจะไม่ถูกแทน
function formatSql(sql, params = []) {
  let i = 0;
  let out = '';
  let inQuote = null;
  for (const ch of sql) {
    if (inQuote) {
      if (ch === inQuote) inQuote = null;
      out += ch;
    } else if (ch === "'" || ch === '"') {
      inQuote = ch;
      out += ch;
    } else if (ch === '[') {
      inQuote = ']';
      out += ch;
    } else if (ch === '?') {
      if (i >= params.length) throw new Error('จำนวน ? มากกว่าจำนวนค่าที่ส่งมา');
      out += toSqlLiteral(params[i++]);
    } else {
      out += ch;
    }
  }
  if (i !== params.length) throw new Error('จำนวนค่าที่ส่งมามากกว่าจำนวน ?');
  return out;
}

module.exports = { toSqlLiteral, formatSql };
