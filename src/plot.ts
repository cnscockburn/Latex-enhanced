/** Reads the simple, common part of a pgfplots axis, and edits single options in it. */
import { closeBrace, type Span } from "./parse";

/** `body` is the formula or coordinates; `legend` the words of its name; `end` the end of the whole \\addplot. */
export interface Series { body: Span; legend: Span | null; from: number; end: number; coords: boolean; marks: boolean; domain: string; points: [number, number][]; dashed: boolean; hidden: boolean; name: string; opts: Span | null; at: number }
export type Side = "x" | "y";
/** One axis as it is written: its ends and the step between its numbers, blank where they fit the data. */
export interface Scale { min: string; max: string; step: string; log: boolean; /** The numbers to print, if they are listed one by one. */ list: number[] | null }
export interface Plot {
  axis: Span;
  opts: Span | null;
  xmin: number; xmax: number; ymin: number; ymax: number;
  dataMin: number; dataMax: number;
  /** What the figure says about each axis itself. The rest is worked out from the data. */ set: Record<Side, Scale>;
  grid: boolean;
  xlabel: string; ylabel: string;
  series: Series[];
}

/** Evaluates a pgfplots formula in x (degrees for trigonometry), or returns null if it is not simple arithmetic. */
export function formula(src: string): ((x: number) => number) | null {
  const t = src.match(/\d*\.?\d+(?:e[-+]?\d+)?|[a-z]+|\*\*|[-+*/^(),]|\S/gi) ?? [];
  const FN: Record<string, (v: number) => number> = {
    sin: (v) => Math.sin((v * Math.PI) / 180), cos: (v) => Math.cos((v * Math.PI) / 180), tan: (v) => Math.tan((v * Math.PI) / 180),
    exp: Math.exp, ln: Math.log, sqrt: Math.sqrt, abs: Math.abs, deg: (v) => (v * 180) / Math.PI, rad: (v) => (v * Math.PI) / 180,
  };
  type F = (x: number) => number;
  let i = 0;
  const fail = (): never => { throw new Error("unsupported"); };
  const sum = (): F => {
    let a = product();
    while (t[i] === "+" || t[i] === "-") { const op = t[i++], l = a, r = product(); a = op === "+" ? (x) => l(x) + r(x) : (x) => l(x) - r(x); }
    return a;
  };
  const product = (): F => {
    let a = unary();
    while (t[i] === "*" || t[i] === "/") { const op = t[i++], l = a, r = unary(); a = op === "*" ? (x) => l(x) * r(x) : (x) => l(x) / r(x); }
    return a;
  };
  const unary = (): F => { if (t[i] === "-") { i++; const v = unary(); return (x) => -v(x); } return power(); };
  const power = (): F => { const b = atom(); if (t[i] === "^") { i++; const e = unary(); return (x) => b(x) ** e(x); } return b; };
  const atom = (): F => {
    const k = t[i++];
    if (k === undefined) return fail();
    if (/^[\d.]/.test(k)) { const v = Number(k); return Number.isFinite(v) ? () => v : fail(); }
    if (k === "(") { const v = sum(); if (t[i++] !== ")") fail(); return v; }
    if (k === "x") return (x) => x;
    if (k === "pi") return () => Math.PI;
    if (Object.hasOwn(FN, k) && t[i] === "(") { i++; const v = sum(); if (t[i++] !== ")") fail(); return (x) => FN[k](v(x)); }
    return fail();
  };
  try { const f = sum(); return i === t.length ? f : null; } catch { return null; }
}

interface Opt { key: string; value: string; from: number; to: number; vFrom: number; vTo: number }
function options(s: string, span: Span | null): Opt[] {
  if (!span) return [];
  const out: Opt[] = [];
  let depth = 0, a = span.from;
  for (let i = span.from; i <= span.to; i++) {
    const c = s[i];
    if (i < span.to && (c === "{" || c === "[")) depth++;
    else if (i < span.to && (c === "}" || c === "]")) depth--;
    else if (i === span.to || (c === "," && !depth)) {
      const raw = s.slice(a, i), eq = raw.indexOf("="), k = (eq < 0 ? raw : raw.slice(0, eq)).trim();
      if (k) {
        const from = a + raw.search(/\S/), to = a + raw.trimEnd().length;
        const vFrom = eq < 0 ? to : a + eq + 1 + (raw.slice(eq + 1).length - raw.slice(eq + 1).trimStart().length);
        out.push({ key: k, value: s.slice(vFrom, to), from, to, vFrom, vTo: to });
      }
      a = i + 1;
    }
  }
  return out;
}

