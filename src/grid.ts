/** A simple LaTeX table as rows and cells. Every change is a small edit to the source; the rest stays as written. */
import { closeBrace, type Span } from "./parse";

export interface Row { cells: Span[]; /** After the closing \\, or after the last cell if there is none. */ end: number; closed: boolean }
export interface Grid { cols: (Span & { al: string })[]; rows: Row[]; /** A rule under the first row. */ head: boolean; indent: string }

const LEAD = /^(?:\s+|\\(?:toprule|midrule|bottomrule|hline|addlinespace|centering)\b(?:\[[^\]]*\])?|\\(?:cmidrule|cline)(?:\([^)]*\))?\{[^}]*\}|\\label\{[^}]*\})+/;

/** Null for tables this can't show faithfully: merged cells, comments, tables inside tables. */
export function readGrid(s: string): Grid | null {
  const all = [...s.matchAll(/\\begin\{(tabular[*x]?|longtable)\}/g)], m = all[0];
  if (all.length !== 1) return null;
  const stop = s.indexOf(`\\end{${m[1]}}`, m.index);
  let i = m.index + m[0].length;
  if (s[i] === "[") i = closeBrace(s, i, s.length, "[", "]");
  if (/[*x]$/.test(m[1])) i = closeBrace(s, i);
  const b = i > 0 ? closeBrace(s, i) : -1;
  if (b < 0 || stop < b) return null;
  const inner = s.slice(b, stop);
  if (/\\(multicolumn|multirow|begin|verb|endhead|endfoot|endfirsthead|tabularnewline)\b|(?<!\\)%/.test(inner)) return null;
  const cols: Grid["cols"] = [];
  for (let j = i + 1; j < b - 1; ) {
    const c = s[j], from = j++;
    if (/[\s|]/.test(c)) continue;
    if (c === "*") return null;
    if (s[j] === "[") j = closeBrace(s, j, b, "[", "]");
    if (/[@!><pmb]/.test(c)) { while (s[j] === " ") j++; j = closeBrace(s, j, b); }
    if (j < 1) return null;
    if (!/[@!><]/.test(c)) cols.push({ from, to: j, al: c });
  }
  const rows: Row[] = [];
  let depth = 0, maths = false, head = false, a = b, cells: Span[] = [];
  const trim = (f: number, t: number): Span => { const x = s.slice(f, t); if (!x.trim()) { const p = t - (x.length > 1 && x.endsWith(" ") ? 1 : 0); return { from: p, to: p }; } return { from: f + x.search(/\S/), to: f + x.trimEnd().length }; };
  const lead = (p: number) => {
    const r = LEAD.exec(s.slice(p, stop))?.[0] ?? "";
    if (/\\(midrule|hline)/.test(r) && rows.length === 1) head = true;
    return /\\/.test(r) ? p + r.trimEnd().length : p;
  };
  a = lead(b);
  for (let j = a; j <= stop; j++) {
    if (j === stop || (!depth && !maths && s.startsWith("\\\\", j))) {
      const closed = j < stop, last = trim(a, j);
      if (closed || cells.length || last.from < last.to) rows.push({ cells: [...cells, last], end: closed ? j + 2 : last.to, closed });
      cells = [];
      if (!closed) break;
      const gap = /^\s*\[[^\]]*\]/.exec(s.slice(j + 2, stop));
      if (gap) rows[rows.length - 1].end += gap[0].length;
      a = lead(rows[rows.length - 1].end); j = a - 1;
    } else if (s[j] === "\\") j++;
    else if (s[j] === "$") maths = !maths;
    else if (s[j] === "{") depth++;
    else if (s[j] === "}") depth--;
    else if (s[j] === "&" && !depth && !maths) { cells.push(trim(a, j)); a = j + 1; }
  }
  if (!rows.length || !cols.length || rows.some((r) => r.cells.length > cols.length)) return null;
  const line = s.lastIndexOf("\n", rows[0].cells[0].from) + 1;
  return { cols, rows, head, indent: /^[ \t]*/.exec(s.slice(line))![0] };
}

const cut = (s: string, from: number, to: number, ins = "") => s.slice(0, from) + ins + s.slice(to);

