/** 资源数字的紧凑显示：999 → 999，12345 → 1.2万，123456789 → 1.2亿 */
export function formatNum(n: number): string {
  const v = Math.floor(n);
  const a = Math.abs(v);
  if (a < 10_000) return String(v);
  if (a < 100_000_000) return trim(v / 10_000) + '万';
  return trim(v / 100_000_000) + '亿';
}

function trim(x: number) {
  const s = Math.abs(x) >= 100 ? Math.floor(x).toString() : (Math.floor(x * 10) / 10).toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

/** 时间戳 → 2026-12-21 14:05 */
export function formatDateTime(ms: number): string {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 导出文件名：project-kingdom-20261221-1405.json */
export function exportFileName(ms: number): string {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, '0');
  return `project-kingdom-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

/** 领主名称校验：1–12 个字符，去掉首尾空白和控制字符 */
export function sanitizeName(raw: string): string | null {
  const s = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (s.length < 1 || [...s].length > 12) return null;
  return s;
}
