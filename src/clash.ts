/** Two people's changes to one text, joined a paragraph at a time. What only one of them touched is settled already. */
import { runs, WORD } from "./diff";

/** A passage both changed. `blend` has both changes, when they touch different words. */
export interface Both { base: string; mine: string; theirs: string; blend: string | null }
export type Part = string | Both;

/** Lines up two versions with what they came from. Both versions of a stretch are handed to `clash` only if each changed it, in different ways. */
function three<T>(base: string[], a: string[], b: string[], keep: (t: string[]) => T, clash: (o: string[], x: string[], y: string[]) => T, key: (t: string) => string): T[] {
  const line = (to: string[]) => { const m = new Int32Array(base.length + 1).fill(-1); let i = 0, j = 0; for (const r of runs(base.map(key), to.map(key))) { if (!r.s) for (let k = 0; k < r.n; k++) m[i + k] = j + k; if (r.s <= 0) i += r.n; if (r.s >= 0) j += r.n; } m[base.length] = to.length; return m; };
  const ma = line(a), mb = line(b), out: T[] = [], eq = (x: string[], y: string[]) => x.length === y.length && x.every((t, i) => key(t) === key(y[i]));
  let i = 0, p = 0, q = 0;
  while (i <= base.length) {
    let k = i;
    while (ma[k] < 0 || mb[k] < 0) k++;
    const o = base.slice(i, k), x = a.slice(p, ma[k]), y = b.slice(q, mb[k]);
    if (o.length || x.length || y.length) out.push(eq(x, o) ? keep(y) : eq(y, o) || eq(x, y) ? keep(x) : clash(o, x, y));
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
  const out = three(words(base), words(a), words(b), (t) => t.join(""), () => { met = true; return ""; }, (t) => (/^\s+$/.test(t) ? " " : t)).join("");
  return met ? null : out;
}
/** A paragraph keeps the space after it, so putting the parts back together gives the text exactly. */
const paras = (t: string): string[] => t.match(/[\s\S]+?(?:\n[ \t]*(?:\n[ \t]*)+|$)/g) ?? [];
export function weave(base: string, mine: string, theirs: string): Part[] {
  const parts = three<Part>(paras(base), paras(mine), paras(theirs), (t) => t.join(""), (o, x, y) => { const [b, m, t] = [o, x, y].map((k) => k.join("")); return { base: b, mine: m, theirs: t, blend: blend(b, m, t) }; }, (t) => t.trimEnd());
  const out: Part[] = [];
  for (const p of parts) if (typeof p === "string" && typeof out.at(-1) === "string") out[out.length - 1] += p; else if (p !== "") out.push(p);
  return out;
}
/** The text with every clash settled. A passage always ends as far from the next one as it did. */
export function settled(parts: Part[], chosen: (string | null)[]): string {
  let i = 0;
  return parts.map((p, k) => {
    if (typeof p === "string") return p;
    const t = chosen[i++] ?? p.mine, last = k === parts.length - 1, gap = [p.mine, p.theirs, p.base].map((x) => /\s*$/.exec(x)![0]).find((x) => x.includes("\n\n")) ?? "\n\n";
    return !t.trim() ? "" : last ? `${t.trimEnd()}${/\s*$/.exec(p.mine)![0] || /\s*$/.exec(p.theirs)![0]}` : `${t.trimEnd()}${gap}`;
  }).join("");
}