export function setCell(s: string, r: number, c: number, text: string): string {
  const row = readGrid(s)?.rows[r], x = row?.cells[c];
  if (!x) return s;
  return cut(s, x.from, x.to, x.from === x.to && s[x.to] !== " " && text ? `${text} ` : text);
}
/** A new empty row under row `r`. */
export function addRow(s: string, r: number): string {
  const g = readGrid(s);
  if (!g) return s;
  const row = g.rows[r], next = g.rows[r + 1], blank = `${Array(g.cols.length).fill("").join(" & ")} \\\\`;
  if (!r && g.head && next) return cut(s, next.cells[0].from, next.cells[0].from, `${blank}\n${g.indent}`);
  return cut(s, row.end, row.end, `${row.closed ? "" : " \\\\"}\n${g.indent}${blank}`);
}
export function dropRow(s: string, r: number): string {
  const g = readGrid(s);
  if (!g || g.rows.length < 2) return s;
  const from = g.rows[r].cells[0].from, line = s.lastIndexOf("\n", from - 1), end = g.rows[r].end;
  return !s.slice(line + 1, from).trim() && line >= 0 ? cut(s, line, end + /^[ \t]*/.exec(s.slice(end))![0].length) : cut(s, from, end);
}
/** A new empty column after column `c`. */
export function addCol(s: string, c: number): string {
  const g = readGrid(s);
  if (!g) return s;
  for (const r of [...g.rows].reverse()) if (r.cells[c]) s = cut(s, r.cells[c].to, r.cells[c].to, " &");
  return cut(s, g.cols[c].to, g.cols[c].to, /[lcr]/.test(g.cols[c].al) ? g.cols[c].al : "l");
}
export function dropCol(s: string, c: number): string {
  const g = readGrid(s);
  if (!g || g.cols.length < 2) return s;
  for (const { cells: x } of [...g.rows].reverse()) if (x[c]) s = c ? cut(s, x[c - 1].to, x[c].to - (x[c].from === x[c].to && s[x[c].to - 1] === " " && s[x[c].to] !== " " ? 1 : 0)) : x[1] ? cut(s, x[0].from, x[1].from) : s;
  return cut(s, g.cols[c].from, g.cols[c].to);
}
export function align(s: string, c: number, al: "l" | "c" | "r"): string {
  const x = readGrid(s)?.cols[c];
  return x && /^[lcr]$/.test(x.al) ? cut(s, x.from, x.to, al) : s;
}
/** Fills cells from (r, c) with rows copied from a spreadsheet, growing the table to fit. */
export function fill(s: string, r: number, c: number, data: string[][]): string {
  const wide = c + Math.max(...data.map((x) => x.length));
  for (let g = readGrid(s); g && g.cols.length < wide; g = readGrid(s)) s = addCol(s, g.cols.length - 1);
  data.forEach((row, i) => {
    const g = readGrid(s);
    if (g && r + i >= g.rows.length) s = addRow(s, g.rows.length - 1);
    row.forEach((t, j) => { s = setCell(s, r + i, c + j, t); });
  });
  return s;
}
/** Gives every row all its cells, so that nothing is lost when they move. */
function pad(s: string): string {
  const g = readGrid(s);
  if (!g) return s;
  for (const r of [...g.rows].reverse()) { const n = g.cols.length - r.cells.length, to = r.cells.at(-1)!.to; if (n > 0) s = cut(s, to, to, " &".repeat(n) + (s[to] === " " ? "" : " ")); }
  return s;
}
const read = (s: string): string[][] => readGrid(s)?.rows.map((r) => r.cells.map((c) => s.slice(c.from, c.to))) ?? [];
const shift = <T>(x: T[], from: number, to: number): T[] => { const y = [...x]; y.splice(to, 0, ...y.splice(from, 1)); return y; };
function rewrite(s: string, want: string[][]): string {
  const have = read(s);
  want.forEach((r, i) => r.forEach((t, j) => { if (have[i]?.[j] !== t) s = setCell(s, i, j, t); }));
  return s;
}
/** Moves what is in the rows; the rules between them stay where they are. */
export function moveRow(s: string, from: number, to: number): string { s = pad(s); return rewrite(s, shift(read(s), from, to)); }
export function moveCol(s: string, from: number, to: number): string {
  s = pad(s);
  const g = readGrid(s);
  if (!g) return s;
  const specs = shift(g.cols.map((c) => s.slice(c.from, c.to)), from, to), want = read(s).map((r) => shift(r, from, to));
  s = rewrite(s, want);
  for (let i = g.cols.length - 1; i >= 0; i--) s = cut(s, g.cols[i].from, g.cols[i].to, specs[i]);
  return s;
}
export function rowAbove(s: string, r: number): string {
  if (r) return addRow(s, r - 1);
  const g = readGrid(s);
  return g ? cut(s, g.rows[0].cells[0].from, g.rows[0].cells[0].from, `${Array(g.cols.length).fill("").join(" & ")} \\\\\n${g.indent}`) : s;
}
export const colLeft = (s: string, c: number): string => { const n = readGrid(s)?.cols.length ?? 0, t = addCol(s, c); return n ? moveCol(t, c + 1, c) : s; };
/** A line under the first row, which makes it a heading. */
export function setHead(s: string, on: boolean): string {
  const g = readGrid(s);
  if (!g || g.head === on || g.rows.length < 2) return s;
  const end = g.rows[0].end;
  if (on) return cut(s, end, end, `\n${g.indent}\\${/\\hline/.test(s) && !/\\toprule/.test(s) ? "hline" : "midrule"}`);
  const m = /\s*\\(midrule|hline)\b(\[[^\]]*\])?/.exec(s.slice(end));
  return m ? cut(s, end + m.index, end + m.index + m[0].length) : s;
}
export function clear(s: string, a: { r: number; c: number }, b: { r: number; c: number }): string {
  for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) s = setCell(s, r, c, "");
  return s;
}
/** A new table holding these cells. */
export function tableOf(data: string[][], al: string[]): string {
  let s = fill(blankTable(Math.max(2, data.length), data[0].length), 0, 0, data);
  al.forEach((a, c) => { s = align(s, c, a as "l"); });
  return s;
}
export function blankTable(rows: number, cols: number): string {
  const line = `    ${Array(cols).fill("").join(" & ")} \\\\`;
  return `\\begin{table}\n  \\centering\n  \\caption{}\n  \\begin{tabular}{${"l".repeat(cols)}}\n    \\toprule\n${line}\n    \\midrule\n${Array(Math.max(1, rows - 1)).fill(line).join("\n")}\n    \\bottomrule\n  \\end{tabular}\n\\end{table}`;
}

