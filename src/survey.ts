/** Works out what each part of the paper holds, how the parts refer to each other, and what looks wrong. */
import { targets, type Target } from "./elements";
import type { Doc } from "./parse";

export interface Span { from: number; to: number }
/** A file, or a section that sits in the main file. */
export interface Sheet {
  path: string; kind: "tex" | "bib" | "setup" | "missing"; /** In the main file, with no file of its own. */ part: boolean; depth: number; at: number;
  title: string; num: string; region: number; inside: { num: string; title: string }[];
  words: number; figures: number; tables: number; works: number;
  /** The stretches of the text that are this file's own. */
  own: Span[];
  /** The whole lines that move with it, or null if it shares a line with something else. */
  block: Span | null;
}
export type Kind = "Section" | "Figure" | "Table" | "Equation" | "Other";
/** Something that can be pointed at. */
export interface Thing extends Omit<Target, "kind"> { kind: Kind; name: string; sheet: number; /** Where it is mentioned. */ uses: number[]; /** Mentioned by a typed number. */ typed: boolean }
export interface Thread { from: number; to: number; a: number; b: number; kind: Kind; thing: number }
export interface Issue { text: string; at: number; sheet: number }
export interface Atlas { sheets: Sheet[]; things: Thing[]; threads: Thread[]; cites: { at: number; sheet: number }[]; issues: Issue[] }