const strip = (v: string) => v.replace(/^\{([\s\S]*)\}$/, "$1");

/** Null when the figure holds no axis, or one that uses something not understood here. */
export function readPlot(s: string): Plot | null {
  const m = /\\begin\{axis\}/.exec(s), e = s.indexOf("\\end{axis}");
  if (!m || e < 0) return null;
  let i = m.index + m[0].length, opts: Span | null = null;
  if (s[i] === "[") { const n = closeBrace(s, i, e, "[", "]"); if (n < 0) return null; opts = { from: i + 1, to: n - 1 }; i = n; }
  const o = options(s, opts), get = (k: string) => o.find((x) => x.key === k)?.value;
  const num = (k: string) => { const v = get(k); return v === undefined || v === "" || !Number.isFinite(Number(v)) ? undefined : Number(v); };
  const scale = (k: Side): Scale => { const say = (x: string) => { const v = num(x); return v === undefined ? "" : String(get(x)); }, list = /^\{?((?:\s*-?[\d.]+\s*,)*\s*-?[\d.]+)\s*\}?$/.exec(get(`${k}tick`) ?? ""); return { min: say(`${k}min`), max: say(`${k}max`), step: Number(get(`${k}tick distance`)) > 0 ? get(`${k}tick distance`)! : "", log: get(`${k}mode`) === "log", list: list ? list[1].split(",").map(Number) : null }; }, set = { x: scale("x"), y: scale("y") };
  const series: Series[] = [];
  const re = /(?<!\\)%.*|\\addplot\+?|\\addlegendentry(?=\{)/g;
  re.lastIndex = i;
  for (let a = re.exec(s); a && a.index < e; a = re.exec(s)) {
    let j = a.index + a[0].length;
    if (a[0][0] === "%") continue;
    if (a[0] === "\\addlegendentry") { const n = closeBrace(s, j, e); if (n > 0 && series.length) { const q = series[series.length - 1]; q.name = s.slice(j + 1, n - 1); q.legend = { from: j + 1, to: n - 1 }; } continue; }
    const at = j;
    let po: Span | null = null;
    if (s[j] === "[") { const n = closeBrace(s, j, e, "[", "]"); if (n < 0) return null; po = { from: j + 1, to: n - 1 }; j = n; }
    const list = options(s, po), rest = s.slice(j, e);
    const lead = /^\s*(coordinates\s*)?(?=\{)/.exec(rest);
    if (!lead) return null;
    const b = closeBrace(s, j + lead[0].length, e);
    if (b < 0) return null;
    const body = s.slice(j + lead[0].length + 1, b - 1);
    let points: [number, number][];
    if (lead[1]) points = [...body.matchAll(/\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)/g)].map((p) => [Number(p[1]), Number(p[2])]);
    else {
      const f = formula(body), dom = /^(-?[\d.]+):(-?[\d.]+)$/.exec(list.find((x) => x.key === "domain")?.value ?? get("domain") ?? "-5:5");
      if (!f || !dom) return null;
      const lo = Number(dom[1]), hi = Number(dom[2]);
      points = Array.from({ length: 81 }, (_, k) => lo + ((hi - lo) * k) / 80).map((x) => [x, f(x)]);
    }
    // Nothing at zero or below has a place on a logarithmic scale.
    points = points.filter((p) => p.every(Number.isFinite) && !(set.x.log && p[0] <= 0) && !(set.y.log && p[1] <= 0));
    if (!points.length) return null;
    const semi = /^\s*;/.exec(s.slice(b, e));
    series.push({ body: { from: j + lead[0].length + 1, to: b - 1 }, legend: null, from: a.index, end: b + (semi?.[0].length ?? 0), coords: !!lead[1], marks: list.some((x) => x.key === "only marks"), domain: list.find((x) => x.key === "domain")?.value ?? get("domain") ?? "-5:5", points, dashed: list.some((x) => /dash|dotted/.test(x.key)), hidden: list.some((x) => x.key === "draw" && x.value === "none"), name: "", opts: po, at });
    re.lastIndex = b;
  }
  if (!series.length) return null;
  const xs = series.flatMap((q) => q.points.map((p) => p[0]));
  const dataMin = Math.min(...xs), dataMax = Math.max(...xs), low = (v: number | undefined, log: boolean) => (log && v !== undefined && v <= 0 ? undefined : v), xmin = low(num("xmin"), set.x.log) ?? dataMin, xmax = num("xmax") ?? dataMax;
  const ys = series.filter((q) => !q.hidden).flatMap((q) => q.points.filter((p) => p[0] >= xmin - 1e-9 && p[0] <= xmax + 1e-9).map((p) => p[1]));
  let ymin = low(num("ymin"), set.y.log) ?? Math.min(...ys, Infinity), ymax = num("ymax") ?? Math.max(...ys, -Infinity);
  if (!Number.isFinite(ymin) || !Number.isFinite(ymax)) { ymin = 0; ymax = 1; }
  if (ymax <= ymin) ymax = ymin + 1;
  if (set.y.log && ymin <= 0) ymin = ymax / 1000;
  const g = get("grid") ?? (o.some((x) => x.key === "grid") ? "major" : "none");
  return { axis: { from: m.index, to: e + 10 }, opts, xmin, xmax: xmax > xmin ? xmax : xmin + 1, ymin, ymax, dataMin, dataMax, set, grid: g !== "none",
    xlabel: strip(get("xlabel") ?? ""), ylabel: strip(get("ylabel") ?? ""), series };
}

export interface Change { from: number; to: number; insert: string }

/** The smallest edit that sets one option, or removes it when `value` is null. An empty value sets a plain switch. */
export function setOption(s: string, opts: Span | null, at: number, key: string, value: string | null): Change | null {
  const pair = value ? `${key}=${value}` : key;
  if (!opts) return value === null ? null : { from: at, to: at, insert: `[${pair}]` };
  const list = options(s, opts), k = list.findIndex((x) => x.key === key);
  if (k >= 0) {
    const x = list[k];
    if (value !== null) return x.vFrom === x.vTo && !s.slice(x.from, x.to).includes("=") ? { from: x.to, to: x.to, insert: `=${value}` } : { from: x.vFrom, to: x.vTo, insert: value };
    return k + 1 < list.length ? { from: x.from, to: list[k + 1].from, insert: "" } : { from: k ? list[k - 1].to : x.from, to: x.to, insert: "" };
  }
  if (value === null) return null;
  if (!list.length) return { from: opts.from, to: opts.from, insert: pair };
  return { from: list[0].from, to: list[0].from, insert: `${pair}, ` };
}

export function ticks(lo: number, hi: number, want = 5): number[] {
  const raw = (hi - lo) / want, mag = 10 ** Math.floor(Math.log10(raw)), r = raw / mag;
  const degree = hi - lo >= 60 && hi - lo <= 360 ? [15, 30, 45, 60].find((t) => t >= raw * 0.8) : undefined;
  const step = degree ?? (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

/** The numbers along one axis: the ones asked for, or a readable few. */
export function marks(lo: number, hi: number, s: Scale): number[] {
  if (s.list) return s.list.filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9);
  if (s.log) {
    const out: number[] = [], a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi));
    for (const by of [[1], [1, 2, 5]]) { out.length = 0; for (let e = a; e <= b; e++) for (const m of by) { const v = Number((m * 10 ** e).toPrecision(12)); if (v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9)) out.push(v); } if (out.length > 1) break; }
    const every = Math.ceil(out.length / 8); return out.filter((_, i) => i % every === 0);
  }
  const step = Number(s.step);
  if (!(step > 0) || (hi - lo) / step > 60) return ticks(lo, hi);
  const out: number[] = [];
  for (let k = Math.ceil(lo / step - 1e-9); k * step <= hi + step * 1e-9; k++) out.push(Number((k * step).toPrecision(12)));
  return out;
}

