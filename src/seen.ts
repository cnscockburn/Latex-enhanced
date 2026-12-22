/**
 * The words a reader sees, and where each letter is written in the LaTeX.
 * Finding, replacing and spelling all work on this, so a command between two words never gets in the way.
 */
import { decode, modeOf } from "./bibtext";
import { closeBrace, parse, regionAt, type Doc, type Span } from "./parse";

export type Where = "text" | "title" | "names" | "caption" | "table" | "note" | "ref";
/** Words that run on from each other: a paragraph, a caption, a cell. */
export interface Stretch {
  text: string;
  /** Where each letter of `text` starts and ends in the source. */
  at: number[]; to: number[];
  where: Where; region: number;
  /** Parts that aren't ordinary words, such as code and addresses, as places in `text`. */
  odd: Span[];
}
/** Stands for something that isn't words, such as a formula or a citation. */
export const THING = "\ufffc";
const MARK = /[\ue000-\ue003]/;
/** The parts of a reference that the reference list prints as words. */
const PRINTED = ["author", "editor", "title", "journal", "journaltitle", "booktitle", "publisher", "school", "institution", "organization", "howpublished", "note", "series", "year", "date", "volume", "number", "pages"];

export function seen(s: string, d: Doc): Stretch[] {
  const out: Stretch[] = [];
  /** One piece of source, already read as `p`, whose first letter is at `off`. */
  function flow(p: Doc, src: string, off: number, from: number, to: number, where: Where, region: number | null) {
    let now: Stretch = { text: "", at: [], to: [], where, region: 0, odd: [] };
    const put = (t: string, a: number, b: number) => { now.text += t; for (let i = 0; i < t.length; i++) { now.at.push(off + a); now.to.push(off + b); } };
    const end = () => { if (/[^\s\ufffc]/.test(now.text)) { now.region = region ?? regionAt(d, now.at[0]); out.push(now); } now = { text: "", at: [], to: [], where, region: 0, odd: [] }; };
    type Item = Span & { does(): void };
    const items: Item[] = [
      ...p.objs.filter((o) => o.kind !== "preamble").map((o): Item => ({ from: o.block ? o.dFrom : o.from, to: o.block ? o.dTo : o.to, does: () => { if (o.block) end(); else put(THING, o.from, o.to); inner(o.kind, src.slice(o.from, o.to), off + o.from, region ?? regionAt(d, off + o.from)); } })),
      ...p.hides.map((h): Item => ({ from: h.from, to: h.to, does: () => { if (h.block) end(); else if (h.bullet !== undefined) end(); else if (h.text === "↵") put(" ", h.from, h.to); else if (h.text && !h.cls) put(h.text, h.from, h.to); } })),
      ...p.joins.map((j): Item => ({ ...j, does: () => put(" ", j.from, j.to) })),
      ...p.comments.map((c): Item => ({ ...c, does: () => {} })),
      ...p.code.map((c): Item => ({ ...c, does: () => put(THING, c.from, c.to) })),
      ...p.wraps.flatMap((w): Item[] => [{ from: w.from, to: w.open, does: () => { if (w.style[0] === "h") end(); } }, { from: w.close, to: w.to, does: () => { if (w.style[0] === "h") end(); } }]),
    ].filter((x) => x.to > from && x.from < to).sort((a, b) => a.from - b.from || b.to - a.to);
    let i = from;
    const plain = (stop: number) => { for (; i < stop; i++) { const c = src[i]; if (c === "\n" ? (where === "text" || /\n[ \t]*\n/.test(src.slice(i, i + 80))) : MARK.test(c)) { end(); if (MARK.test(c) && /[\ue000\ue002]/.test(c)) { i = src.indexOf("\n", i); if (i < 0) i = stop; } } else put(c === "\n" || c === "\t" ? " " : c, i, i + 1); } };
    for (const it of items) { if (it.from < i) continue; plain(it.from); it.does(); i = Math.max(i, it.to); }
    plain(to);
    end();
    const odd = p.wraps.filter((w) => w.style === "tt" || w.style === "url");
    for (const w of odd) for (const x of out) { const a = x.at.findIndex((k) => k >= off + w.open), b = x.at.findLastIndex((k) => k < off + w.close); if (a >= 0 && b >= a) x.odd.push({ from: a, to: b + 1 }); }
  }
  const words = (src: string, off: number, where: Where, region: number) => { if (src.trim()) flow(parse(src, undefined, d), src, off, 0, src.length, where, region); };
  /** Something drawn whole can still have words in it. */
  function inner(kind: string, src: string, off: number, region: number) {
    if (kind === "note") { const a = src.indexOf("{"), b = closeBrace(src, a); if (b > 0) words(src.slice(a + 1, b - 1), off + a + 1, "note", region); }
    else if (kind === "title") {
      for (const f of ["title", "author", "affiliation", "date"]) { const r = d.fields.get(f); if (r) words(s.slice(r.from, r.to), r.from, f === "title" ? "title" : "names", 0); }
    } else if (kind === "figure" || kind === "table") {
      for (const m of src.matchAll(/(?<!\\)%.*|\\(?:sub)?caption(?:of\{[^}]*\})?\*?(?:\[[^\]]*\])?(?=\{)/g)) { if (m[0][0] === "%") continue; const a = m.index + m[0].length, b = closeBrace(src, a); if (b > 0) words(src.slice(a + 1, b - 1), off + a + 1, "caption", region); }
      if (kind === "table") for (const c of cells(src)) words(src.slice(c.from, c.to), off + c.from, "table", region);
    } else if (kind === "refs") {
      for (const k of d.cited) {
        const b = d.bib.get(k);
        if (!b) continue;
        if (!b.entry) { words(s.slice(b.bodyFrom, b.to), b.bodyFrom, "ref", region); continue; }
        for (const f of PRINTED) {
          const at = b.entry.spans[f];
          if (!at || at.how === "" && !/^\d+$/.test(b.entry.fields[f] ?? "")) continue;
          const base = b.from - b.entry.from, x = decode(s.slice(base + at.from, base + at.to), modeOf(f));
          if (x.text.trim()) out.push({ text: x.text, at: x.at.map(([p]) => base + at.from + p), to: x.at.map(([, p]) => base + at.from + p), where: "ref", region, odd: [] });
        }
      }
    }
  }
  flow(d, s, 0, d.bodyFrom, d.bodyTo, "text", null);
  // The order you read them in, with the reference list last.
  const place = (x: Stretch) => (x.where === "ref" ? s.length : x.where === "title" || x.where === "names" ? 0 : x.at[0]);
  return out.map((x, n) => ({ x, n })).sort((a, b) => place(a.x) - place(b.x) || a.n - b.n).map((k) => k.x);
}

