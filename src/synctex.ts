/** Links places on the printed page with lines of the source, from the file LaTeX writes beside the PDF. */
interface Rec { page: number; file: number; line: number; /** From the page's top left corner, in PDF points. */ x: number; y: number; w: number; h: number; d: number; box: boolean }
export interface Spot { page: number; x: number; y: number; h: number; /** How wide the line of print is, from `x`. */ w?: number }
export interface Links { files: Map<number, string>; recs: Rec[] }
const UNIT = 65781.76;

/** `ours` turns a path as LaTeX wrote it into one of the paper's files, or null. */
export function readLinks(text: string, ours: (path: string) => string | null): Links {
  const files = new Map<number, string>(), recs: Rec[] = [], cut = text.indexOf("\nContent:"), head = cut < 0 ? "" : text.slice(0, cut), num = (k: string, none: number) => Number(new RegExp(`^${k}:(-?[\\d.]+)`, "m").exec(head)?.[1] ?? none);
  const k = (num("Unit", 1) * num("Magnification", 1000)) / 1000 / UNIT, dx = num("X Offset", 0) / UNIT, dy = num("Y Offset", 0) / UNIT;
  for (const m of text.matchAll(/^Input:(\d+):(.*)$/gm)) { const p = ours(m[2].trim()); if (p) files.set(Number(m[1]), p); }
  let page = 0;
  for (const m of text.slice(cut).matchAll(/^(?:\{(\d+)|([[(hvxkgr$])(\d+),(\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?)/gm)) {
    if (m[1]) { page = Number(m[1]); continue; }
    const file = Number(m[3]);
    if (m[2] === "[" || !files.has(file)) continue;
    recs.push({ page, file, line: Number(m[4]), x: Number(m[5]) * k + dx, y: Number(m[6]) * k + dy, w: Number(m[7] ?? 0) * k, h: Number(m[8] ?? 0) * k, d: Number(m[9] ?? 0) * k, box: m[2] === "(" });
  }
  return { files, recs };
}
/** The source line printed at a point. */
export function lineAt(l: Links, page: number, x: number, y: number): { path: string; line: number } | null {
  let best: Rec | null = null, near = Infinity;
  for (const r of l.recs) {
    if (r.page !== page || r.box) continue;
    // Being on the right line of print matters far more than being near along it. Text sits above its baseline.
    const up = y > r.y + 3 ? y - r.y - 3 : y < r.y - 9 ? r.y - 9 - y : 0, along = x < r.x ? r.x - x : Math.max(0, x - r.x - Math.max(0, r.w)), far = up * 12 + along;
    if (far < near) { near = far; best = r; }
  }
  return best && { path: l.files.get(best.file)!, line: best.line };
}
/** Where a source line is printed. A paragraph on one long line covers several lines of print; `along` (0 to 1) says how far into it. */
export function placeOf(l: Links, path: string, line: number, along = 0): Spot | null {
  const mine = l.recs.filter((r) => l.files.get(r.file) === path && !r.box);
  if (!mine.length) return null;
  const at = mine.reduce((a, r) => { const d = r.line >= line ? r.line - line : (line - r.line) * 1.5; return d < a.d ? { d, line: r.line } : a; }, { d: Infinity, line: 0 }).line, rows: Rec[] = [];
  for (const r of mine.filter((x) => x.line === at)) if (!rows.some((q) => q.page === r.page && Math.abs(q.y - r.y) < 5)) rows.push(r);
  rows.sort((a, b) => a.page - b.page || a.y - b.y);
  const r = rows[Math.min(rows.length - 1, Math.floor((at === line ? along : 0) * rows.length))];
  // The line of print it is on, so that only its own column is marked.
  const on = l.recs.filter((q) => q.box && q.page === r.page && Math.abs(q.y - r.y) < 3 && q.w > 50 && q.x <= r.x + 2 && q.x + q.w >= r.x - 2).sort((a, b) => b.w - a.w)[0];
  return { page: r.page, x: on?.x ?? r.x, y: r.y, h: 11, w: on?.w };
}
