/** What changed between two texts, a passage at a time, in whole words. */
export type Piece = { t: string; s: -1 | 0 | 1 };
export interface Passage { pieces: Piece[]; /** Where it starts in the new text. */ at: number }

/** The shortest way from one list to another, as runs of same, gone and new. Gives up, and replaces everything, past `most` differences. */
export function runs(a: string[], b: string[], most = 2500): { s: -1 | 0 | 1; n: number }[] {
  let p = 0, q = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  const n = a.length - p - q, m = b.length - p - q, out: { s: -1 | 0 | 1; n: number }[] = [];
  const put = (s: -1 | 0 | 1, k: number) => { if (!k) return; const l = out.at(-1); if (l?.s === s) l.n += k; else out.push({ s, n: k }); };
  put(0, p);
  if (!n || !m) { put(-1, n); put(1, m); put(0, q); return out; }
  const max = Math.min(n + m, most), off = max + 1, v = new Int32Array(2 * max + 3), trail: Int32Array[] = [];
  let found = -1;
  for (let d = 0; d <= max && found < 0; d++) {
    trail.push(v.slice(off - d - 1, off + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      while (x < n && x - k < m && a[p + x] === b[p + x - k]) x++;
      v[off + k] = x;
      if (x >= n && x - k >= m) { found = d; break; }
    }
  }
  if (found < 0) { put(-1, n); put(1, m); put(0, q); return out; }
  const back: { s: -1 | 0 | 1; n: number }[] = [];
  for (let d = found, x = n, y = m; d >= 0; d--) {
    const w = trail[d], at = (k: number) => w[k + d + 1], k = x - y;
    if (!d) { back.push({ s: 0, n: x }); break; }
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1)), pk = down ? k + 1 : k - 1, px = at(pk), py = px - pk;
    back.push({ s: 0, n: Math.min(x - px, y - py) }, { s: down ? 1 : -1, n: 1 });
    // The step comes before the run of same that follows it.
    x = px; y = py;
  }
  for (const r of back.reverse()) put(r.s, r.n);
  put(0, q);
  return out;
}
// Maths and commands with their settings stay whole, so each piece can be typeset.
export const WORD = /(?<!\\)%[^\n]*|\$(?:\\.|[^$\\])+\$|\\[a-zA-Z]+\*?(?:\[[^\]\n]*\])*(?:\{(?:[^{}]|\{[^{}]*\})*\})*|\\[^a-zA-Z]|\n[ \t]*\n\s*|\s+|[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|./gsu;
const BREAK = /\n[ \t]*\n/;
/** A line that begins a passage of its own, with or without an empty line above it. */
export const STARTS = String.raw`[ \t]*\\(?:(?:chapter|(?:sub){0,2}section)\*?[\[{]|end\{document\})`;
const APART = new RegExp(String.raw`(\n[ \t]*\n\s*|\n(?=${STARTS}))`);
const same = (w: string) => (/^\s+$/.test(w) ? (BREAK.test(w) ? "\n\n" : " ") : w);

export function compare(a: string, b: string): Passage[] {
  if (a === b) return [];
  const pieces: Piece[] = [], la = a.match(/[^\n]*\n|[^\n]+$/g) ?? [], lb = b.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const add = (t: string, s: -1 | 0 | 1) => { const l = pieces.at(-1); if (l?.s === s) l.t += t; else if (t) pieces.push({ t, s }); };
  let i = 0, j = 0, gone = "", made = "";
  const flush = () => {
    if (!gone && !made) return;
    const x: string[] = gone.match(WORD) ?? [], y: string[] = made.match(WORD) ?? [];
    let p = 0, q = 0;
    for (const r of runs(x.map(same), y.map(same))) { if (r.s < 0) { add(x.slice(p, p + r.n).join(""), -1); p += r.n; } else { add(y.slice(q, q + r.n).join(""), r.s); q += r.n; if (!r.s) p += r.n; } }
    gone = made = "";
  };
  for (const r of runs(la, lb)) {
    if (r.s < 0) { gone += la.slice(i, i + r.n).join(""); i += r.n; }
    else if (r.s) { made += lb.slice(j, j + r.n).join(""); j += r.n; }
    else { flush(); add(lb.slice(j, j + r.n).join(""), 0); i += r.n; j += r.n; }
  }
  flush();
  return passages(tidy(pieces));
}
/** Words changed on both sides of a single space read better as one change. */
function tidy(list: Piece[]): Piece[] {
  const out: Piece[] = [];
  let gone = "", made = "";
  const flush = () => { if (gone) out.push({ t: gone, s: -1 }); if (made) out.push({ t: made, s: 1 }); gone = made = ""; };
  list.forEach((p, k) => {
    if (p.s < 0) gone += p.t; else if (p.s) made += p.t;
    else if (gone && made && list[k + 1]?.s && /^\s+$/.test(p.t) && !BREAK.test(p.t)) { gone += p.t; made += p.t; }
    else { flush(); out.push(p); }
  });
  flush();
  return out.filter((p) => p.s === 0 || p.t);
}
/** Only the paragraphs that changed. */
function passages(list: Piece[]): Passage[] {
  const out: Passage[] = [];
  let now: Passage = { pieces: [], at: 0 }, at = 0;
  const close = () => { if (now.pieces.some((p) => p.s && p.t.trim())) out.push(now); now = { pieces: [], at }; };
  for (const p of list) for (const [k, t] of p.t.split(APART).entries()) {
    if (!t) continue;
    if (k % 2) { if (p.s >= 0) at += t.length; close(); continue; }
    now.pieces.push({ t, s: p.s });
    if (p.s >= 0) at += t.length;
  }
  close();
  return out;
}
