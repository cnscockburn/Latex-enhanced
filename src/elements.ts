/** What a new element needs around it: packages, labels, theorem names, reference entries. All plain text in, plain text out. */
import { reference, shortNames, yearOf, type Entry } from "./bib";
import { encode } from "./bibtext";
import type { Work } from "./crossref";
import { closeBrace, END, TAIL, type Doc, type Span } from "./parse";
import type { Change } from "./plot";

// --- the document setup ---
const ALSO: Record<string, string[]> = { amsmath: ["mathtools", "amsart", "amsbook", "beamer", "acmart"], amssymb: ["beamer", "acmart"], graphicx: ["pgfplots", "tikz", "beamer", "acmart"], hyperref: ["beamer", "acmart"], booktabs: ["acmart"], amsthm: ["amsart", "amsbook", "beamer", "acmart"] };
const MORE: Record<string, string> = { pgfplots: "\n\\pgfplotsset{compat=1.18}" };
const setupOf = (text: string, d: Doc) => (text.slice(0, d.bodyFrom) + d.tails.filter((t) => !/\.bib$/i.test(t.path)).map((t) => text.slice(t.open, t.close)).join("\n")).replace(/(?<!\\)%.*/g, "");
function loaded(setup: string): Set<string> {
  return new Set([...setup.matchAll(/\\(?:usepackage|RequirePackage|documentclass)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim())));
}
export const has = (text: string, d: Doc, name: string) => { const l = loaded(setupOf(text, d)); return l.has(name) || !!ALSO[name]?.some((x) => l.has(x)); };
/** Adds the packages an element needs and the paper doesn't load yet. */
export function need(text: string, d: Doc, names: string[]): { change: Change | null; added: string[] } {
  const added = d.bodyFrom ? names.filter((n) => !has(text, d, n)) : [];
  if (!added.length) return { change: null, added };
  // After the last one at the margin, but before hyperref, which wants to be loaded last.
  const head = text.slice(0, d.bodyFrom);
  let at = -1;
  for (const m of head.matchAll(/^\\(usepackage|documentclass)\s*(\[)?/gm)) {
    let i = m.index + m[0].length;
    if (m[2]) i = closeBrace(head, i - 1, head.length, "[", "]");
    while (/\s/.test(head[i] ?? "")) i++;
    const e = i > 0 ? closeBrace(head, i) : -1;
    if (e < 0 || (m[1] === "usepackage" && /hyperref|cleveref/.test(head.slice(i, e)))) continue;
    const line = head.indexOf("\n", e);
    at = line < 0 ? e : line;
  }
  if (at < 0) return { change: null, added: [] };
  return { change: { from: at, to: at, insert: added.map((n) => `\n\\usepackage{${n}}${MORE[n] ?? ""}`).join("") }, added };
}
export function twoColumns(text: string, d: Doc): boolean {
  const m = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(setupOf(text, d));
  return !!m && (/twocolumn|sigconf|sigplan/.test(m[1] ?? "") || (m[2] === "IEEEtran" && !/onecolumn|draftcls/.test(m[1] ?? "")));
}
/** Theorem-like environments this paper has set up. */
export function statements(text: string, d: Doc): { env: string; name: string }[] {
  return [...setupOf(text, d).matchAll(/\\newtheorem\*?\{([^}]+)\}(?:\[[^\]]+\])?\{([^}]+)\}/g)].map((m) => ({ env: m[1], name: m[2] }));
}
export function defineStatement(text: string, d: Doc, env: string, name: string): Change | null {
  if (!d.bodyFrom || statements(text, d).some((s) => s.env === env) || /\\documentclass[^{]*\{(acmart|llncs|beamer|svjour3?)\}/.test(setupOf(text, d))) return null;
  const at = text.lastIndexOf("\n", d.bodyFrom - 1) + 1;
  return { from: at, to: at, insert: `\\newtheorem{${env}}{${name}}\n` };
}

// --- captions and labels ---
/** The words of a float's own caption, not those of its parts. */
export function captionSpan(src: string): Span | null {
  const own = src.replace(/\\begin\{(subfigure|subtable|minipage)\}[\s\S]*?\\end\{\1\}/g, (x) => (/\\caption/.test(src.replace(x, "")) ? " ".repeat(x.length) : x));
  const m = /\\caption\*?(\[[^\]]*\])?(?=\{)/.exec(own);
  if (!m) return null;
  const a = m.index + m[0].length, b = closeBrace(own, a);
  return b < 0 ? null : { from: a + 1, to: b - 1 };
}
const DULL = new Set("a an the of and or in on for to with by from is are as at its it that this how what why does do not".split(" "));
export function slug(text: string): string {
  const w = text.replace(/\$[^$]*\$|\\[a-zA-Z]+\*?|\\./g, " ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter((x) => x && !DULL.has(x));
  return w.slice(0, 3).join("-").slice(0, 32) || "item";
}
export function unique(want: string, taken: { has(k: string): boolean }, join = "-"): string {
  let k = want;
  for (let i = 2; taken.has(k); i++) k = `${want}${join}${i}`;
  return k;
}
export interface Target { kind: string; num: string; /** LaTeX for its title, caption or formula. */ text: string; maths?: boolean; label: string | null; /** The label to write, and where, if it has none. */ fresh?: { at: number; label: string }; pos: number }
/** Everything a cross-reference can point at, with or without a label. */
export function targets(text: string, d: Doc): Target[] {
  const out: Target[] = [], seen = new Set<string>();
  const byNum = (num: string, name: RegExp) => [...d.labels].find(([k, n]) => n === num && name.test(d.names.get(k) ?? "") && !seen.has(k))?.[0] ?? null;
  const add = (t: Omit<Target, "fresh">, at: number, name: string) => { if (t.label) seen.add(t.label); out.push(t.label ? t : { ...t, fresh: { at, label: unique(name, d.labels) } }); };
  for (const w of d.wraps) if (/^h[123]$/.test(w.style) && w.num) { const title = text.slice(w.open, w.close); add({ kind: "Section", num: w.num, text: title, label: w.label ?? byNum(w.num, /Section|Appendix|Chapter/), pos: w.from }, w.close + 1, `sec:${slug(title)}`); }
  for (const o of d.objs) {
    if (!o.num || !/^(figure|table|display)$/.test(o.kind)) continue;
    const src = text.slice(o.from, o.to), labels = [...src.matchAll(/\\label\{([^}]*)\}/g)].map((m) => m[1]);
    if (o.kind === "display") {
      const begin = /^\\begin\{[^}]*\}(\{\d+\})?/.exec(src), near = d.regions[o.region]?.title;
      if (labels.length) for (const l of labels) add({ kind: "Equation", num: d.labels.get(l) ?? o.num, text: src, maths: true, label: l, pos: o.from }, 0, "");
      else if (begin && !o.num.includes("–")) add({ kind: "Equation", num: o.num, text: src, maths: true, label: null, pos: o.from }, o.from + begin[0].length, `eq:${near ? slug(near) : "main"}`);
    } else {
      const c = captionSpan(src), kind = o.kind === "figure" ? "Figure" : "Table";
      const words = c ? src.slice(c.from, c.to).replace(/\\label\{[^}]*\}/g, "") : "", own = c && [...src.slice(c.from).matchAll(/\\label\{([^}]*)\}/g)].at(-1)?.[1];
      labels.forEach((l) => seen.add(l));
      if (c) add({ kind, num: o.num, text: words, label: own || labels[0] || null, pos: o.from }, o.from + c.to + 1, `${o.kind === "figure" ? "fig" : "tab"}:${slug(words)}`);
    }
  }
  for (const [k, num] of d.labels) if (!seen.has(k)) out.push({ kind: d.names.get(k) ?? "Other", num, text: k, label: k, pos: text.indexOf(`\\label{${k}}`) });
  return out.sort((a, b) => a.pos - b.pos);
}
/** The words around a new cross-reference, given what is written before it. */
export function refSource(t: Pick<Target, "kind">, label: string, before: string, clever: boolean): { cut: number; insert: string } {
  const said = /(figures?|figs?\.|tables?|tab\.|sections?|sec\.|§|appendix|equations?|eqs?\.|theorems?|lemmas?|definitions?|chapters?|items?|ref\{[^{}]*\}\)?,? (?:and|or|to))([ ~]*)$/i.exec(before);
  if (clever && !said) return { cut: 0, insert: `\\${/(^|[.?!]\s+)$/.test(before) ? "C" : "c"}ref{${label}}` };
  const cmd = t.kind === "Equation" ? "eqref" : "ref";
  if (said) return { cut: said[2].length, insert: `~\\${cmd}{${label}}` };
  return { cut: 0, insert: `${t.kind === "Equation" && !/(^|[.?!]\s+)$/.test(before) ? "equation" : t.kind}~\\${cmd}{${label}}` };
}