// --- editing whole series: each takes the figure's source and gives it back changed ---
const put = (s: string, c: Change | null) => (c ? s.slice(0, c.from) + c.insert + s.slice(c.to) : s);
export const axisOption = (s: string, key: string, value: string | null) => { const p = readPlot(s); return p ? put(s, setOption(s, p.opts, p.axis.from + "\\begin{axis}".length, key, value)) : s; };
export const seriesOption = (s: string, k: number, key: string, value: string | null) => { const q = readPlot(s)?.series[k]; return q ? put(s, setOption(s, q.opts, q.at, key, value)) : s; };
export const setBody = (s: string, k: number, text: string) => { const q = readPlot(s)?.series[k]; return q ? put(s, { ...q.body, insert: text }) : s; };
/** One pair of numbers per line, however they are separated. Unfinished lines are left out. */
export const readPairs = (t: string): [string, string][] => t.split("\n").flatMap((l) => { const n = l.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi); return n && n.length >= 2 ? [[n[0], n[1]] as [string, string]] : []; });
export const pairsOf = (s: string, q: Series) => [...s.slice(q.body.from, q.body.to).matchAll(/\(\s*([-+\d.e]+)\s*,\s*([-+\d.e]+)\s*\)/g)].map((m) => ({ x: m[1], y: m[2], from: q.body.from + m.index, to: q.body.from + m.index + m[0].length }));
/** Rewrites only the points that differ. */
export function setPairs(s: string, k: number, want: [string, string][]): string {
  const q = readPlot(s)?.series[k];
  if (!q || !want.length) return s;
  const have = pairsOf(s, q), same = (i: number, j: number) => have[i].x === want[j][0] && have[i].y === want[j][1];
  let a = 0, b = 0;
  while (a < have.length && a < want.length && same(a, a)) a++;
  while (b < have.length - a && b < want.length - a && same(have.length - 1 - b, want.length - 1 - b)) b++;
  const mid = want.slice(a, want.length - b).map(([x, y]) => `(${x}, ${y})`).join(" ");
  if (have.length - b > a) { const from = have[a].from, to = have[have.length - b - 1].to; return mid ? put(s, { from, to, insert: mid }) : a ? put(s, { from: have[a - 1].to, to, insert: "" }) : put(s, { from, to: have[have.length - b].from, insert: "" }); }
  if (!mid) return s;
  return a ? put(s, { from: have[a - 1].to, to: have[a - 1].to, insert: ` ${mid}` }) : put(s, { from: have[0]?.from ?? q.body.from, to: have[0]?.from ?? q.body.to, insert: `${mid} ` });
}
export function setLegend(s: string, k: number, name: string): string {
  const q = readPlot(s)?.series[k];
  if (!q) return s;
  if (q.legend) return put(s, { ...q.legend, insert: name });
  const indent = /[ \t]*$/.exec(s.slice(0, q.from))![0];
  return name ? put(s, { from: q.end, to: q.end, insert: `\n${indent}\\addlegendentry{${name}}` }) : s;
}
export function addSeries(s: string, coords: boolean): string {
  const p = readPlot(s);
  if (!p) return s;
  const q = p.series[p.series.length - 1], at = q.legend ? q.legend.to + 1 : q.end, indent = /[ \t]*$/.exec(s.slice(0, q.from))![0];
  const lo = Number(p.xmin.toPrecision(4)), hi = Number(p.xmax.toPrecision(4)), y = Number(((p.ymin + p.ymax) / 2).toPrecision(3));
  return put(s, { from: at, to: at, insert: `\n${indent}${coords ? `\\addplot coordinates {(${lo}, ${y}) (${hi}, ${y})};` : `\\addplot[domain=${lo}:${hi}] {${y}};`}` });
}
export function dropSeries(s: string, k: number): string {
  const p = readPlot(s), q = p?.series[k];
  if (!p || !q || p.series.length < 2) return s;
  const from = s.slice(0, q.from).trimEnd().length;
  return s.slice(0, from) + s.slice(q.legend ? q.legend.to + 1 : q.end);
}
export const blankGraph = "\\begin{figure}\n  \\centering\n  \\begin{tikzpicture}\n    \\begin{axis}[grid=major]\n      \\addplot coordinates {(0, 0) (1, 1) (2, 4) (3, 9)};\n    \\end{axis}\n  \\end{tikzpicture}\n  \\caption{}\n\\end{figure}";