/** The words of each cell. Merged cells count too; rules, labels and column settings don't. */
function cells(src: string): Span[] {
  const out: Span[] = [];
  for (const m of src.matchAll(/\\begin\{(tabular[*x]?|longtable)\}/g)) {
    let i = m.index + m[0].length;
    if (src[i] === "[") i = closeBrace(src, i, src.length, "[", "]");
    if (/[*x]$/.test(m[1])) i = closeBrace(src, i);
    i = i > 0 ? closeBrace(src, i) : -1;
    const stop = src.indexOf(`\\end{${m[1]}}`, m.index);
    if (i < 0 || stop < i) continue;
    const add = (a: number, b: number) => {
      const lead = /^(?:\s+|%.*\n|\\(?:toprule|midrule|bottomrule|hline|addlinespace|centering|endhead|endfoot|endfirsthead|endlastfoot)\b(?:\[[^\]]*\])?|\\(?:cmidrule|cline)(?:\([^)]*\))?\{[^}]*\}|\\label\{[^}]*\}|\\caption\*?(?:\[[^\]]*\])?\{(?:[^{}]|\{[^{}]*\})*\}|\[[^\]]*\])+/.exec(src.slice(a, b));
      if (lead) a += lead[0].length;
      const wide = /^\\multi(?:column|row)(?:\[[^\]]*\])?\{[^}]*\}(?:\[[^\]]*\])?\{(?:[^{}]|\{[^{}]*\})*\}(?=\{)/.exec(src.slice(a, b));
      if (wide) { const o = a + wide[0].length, e = closeBrace(src, o, b); if (e > 0) { add(o + 1, e - 1); return; } }
      if (a < b) out.push({ from: a, to: b });
    };
    let depth = 0, maths = false, a = i;
    for (let j = i; j < stop; j++) {
      const c = src[j];
      if (c === "\\") { if (src[j + 1] === "\\" && !depth && !maths) { add(a, j); a = j + 2; } j++; }
      else if (c === "%") { while (j < stop && src[j] !== "\n") j++; }
      else if (c === "$") maths = !maths; else if (c === "{") depth++; else if (c === "}") depth--;
      else if (c === "&" && !depth && !maths) { add(a, j); a = j + 1; }
    }
    add(a, stop);
  }
  return out;
}