/** Any table, for showing: merged cells too. `head` marks the rows above the first rule. */
export interface Table { rows: { head: boolean; /** A rule above it, other than the first. */ rule: boolean; cells: (Span & { wide: number; tall: number; al: "l" | "c" | "r" })[] }[] }
export function readTable(src: string): Table | null {
  const m = /\\begin\{(tabular[*x]?|longtable)\}/.exec(src);
  if (!m) return null;
  const e = src.indexOf(`\\end{${m[1]}}`, m.index);
  let i = m.index + m[0].length;
  if (src[i] === "[") i = closeBrace(src, i, src.length, "[", "]");
  if (/[*x]$/.test(m[1])) i = closeBrace(src, i);
  const b = closeBrace(src, i);
  if (e < 0 || b < 0 || b > e) return null;
  const cols = src.slice(i + 1, b - 1).replace(/\*\{(\d+)\}\{([^{}]*)\}/g, (_, n, c) => c.repeat(Number(n))).replace(/S(\[[^\]]*\])?/g, "r").replace(/[@!><]\{[^}]*\}/g, "").replace(/[pmb]\{[^}]*\}|X/g, "l").replace(/[^lcr]/g, "");
  // Comments are blanked, so that every place stays where it is.
  const s = src.slice(0, e).replace(/(?<!\\)%.*/g, (x) => " ".repeat(x.length)), rows: Table["rows"] = [];
  const RULES = /^(?:\s+|\[[^\]]*\]|\\(?:toprule|midrule|bottomrule|hline|addlinespace|centering|endhead|endfoot|endfirsthead|endlastfoot)\b(?:\[[^\]]*\])?|\\(?:cmidrule|cline)(?:\([^)]*\))?\{[^}]*\}|\\label\{[^}]*\}|\\caption\*?(?:\[[^\]]*\])?\{(?:[^{}]|\{[^{}]*\})*\}(?:\\label\{[^}]*\})?)+/;
  const split = (a: number, z: number, sep: string): Span[] => {
    const out: Span[] = [];
    let deep = 0;
    for (let j = a; j < z; j++) {
      if (!deep && s.startsWith(sep, j)) { out.push({ from: a, to: j }); j += sep.length - 1; a = j + 1; }
      else if (s[j] === "\\") j++; else if (s[j] === "{") deep++; else if (s[j] === "}") deep--;
    }
    return [...out, { from: a, to: z }];
  };
  let headed = false;
  for (const r of split(b, e, "\\\\")) {
    const lead = RULES.exec(s.slice(r.from, r.to))?.[0] ?? "", rule = /\\(midrule|hline)\b/.test(lead);
    if (rule && rows.length && !headed) { headed = true; for (const x of rows) x.head = true; }
    const from = r.from + lead.length;
    if (!s.slice(from, r.to).trim()) continue;
    const cells: Table["rows"][number]["cells"] = [];
    let c = 0;
    for (const x of split(from, r.to, "&")) {
      let a = x.from, z = x.to, wide = 1, tall = 1, al = cols[c] ?? "l";
      for (let k = 0; k < 2; k++) {
        const t = s.slice(a, z), mc = /^\s*\\multicolumn\{(\d+)\}\{((?:[^{}]|\{[^{}]*\})*)\}\s*(?=\{)/.exec(t), mr = /^\s*\\multirow(?:\[[^\]]*\])?\{(-?\d+)\}(?:\[[^\]]*\])?\{[^}]*\}(?:\[[^\]]*\])?\s*(?=\{)/.exec(t), w = mc ?? mr;
        if (!w) break;
        if (mc) { wide = Number(mc[1]); al = mc[2].replace(/[@!><]\{[^}]*\}/g, "").replace(/[^lcr]/g, "")[0] ?? "l"; } else tall = Math.max(1, Number(mr![1]));
        const close = closeBrace(s, a + w[0].length, z);
        if (close < 0) break;
        a += w[0].length + 1; z = close - 1;
      }
      const t = s.slice(a, z), n = t.search(/\S/);
      cells.push({ from: n < 0 ? a : a + n, to: n < 0 ? a : a + t.trimEnd().length, wide, tall, al: al as "l" });
      c += wide;
    }
    rows.push({ head: false, rule: rule && rows.length > 0, cells });
  }
  return rows.length ? { rows } : null;
}