// --- citations ---
/** The citation command this paper uses most. */
export function citeCommand(text: string, d: Doc): string {
  const n = new Map<string, number>();
  for (const o of d.objs) if (o.kind === "cite") { const c = /^\\[a-zA-Z]+/.exec(text.slice(o.from, o.to))?.[0]; if (c && !/nocite|author|year/i.test(c)) n.set(c, (n.get(c) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (d.textual ? "\\citep" : "\\cite");
}
const KIND: Record<string, string> = { "journal-article": "article", "proceedings-article": "inproceedings", book: "book", monograph: "book", "edited-book": "book", "reference-book": "book", "book-chapter": "incollection", report: "techreport", dissertation: "phdthesis" };
export function keyFor(w: Work, taken: { has(k: string): boolean }): string {
  const plain = (s: string) => s.normalize("NFD").replace(/ø/g, "o").replace(/ß/g, "ss").replace(/ł/g, "l").replace(/[^a-zA-Z]/g, "").toLowerCase();
  const first = w.title.split(/[^\p{L}]+/u).find((x) => x && !DULL.has(x.toLowerCase())) ?? "";
  return unique(`${plain(w.authors[0]?.split(",")[0] ?? "") || "anon"}${w.years[0] ?? ""}${plain(first)}`, taken, "");
}
export function entryFields(w: Work): [string, string][] {
  const type = KIND[w.type] ?? "misc", t = (s: string) => encode(s, "text", "{");
  const people = w.authors.map((a) => { const x = t(a); return !a.includes(",") || /\sand\s/i.test(a) ? `{${x}}` : x; }).join(" and ");
  const where = type === "article" ? "journal" : /^in/.test(type) ? "booktitle" : "";
  return ([["author", people], ["title", t(w.subtitle && !w.title.includes(":") ? `${w.title}: ${w.subtitle}` : w.title)], [where, t(w.journal[0] ?? "")], ["year", w.years[0] ?? ""], ["volume", t(w.volume)], ["number", t(w.number)], ["pages", w.pages.replace(/\s*[-–]+\s*/g, "--")], ["howpublished", w.eprint ? `arXiv:${w.eprint}` : ""], ["doi", encode(w.doi, "raw", "{")]] as [string, string][]).filter(([k, v]) => k && v);
}
/** A new .bib entry, laid out like the last one in the file. */
export function entrySource(w: Work, key: string, bib = ""): string {
  const f = entryFields(w), like = [...bib.matchAll(/^([ \t]+)\w+([ \t]*)=/gm)].at(-1), wide = !like || /[ \t]{2,}=/.test(bib) ? Math.max(...f.map(([k]) => k.length)) : 0;
  return `@${KIND[w.type] ?? "misc"}{${key},\n${f.map(([k, v]) => `${like?.[1] ?? "  "}${k.padEnd(wide)} = {${v}}`).join(",\n")}\n}`;
}
export const asEntry = (w: Work, key: string): Entry => ({ key, type: KIND[w.type] ?? "misc", from: 0, to: 0, fields: Object.fromEntries(entryFields(w)), spans: {} });
/** A reference to add: its name, and how to write it. */
export interface NewRef { key: string; e: Entry; /** Its .bib entry, laid out to suit the file. */ source(bib: string): string }
/** Puts new references where this paper keeps them. A paper with nowhere gets a .bib file at `path`, or a list of its own if it has no folder. */
export function addRefs(text: string, d: Doc, list: NewRef[], path: string | null): Change[] {
  if (!list.length) return [];
  const t = d.tails.filter((x) => /\.bib$/i.test(x.path)).at(-1), last = [...d.bib.values()].filter((b) => !b.entry).at(-1);
  const item = ({ key, e }: NewRef, numeric: boolean) => `\\bibitem${numeric ? "" : `[${shortNames(e)}(${yearOf(e)})]`}{${key}}\n${reference(e)}`;
  if (t) {
    let src = text.slice(t.open, t.close), out = "";
    for (const r of list) { const add = `${src && !src.endsWith("\n") ? "\n" : ""}${src.trim() ? "\n" : ""}${r.source(src)}\n`; out += add; src += add; }
    return [{ from: t.close, to: t.close, insert: out }];
  }
  if (last) return [{ from: last.to, to: last.to, insert: list.map((r) => `\n\n${item(r, d.numeric)}`).join("") }];
  const end = /\\end\{document\}/.exec(text.slice(d.bodyFrom)), at = end ? d.bodyFrom + end.index : d.bodyTo, gap = /\n[ \t]*\n$/.test(text.slice(0, at)) ? "" : text[at - 1] === "\n" ? "\n" : "\n\n";
  if (!path) return [{ from: at, to: at, insert: `${gap}\\begin{thebibliography}{99}\n\n${list.map((r) => item(r, true)).join("\n\n")}\n\n\\end{thebibliography}\n\n` }];
  const name = path.split("/").pop()!, file = `${TAIL}${path}\n${list.map((r) => r.source("")).join("\n\n")}\n\n${END}`, modern = has(text, d, "biblatex"), setup = text.indexOf("\\begin{document}");
  const say = modern ? "\\printbibliography" : `\\bibliographystyle{${/\\documentclass(\[[^\]]*\])?\{IEEEtran\}/.test(text) ? "IEEEtran" : has(text, d, "natbib") ? "plainnat" : "plain"}}\n\\bibliography{${name.replace(/\.bib$/, "")}}`;
  return [...(modern && setup >= 0 ? [{ from: setup, to: setup, insert: `\\addbibresource{${name}}\n` }] : []), { from: at, to: at, insert: `${gap}${say}\n\n` }, { from: text.length, to: text.length, insert: file }];
}