export const wordCount = (s: string) => (s.replace(/(?<!\\)%.*/g, "").replace(/\\\$/g, "").replace(/\$[^$]*\$/g, " x ").replace(/\\(begin|end|label|ref|eqref|cref|Cref|autoref|cite\w*|input|include|includegraphics|vspace|hspace)\*?\s*(\[[^\]]*\])?\s*\{[^}]*\}/g, " ").replace(/\\[a-zA-Z]+\*?|[{}\ue000-\ue003]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;
export interface Words { /** Without the abstract or references. */ body: number; abstract: number; refs: number; /** In one section and those inside it. */ section: number }
/** How many words the paper has, by part. `printed` is the reference list, when it comes from a .bib file. */
export function countWords(text: string, d: Doc, region: number, printed: string): Words {
  const part = text.slice(d.bodyFrom, d.bodyTo), spans: { from: number; to: number; refs: boolean }[] = [];
  const add = (re: RegExp, refs: boolean) => { const m = re.exec(part); if (m) spans.push({ from: d.bodyFrom + m.index, to: d.bodyFrom + m.index + m[0].length, refs }); };
  add(/(?<![%\\].*)\\begin\{abstract\}[^]*?\\end\{abstract\}/, false);
  if (!spans.length) add(/^[ \t]*\\abstract\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/m, false);
  add(/^[ \t]*\\begin\{thebibliography\}[^]*?\\end\{thebibliography\}/m, true);
  const of = (from: number, to: number) => wordCount(text.slice(from, to)), inside = (from: number, to: number, refs: boolean) => spans.filter((s) => s.refs === refs && s.from >= from && s.to <= to).reduce((n, s) => n + of(s.from, s.to), 0);
  const all = of(d.bodyFrom, d.bodyTo), abstract = inside(d.bodyFrom, d.bodyTo, false), own = inside(d.bodyFrom, d.bodyTo, true), r = d.regions[region], next = d.regions.find((x) => x.from > r.from && x.level <= r.level), end = next?.from ?? d.bodyTo;
  return { body: all - abstract - own, abstract, refs: own || wordCount(printed), section: r.level ? of(r.from, end) - inside(r.from, end, true) : 0 };
}
/** Where the sections stop and the end matter starts. */
const STOP = /^[ \t]*\\(bibliography|printbibliography|bibliographystyle|appendix|backmatter|begin\{thebibliography\}|end\{document\})/m;
const lineStart = (t: string, i: number) => t.lastIndexOf("\n", i - 1) + 1, lineEnd = (t: string, i: number) => { const e = t.indexOf("\n", i); return e < 0 ? t.length : e; };
export const sectionsEnd = (text: string, from: number, to: number) => { const m = STOP.exec(text.slice(from, to)); return m ? from + m.index : to; };

export function survey(text: string, d: Doc, root: string, missing: string[]): Atlas {
  const inputs = [...d.files].sort((a, b) => a.from - b.from), outer = inputs.filter((f) => !inputs.some((g) => g !== f && g.open <= f.from && f.to <= g.close));
  const heads = d.regions.map((r, n) => ({ r, n })).slice(1), low = Math.min(...heads.map((h) => h.r.level));
  const parts = heads.filter(({ r }) => r.level === low && r.from >= d.bodyFrom && !outer.some((f) => f.from <= r.from && r.from < f.to)).map(({ r }) => {
    const from = lineStart(text, r.from), next = heads.find((h) => h.r.from > r.from && h.r.level <= low)?.r.from, f = next === undefined ? undefined : outer.find((x) => x.from <= next && next < x.to);
    const to = sectionsEnd(text, r.from, next === undefined ? d.bodyTo : lineStart(text, f ? f.from : next));
    return { path: root, from, open: from, close: to, to, part: true };
  });
  const files = [{ path: root, from: d.bodyFrom, open: d.bodyFrom, close: d.bodyTo, to: d.bodyTo, part: false }, ...[...parts, ...inputs.map((f) => ({ ...f, part: false }))].sort((a, b) => a.from - b.from)];
  const sheets = files.map((f, i): Sheet => {
    const inner = files.filter((g, k) => k !== i && k > 0 && g.from >= f.open && g.to <= f.close), kids = inner.filter((g) => !inner.some((h) => h !== g && h.from <= g.from && g.to <= h.to));
    const own: Span[] = [];
    let p = f.open;
    for (const k of kids) { own.push({ from: p, to: k.from }); p = k.to; }
    own.push({ from: p, to: f.close });
    const mine = (x: number) => own.some((o) => o.from <= x && x < o.to), here = heads.filter(({ r }) => mine(r.from));
    const top = i && here.length ? here[0] : null, a = lineStart(text, f.from), b = lineEnd(text, f.to);
    const block = !i ? null : f.part ? { from: f.from, to: f.to } : !text.slice(a, f.from).trim() && /^\s*(%.*)?$/.test(text.slice(f.to, b)) ? { from: a, to: Math.min(text.length, b + 1) } : null;
    return {
      path: f.path, kind: "tex", part: f.part, at: f.open, own, block, depth: files.filter((g, k) => k !== i && k > 0 && g.open <= f.from && f.to <= g.close).length,
      title: top?.r.title ?? "", num: top?.r.mark ?? "", region: top?.n ?? 0, inside: here.filter((h) => h !== top && h.r.level <= (top?.r.level ?? 0) + 1).map((h) => ({ num: h.r.mark, title: h.r.title })),
      words: wordCount(own.map((o) => text.slice(o.from, o.to)).join(" ")), figures: d.objs.filter((o) => o.kind === "figure" && mine(o.from)).length, tables: d.objs.filter((o) => o.kind === "table" && mine(o.from)).length, works: 0,
    };
  });
  const sheetAt = (x: number) => sheets.findIndex((s) => s.own.some((o) => o.from <= x && x < o.to));
  const things = targets(text, d).map((t): Thing => { const kind: Kind = /^(Section|Figure|Table|Equation)$/.test(t.kind) ? (t.kind as Kind) : "Other"; return { ...t, kind, name: `${t.kind} ${t.num}`, sheet: sheetAt(t.pos), uses: [], typed: false }; });
  const body = text.slice(d.bodyFrom, d.bodyTo), labels = new Map<string, number>();
  for (const m of body.matchAll(/(?<!\\)%.*|\\label\s*\{([^}]+)\}|\blabel\s*=\s*\{?([^,}\]]+)/g)) { const k = m[1] ?? m[2]; if (k && !labels.has(k)) labels.set(k, d.bodyFrom + m.index); }
  const byLabel = new Map(things.flatMap((t, i) => (t.label ? [[t.label, i] as const] : [])));
  /** The figure a label is in, when the figure goes by another of its labels. */
  const holder = (at: number) => { const o = d.objs.find((x) => x.from <= at && at < x.to && /^(figure|table)$/.test(x.kind)); return o ? things.findIndex((t) => t.pos === o.from) : -1; };
  const threads: Thread[] = [], cites: Atlas["cites"] = [], issues: Issue[] = [];
  const known = d.bib.size > 0;
  for (const m of body.matchAll(/(?<!\\)%.*|\\(?:(eqref|ref|[cC]ref|autoref|pageref|nameref|vref)|([a-zA-Z]*cite[a-zA-Z]*))\*?\s*(?:\[[^\]]*\]\s*)*\{([^}]+)\}/g)) {
    if (!m[3]) continue;
    const from = d.bodyFrom + m.index, a = sheetAt(from);
    if (a < 0) continue;
    for (const k of m[3].split(",").map((x) => x.trim()).filter(Boolean)) {
      if (m[2]) { if (d.bib.has(k)) cites.push({ at: from, sheet: a }); else if (known && k !== "*") issues.push({ text: `Cites “${k}”, which isn’t in the reference list`, at: from, sheet: a }); continue; }
      const to = labels.get(k);
      if (to === undefined) { issues.push({ text: `Points to “${k}”, which doesn’t exist`, at: from, sheet: a }); continue; }
      const thing = byLabel.get(k) ?? holder(to), b = sheetAt(to);
      if (thing >= 0) things[thing].uses.push(from);
      if (b >= 0 && b !== a) threads.push({ from, to, a, b, kind: things[thing]?.kind ?? "Other", thing });
    }
  }
  const words = body.replace(/(?<!\\)%.*/g, "");
  for (const t of things) if (!t.uses.length && /^(Figure|Table)$/.test(t.kind)) {
    t.typed = new RegExp(`\\b${t.kind === "Figure" ? "Fig(?:ure|\\.)?s?" : "Tab(?:le|\\.)?s?"}[~\\s]*${t.num.replace(/\W/g, "\\$&")}(?![\\w.]*\\d)`).test(words);
    issues.push({ text: t.typed ? `${t.name} is mentioned by a typed number, which won’t follow if it moves` : `${t.name} is never mentioned`, at: t.pos, sheet: t.sheet });
  }
  for (const kind of ["Figure", "Table"]) {
    const list = things.filter((t) => t.kind === kind && t.uses.length && /^\d+$/.test(t.num));
    list.forEach((t, i) => { const late = list.slice(0, i).find((x) => x.uses[0] > t.uses[0]); if (late) issues.push({ text: `${t.name} is mentioned before ${late.name}`, at: t.uses[0], sheet: sheetAt(t.uses[0]) }); });
  }
  issues.sort((a, b) => a.at - b.at);
  const blank = { part: false, depth: 0, title: "", num: "", region: 0, inside: [], words: 0, figures: 0, tables: 0, works: 0, own: [], block: null };
  for (const t of d.tails) {
    const bib = /\.bib$/i.test(t.path);
    sheets.push({ ...blank, path: t.path, at: t.open, kind: bib ? "bib" : "setup", title: bib ? "References" : "Document setup", works: bib ? [...d.bib.values()].filter((b) => t.open <= b.from && b.to <= t.close).length : 0 });
  }
  for (const path of missing) sheets.push({ ...blank, path, at: -1, kind: "missing", title: "Not found" });
  return { sheets, things, threads, cites, issues };
}
