export function quoteCli(val) {
  const s = String(val || "").trim();
  if (!s) return '""';
  return /[\s"'\\]/.test(s) ? '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"' : s;
}
