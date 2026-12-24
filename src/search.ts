/** Finding words in a paper, and working out what replacing them changes. */
import { regionAt, type Doc } from "./parse";
import type { Change } from "./plot";
import { type Stretch, type Where } from "./seen";

export interface Ask { find: string; case: boolean; whole: boolean; code: boolean }
export interface Hit {
  from: number; to: number;
  /** The letters found, as pieces of source with nothing else in between. */
  parts: { from: number; to: number }[];
  found: string; before: string; after: string;
  /** The source a little before and after it, whole words and formulas at a time. */ near?: { from: number; to: number };
  where: Where | "code" | "setup"; region: number;
  /** Part of a single command, such as the “i” of \ie, which can't be changed on its own. */
  fixed: boolean;
}
/** Typed quotes and dashes match the printed ones. Each stays one letter long, so places still line up. */
const fold = (t: string, cased: boolean) => { const x = t.replace(/[\u00a0\u2009\u2003\u2005]/g, " ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-"); if (cased) return x; let out = ""; for (const c of x) { const l = c.toLowerCase(); out += l.length === c.length ? l : c; } return out; };
const LETTER = /[\p{L}\p{N}]/u;
const alone = (t: string, a: number, b: number) => !(LETTER.test(t[a] ?? "") && LETTER.test(t[a - 1] ?? "")) && !(LETTER.test(t[b - 1] ?? "") && LETTER.test(t[b] ?? ""));

export function search(s: string, d: Doc, all: Stretch[], q: Ask): Hit[] {
  const out: Hit[] = [], want = q.code ? (q.case ? q.find : fold(q.find, false)) : fold(q.find.replace(/\s+/g, " "), q.case);
  if (!want.trim()) return out;
  if (q.code) {
    const t = q.case ? s : fold(s, false);
    for (let i = t.indexOf(want); i >= 0; i = t.indexOf(want, i + want.length)) {
      const to = i + want.length;
      if ((q.whole && !alone(s, i, to)) || /[\ue000-\ue003]/.test(s.slice(i, to)) || /[\ue000\ue002][^\n]*$/.test(s.slice(Math.max(0, s.lastIndexOf("\n", i - 1)), i))) continue;
      const a = Math.max(s.lastIndexOf("\n", i - 1) + 1, i - 40), e = s.indexOf("\n", to), body = i >= d.bodyFrom && i < d.bodyTo;
      out.push({ from: i, to, parts: [{ from: i, to }], found: s.slice(i, to), before: s.slice(a, i), after: s.slice(to, Math.min(e < 0 ? s.length : e, to + 60)), where: body ? "code" : /\.bib$/i.test(d.tails.find((x) => x.from <= i && i < x.to)?.path ?? "") ? "ref" : "setup", region: body ? regionAt(d, i) : 0, fixed: false });
    }
    return out;
  }
  for (const x of all) {
    // Spaces that only separate commands don't show, so runs of them count as one.
    const map: number[] = [];
    let t = "";
    const f = fold(x.text, q.case);
    for (let i = 0; i < f.length; i++) { if (f[i] === " " && t.endsWith(" ")) continue; t += f[i]; map.push(i); }
    for (let k = t.indexOf(want); k >= 0; k = t.indexOf(want, k + want.length)) {
      const i = map[k], j = map[k + want.length - 1] + 1;
      if (q.whole && !alone(x.text, i, j)) continue;
      const parts: Hit["parts"] = [];
      for (let n = i; n < j; n++) { const l = parts.at(-1); if (l && x.at[n] === l.to) l.to = x.to[n]; else if (!l || x.at[n] !== x.at[n - 1]) parts.push({ from: x.at[n], to: x.to[n] }); }
      const clean = (w: string) => w.replaceAll("\ufffc", "…").replace(/\s+/g, " ");
      let a = Math.max(0, i - 26), z = Math.min(x.text.length, j + 60);
      if (a) while (a < i && x.text[a - 1] !== " ") a++;
      if (z < x.text.length) while (z > j && x.text[z] !== " ") z--;
      out.push({ near: { from: a < i ? x.at[a] : x.at[i], to: z > j ? x.to[z - 1] : x.to[j - 1] }, from: x.at[i], to: x.to[j - 1], parts, found: clean(x.text.slice(i, j)), before: clean(x.text.slice(Math.max(0, i - 40), i)), after: clean(x.text.slice(j, j + 60)), where: x.where, region: x.region, fixed: (i > 0 && x.at[i - 1] === x.at[i]) || (j < x.text.length && x.at[j] === x.at[j - 1]) });
    }
  }
  return out;
}

const SAFE: Record<string, string> = { "%": "\\%", "&": "\\&", "#": "\\#", _: "\\_", $: "\\$", "{": "\\{", "}": "\\}", "\\": "\\textbackslash{}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}" };
/** What takes the place of one hit, as you would read it. A capital at the start is kept, unless capitals were asked about. */
export function swap(h: Hit, q: Ask, to: string): string {
  const up = (t: string) => t !== t.toLowerCase() && t[0] === t[0]?.toUpperCase();
  return !q.case && !q.code && to && up(h.found[0] ?? "") && !up(q.find[0] ?? "") && !up(to[0]) ? to[0].toUpperCase() + to.slice(1) : to;
}
/** The edits for one hit. Commands that begin or end inside it stay where they are. */
export function edits(h: Hit, q: Ask, to: string): Change[] {
  if (h.fixed) return [];
  const t = swap(h, q, to), put = q.code ? t : t.replace(/[%&#_$\\{}~^]/g, (c) => SAFE[c]);
  return h.parts.map((p, i) => ({ from: p.from, to: p.to, insert: i ? "" : put }));
}
