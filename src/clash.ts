/** Two people's changes to one text, joined a paragraph at a time. What only one of them touched is settled already. */
import { runs, STARTS, WORD } from "./diff";

/** A passage both changed. `blend` has both changes, when they touch different words. */
export interface Both { base: string; mine: string; theirs: string; blend: string | null }
export type Part = string | Both;

/** Lines up two versions with what they came from. Both versions of a stretch are handed to `clash` only if each changed it, in different ways. */
function three<T>(base: string[], a: string[], b: string[], keep: (t: string[]) => T, clash: (o: string[], x: string[], y: string[]) => T[], key: (t: string) => string): T[] {
  const line = (to: string[]) => { const m = new Int32Array(base.length + 1).fill(-1); let i = 0, j = 0; for (const r of runs(base.map(key), to.map(key))) { if (!r.s) for (let k = 0; k < r.n; k++) m[i + k] = j + k; if (r.s <= 0) i += r.n; if (r.s >= 0) j += r.n; } m[base.length] = to.length; return m; };
  const ma = line(a), mb = line(b), out: T[] = [], eq = (x: string[], y: string[]) => x.length === y.length && x.every((t, i) => key(t) === key(y[i]));
  let i = 0, p = 0, q = 0;
  while (i <= base.length) {
    let k = i;
    while (ma[k] < 0 || mb[k] < 0) k++;
    const o = base.slice(i, k), x = a.slice(p, ma[k]), y = b.slice(q, mb[k]);
    if (o.length || x.length || y.length) out.push(...(eq(x, o) ? [keep(y)] : eq(y, o) || eq(x, y) ? [keep(x)] : clash(o, x, y)));
    if (k === base.length) break;
    out.push(keep([a[ma[k]] === base[k] ? b[mb[k]] : a[ma[k]]])); i = k + 1; p = ma[k] + 1; q = mb[k] + 1;
  }
  return out;
}
const words = (t: string): string[] => t.match(WORD) ?? [];
/** Both sets of changes to one passage, if none of them meet. */
export function blend(base: string, a: string, b: string): string | null {
  if (!base.trim() || !a.trim() || !b.trim()) return null;
  let met = false;
  const out = three(words(base), words(a), words(b), (t) => t.join(""), () => { met = true; return [""]; }, (t) => (/^\s+$/.test(t) ? " " : t)).join("");
  return met ? null : out;
}
/** A paragraph keeps the space after it, so putting the parts back together gives the text exactly. */
const PARA = new RegExp(String.raw`[\s\S]+?(?:\n[ \t]*(?:\n[ \t]*)+|\n(?=${STARTS})|$)`, "g"), HEADED = new RegExp(`^${STARTS}`);
const paras = (t: string): string[] => t.match(PARA) ?? [];
/** Whether one paragraph is a rewording of another: they share at least half their words. */
function reworded(a: string, b: string): boolean {
  const of = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []), x = of(a), y = of(b), both = [...x].filter((w) => y.has(w)).length;
  return both > 0 && both * 2 >= Math.max(x.size, y.size);
}
export function weave(base: string, mine: string, theirs: string): Part[] {
  const parts = three<Part>(paras(base), paras(mine), paras(theirs), (t) => t.join(""), (o, x, y) => {
    const one = (b: string, m: string, t: string): Part => ({ base: b, mine: m, theirs: t, blend: blend(b, m, t) }), is = (p: string, q: string) => p.trimEnd() === q.trimEnd();
    // Neighbouring paragraphs are settled one at a time, when it is clear which became which.
    if (o.length > 1 && x.length === o.length && y.length === o.length && o.every((b, k) => reworded(b, x[k]) && reworded(b, y[k])))
      return o.map((b, k) => (is(x[k], b) ? (x[k] === b ? y[k] : is(y[k], b) ? x[k] : y[k]) : is(y[k], b) || is(x[k], y[k]) ? x[k] : one(b, x[k], y[k])));
    return [one(o.join(""), x.join(""), y.join(""))];
  }, (t) => t.trimEnd());
  const out: Part[] = [];
  for (const p of parts) if (typeof p === "string" && typeof out.at(-1) === "string") out[out.length - 1] += p; else if (p !== "") out.push(p);
  return out;
}
/** The text with every clash settled. A passage always ends as far from the next one as it did. */
export function settled(parts: Part[], chosen: (string | null)[]): string {
  let i = 0;
  const next = (k: number) => { const p = parts[k]; return typeof p === "string" ? p : p?.mine ?? ""; };
  return parts.map((p, k) => {
    if (typeof p === "string") return p;
    const t = chosen[i++] ?? p.mine, last = k === parts.length - 1, gap = [p.mine, p.theirs, p.base].map((x) => /\s*$/.exec(x)![0]).find((x) => x.includes("\n\n")) ?? (HEADED.test(next(k + 1)) ? "\n" : "\n\n");
    return !t.trim() ? "" : last ? `${t.trimEnd()}${/\s*$/.exec(p.mine)![0] || /\s*$/.exec(p.theirs)![0]}` : `${t.trimEnd()}${gap}`;
  }).join("");
}
