/**
 * The paper as a reader has it: headings, paragraphs, equations and floats, in order.
 * Word and Markdown are written from this, and what comes back from Word is matched to it,
 * so every letter keeps the place it has in the source. Pure: nothing is drawn or changed.
 */
import { reference } from "./bib";
import { captionSpan } from "./elements";
import { readTable, type Table } from "./grid";
import { closeBrace, expand, parse, unfold, type Doc, type Obj, type Span, type Wrap } from "./parse";
import { sketchOf } from "./diagrams";
import { readPlot } from "./plot";
import { byline, citeText, refText } from "./print";
import { THING } from "./seen";

export interface Look { em?: true; bf?: true; tt?: true; sc?: true; ul?: true; so?: true; sup?: true; sub?: true }
/** `from` and `to` are where it is written. A piece the app adds itself, such as “Theorem 1”, has neither: both are -1. */
interface Base extends Span { f: Look; url?: string }
export type Bit = Base & (
  | { k: "text"; t: string }
  | { k: "math"; src: string }
  | { k: "cite"; keys: string[]; src: string; before: string; t: string; after: string }
  | { k: "ref"; keys: string[]; cmd: string; t: string }
  | { k: "note"; bits: Bit[] }
  | { k: "br" }
  /** A command nothing here can read. */
  | { k: "code"; t: string });
export interface Item { ordered: boolean; depth: number; /** Its number, or 0 for a bullet. */ n: number; /** False for a second paragraph of the same point. */ first: boolean }
/** `item` says which point of a list it belongs to. */
export type Block = Span & { item?: Item } & (
  | { k: "title"; title: Bit[]; people: Bit[][]; places: Bit[][]; date: string }
  | { k: "head"; level: number; num: string; label?: string; bits: Bit[] }
  | { k: "para"; bits: Bit[]; look: "" | "abstract" | "quote" | "env" }
  | { k: "eq"; src: string; num: string; labels: string[] }
  | { k: "figure"; num: string; cap: Bit[] | null; label?: string; pics: string[]; plot: boolean; src: string }
  | { k: "table"; num: string; cap: Bit[] | null; label?: string; rows: Table["rows"]; cells: Bit[][][]; src: string }
  | { k: "code"; t: string; /** True for a listing, false for LaTeX that can't be shown. */ listing: boolean }
  | { k: "refs"; items: { key: string; mark: string; bits: Bit[] }[] });

const LOOKS: Partial<Record<Wrap["style"], keyof Look>> = { em: "em", bf: "bf", tt: "tt", sc: "sc", ul: "ul", so: "so", sup: "sup", sub: "sub", h4: "bf" };
const MARK = /[\ue000-\ue003]/;
type Ev = Span & { does(): number | void };

/** `src` already read as `p`, whose first letter is at `off` in the paper. With `one`, everything runs on as a single paragraph. */
function walk(p: Doc, src: string, off: number, d: Doc, from: number, to: number, one: boolean): Block[] {
  const out: Block[] = [], cls = new Map(p.lines.map((l) => [l.pos, l.cls]));
  let bits: Bit[] = [], f: Look = {}, url: string | undefined, item: Item | undefined, wide = false;
  const put = (b: Partial<Bit> & { k: Bit["k"] }, a: number, z: number) => { bits.push({ ...b, f, ...(url ? { url } : {}), from: a < 0 ? -1 : off + a, to: a < 0 ? -1 : off + z } as Bit); };
  const text = (t: string, a: number, z: number) => put({ k: "text", t }, a, z);
  const lineOf = (i: number) => src.lastIndexOf("\n", i - 1) + 1;
  const end = () => {
    const b = trim(bits); bits = [];
    if (!b.length) return;
    const at = b.find((x) => x.from >= 0)?.from ?? -1, c = at < 0 ? "" : cls.get(lineOf(at - off)) ?? "";
    out.push({ k: "para", bits: b, look: wide ? "env" : c === "l-abstract" ? "abstract" : c === "l-quote" ? "quote" : "", ...(item ? { item } : {}), from: at, to: b.findLast((x) => x.to >= 0)?.to ?? -1 });
    if (item) item = { ...item, first: false };
    wide = false;
  };
  const inline = (o: Obj) => {
    const s = src.slice(o.from, o.to);
    if (o.kind === "math") put({ k: "math", src: s }, o.from, o.to);
    else if (o.kind === "cite") { const c = citeText(o.keys!, s, d); put({ k: "cite", keys: o.keys!, src: s, before: c.before, t: c.text, after: c.after }, o.from, o.to); }
    else if (o.kind === "ref") put({ k: "ref", keys: o.keys!, cmd: s, t: refText(o, s, d).text }, o.from, o.to);
    else if (o.kind === "note") { const a = s.indexOf("{"), b = closeBrace(s, a); if (b > 0) put({ k: "note", bits: read(s.slice(a + 1, b - 1), off + o.from + a + 1, d) }, o.from, o.to); }
    else if (o.kind === "macro") {
      const body = expand(s.replace(/\{\}$/, ""), d);
      if (body === null) put({ k: "code", t: s }, o.from, o.to);
      else if (/\\ensuremath/.test(body) || /^\s*\\(mathrm|mathbf|mathcal|mathbb|mathit|operatorname)\b/.test(body)) put({ k: "math", src: body }, o.from, o.to);
      // What it stands for, but as one piece: its letters aren't written here.
      else for (const b of unfold(() => read(body, 0, d), (): Bit[] => [{ k: "code", t: s, f: {}, from: 0, to: 0 } as Bit])) bits.push({ ...b, f: { ...f, ...b.f }, from: off + o.from, to: off + o.to });
    }
  };
  const block = (o: Obj) => {
    const s = src.slice(o.from, o.to), at = { from: off + o.from, to: off + o.to }, cut = (x: Span | null) => x && read(s.slice(x.from, x.to), at.from + x.from, d), label = labelOf(s);
    if (o.kind === "display") out.push({ k: "eq", src: s, num: o.num ?? "", labels: [...s.matchAll(/\\label\{([^}]*)\}/g)].map((m) => m[1]), ...at });
    else if (o.kind === "figure") out.push({ k: "figure", num: o.num ?? "", cap: cut(captionSpan(s)), label, pics: [...s.replace(/(?<!\\)%.*/g, "").matchAll(/\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]*)\}/g)].map((m) => m[1].trim()), plot: !!readPlot(s) || !!sketchOf(s, d)?.code, src: s, ...at });
    else if (o.kind === "table") { const t = readTable(s); out.push({ k: "table", num: o.num ?? "", cap: cut(captionSpan(s)), label, rows: t?.rows ?? [], cells: t?.rows.map((r) => r.cells.map((c) => read(s.slice(c.from, c.to), at.from + c.from, d))) ?? [], src: s, ...at }); }
    else if (o.kind === "title") out.push(titleOf(d, src, at));
    else if (o.kind === "refs") out.push({ k: "refs", ...at, items: d.cited.flatMap((key, i) => { const b = d.bib.get(key); return b ? [{ key, mark: d.numeric ? `[${b.entry ? i + 1 : b.label}]` : "", bits: still(b.entry ? read(reference(b.entry), 0, d) : read(d === p ? src.slice(b.bodyFrom, b.to).trim() : "", 0, d)) }] : []; }) });
  };
  const evs: Ev[] = [
    ...p.objs.filter((o) => o.kind !== "preamble").map((o): Ev => (/^(display|figure|table|title|refs)$/.test(o.kind) && !one ? { from: o.block ? o.dFrom : o.from, to: o.block ? o.dTo : o.to, does: () => { end(); block(o); const l = out.at(-1); if (l && item) { l.item = { ...item, first: false }; } } } : { from: o.from, to: o.to, does: () => (o.kind === "display" ? put({ k: "math", src: src.slice(o.from, o.to) }, o.from, o.to) : inline(o)) })),
    ...p.hides.map((h): Ev => ({ from: h.from, to: h.to, does: () => {
      if (h.bullet !== undefined) {
        end();
        const n = Number(/^(\d+)\.$/.exec(h.bullet)?.[1] ?? 0);
        item = { ordered: !!n, depth: h.depth ?? 1, n, first: true };
        // A point named by its own words, as in a description.
        if (!n && h.bullet !== "•" && h.bullet.trim()) { const was = f; f = { ...f, bf: true }; for (const b of read(h.bullet, 0, d)) bits.push({ ...b, f: { ...b.f, bf: true }, from: -1, to: -1 }); f = was; text(" ", -1, -1); }
      } else if (h.cls === "env") { end(); item = undefined; const was = f; f = { bf: true }; for (const b of read(h.text ?? "", 0, d)) bits.push({ ...b, f: { ...b.f, bf: true }, from: -1, to: -1 }); f = was; if (/^(Abstract|Keywords)$/.test(h.text ?? "")) { wide = true; end(); } else text(". ", -1, -1); }
      else if (h.block) { const s = src.slice(h.from, h.to); if (/\\end\{(itemize|enumerate|description)\}/.test(s)) { end(); item = undefined; } else if (!one || /\n[ \t]*\n/.test(s)) { if (!/^\s*%/.test(s) && /\S/.test(s) && !/^\s*\\label/.test(s)) end(); } }
      else if (h.text === "↵") put({ k: "br" }, h.from, h.to);
      else if (h.text) text(h.text, h.from, h.to);
    } })),
    ...p.joins.map((j): Ev => ({ ...j, does: () => text(" ", j.from, j.to) })),
    ...p.comments.map((c): Ev => ({ ...c, does: () => {} })),
    ...p.code.map((c): Ev => ({ ...c, does: () => {
      const t = src.slice(c.from, c.to), m = /^\\begin\{(verbatim|lstlisting|minted)\*?\}(?:\[[^\]]*\])?(?:\{[^}]*\})?\n?([\s\S]*?)\n?[ \t]*\\end\{\1\*?\}$/.exec(t);
      if (/^\\begin\{comment\}/.test(t)) return;
      if (/^\\verb\W/.test(t)) { const was = f; f = { ...f, tt: true }; put({ k: "text", t: t.slice(6, -1) }, c.from, c.to); f = was; return; }
      if (m || (t.startsWith("\\begin") && t.includes("\n"))) { end(); out.push({ k: "code", t: m ? m[2] : t, listing: !!m, from: off + c.from, to: off + c.to }); }
      else if (t === "\\sep") text(", ", c.from, c.to);
      else put({ k: "code", t }, c.from, c.to);
    } })),
    ...p.wraps.map((w): Ev => ({ from: w.from, to: w.to, does: () => {
      const was = f, link = url, key = LOOKS[w.style], head = /^h[123]$/.test(w.style);
      if (w.style[0] === "h") { end(); item = undefined; }
      if (key) f = { ...f, [key]: !(key === "em" && f.em) || undefined };
      if (w.style === "link") url = closeBraced(src, w.from); else if (w.style === "url") url = src.slice(w.open, w.close);
      run(w.open, w.close);
      f = was; url = link;
      if (head) { const b = trim(bits); bits = []; out.push({ k: "head", level: Number(w.style[1]), num: w.num ?? "", label: w.label, bits: b, from: off + w.open, to: off + w.close }); }
      else if (w.style === "h4") text(" ", -1, -1);
    } })),
    ...(one ? [] : [...p.files, ...p.tails].map((x): Ev => ({ from: x.from, to: x.open, does: () => end() }))),
  ].filter((x) => x.to > from && x.from < to).sort((a, b) => a.from - b.from || b.to - a.to);
  // Each place starts at most a few things, so they are found by where they start.
  const starts = new Map<number, Ev[]>();
  for (const e of evs) starts.set(e.from, [...(starts.get(e.from) ?? []), e]);
  const keys = [...starts.keys()].sort((a, b) => a - b);
  function run(a: number, z: number) {
    let i = a, k = first(keys, a);
    while (i < z) {
      while (k < keys.length && keys[k] < i) k++;
      const next = k < keys.length && keys[k] < z ? keys[k] : z;
      plain(i, next); i = next;
      if (i >= z) break;
      const e = starts.get(i)!.find((x) => x.to <= z);
      k++;
      if (!e) { continue; }
      e.does(); i = Math.max(e.to, i + (e.to === e.from ? 0 : 1));
    }
  }
  function plain(a: number, z: number) {
    let p0 = a;
    const flush = (i: number) => { if (i > p0) text(src.slice(p0, i).replace(/\t/g, " "), p0, i); };
    for (let i = a; i < z; i++) {
      const c = src[i];
      if (MARK.test(c)) { flush(i); end(); const n = /[\ue000\ue002]/.test(c) ? src.indexOf("\n", i) : i; i = n < 0 ? z : Math.min(n, z); p0 = i + 1; }
      else if (c === "\n") { flush(i); p0 = i + 1; if (/^\n[ \t]*(\n|$)/.test(src.slice(i, i + 80)) || /^[ \t]*$/.test(src.slice(lineOf(i), i))) { if (one) text(" ", i, i + 1); else { end(); } } else text(" ", i, i + 1); }
    }
    flush(z);
  }
  run(from, to); end();
  return out;
}
function first(keys: number[], at: number) { let a = 0, b = keys.length; while (a < b) { const m = (a + b) >> 1; if (keys[m] < at) a = m + 1; else b = m; } return a; }
function closeBraced(src: string, at: number) { const a = src.indexOf("{", at), b = closeBrace(src, a); return b > 0 ? src.slice(a + 1, b - 1).replace(/\\([%#&_~])/g, "$1") : undefined; }
/** The label of a float itself, not of its parts. */
const labelOf = (s: string) => [...s.replace(/\\begin\{(subfigure|subtable)\}[\s\S]*?\\end\{\1\}/g, "").matchAll(/\\label\{([^}]*)\}/g)].at(-1)?.[1];
/** The same words, with no place in the paper of their own. */
const still = (bits: Bit[]): Bit[] => bits.map((b) => ({ ...b, from: -1, to: -1 }));
/** Without space at either end, and with no more than one space anywhere. */
function trim(bits: Bit[]): Bit[] {
  const out: Bit[] = [];
  let space = true;
  for (const b of bits) {
    if (b.k !== "text") { space = b.k === "br"; if (b.k === "br") { const l = out.at(-1); if (l?.k === "text" && l.t === " ") out.pop(); } out.push(b); continue; }
    if (b.t.length !== b.to - b.from || b.from < 0) { if (/^ +$/.test(b.t) && space) continue; out.push(b); space = / $/.test(b.t); continue; }
    // Letters written just as they read keep a place each, so a run is cut where spaces are dropped.
    for (const m of b.t.matchAll(/[^ ]+| +/g)) {
      const one = m[0][0] === " ", at = b.from + m.index;
      if (one && space) continue;
      const l = out.at(-1), t = one ? " " : m[0];
      if (l?.k === "text" && l.to === at && l.t.length === l.to - l.from && l.f === b.f && l.url === b.url) { l.t += t; l.to += t.length; } else out.push({ ...b, t, from: at, to: at + t.length });
      space = one;
    }
  }
  for (let l = out.at(-1); l && ((l.k === "text" && !l.t.trim() && !l.t.includes("\u00a0")) || l.k === "br"); l = out.at(-1)) out.pop();
  const l = out.at(-1);
  if (l?.k === "text" && l.t.endsWith(" ")) { const n = l.t.length - l.t.trimEnd().length; if (l.t.length === l.to - l.from) l.to -= n; l.t = l.t.slice(0, -n); }
  return out;
}
function titleOf(d: Doc, src: string, at: Span): Block {
  const get = (f: string) => { const r = d.fields.get(f); return r ? src.slice(r.from, r.to) : null; }, by = byline(get("author") ?? ""), date = get("date")?.trim() ?? "", from = get("affiliation");
  const places = [...by.places, ...(from?.trim() ? from.split(/\\\\(?:\[[^\]]*\])?/).map((x) => x.trim()).filter(Boolean) : [])], line = (x: string) => still(read(x, 0, d));
  return { k: "title", title: line((get("title") ?? "Untitled").replace(/\s*\\\\(\[[^\]]*\])?\s*/g, " ")), people: by.people.map(line), places: places.map(line), date: date === "\\today" ? "" : date, ...at };
}
/** A caption, a cell or a footnote: one run of words starting at `off`. */
export function read(src: string, off: number, d: Doc): Bit[] {
  if (!src.trim()) return [];
  const p = parse(src, undefined, d), l = walk(p, src, off, d, 0, src.length, true);
  return l.flatMap((b, i) => (b.k === "para" ? [...(i ? [{ k: "text", t: " ", f: {}, from: -1, to: -1 } as Bit] : []), ...b.bits] : []));
}
export function blocks(s: string, d: Doc): Block[] {
  return walk(d, s, 0, d, d.bodyFrom, d.bodyTo, false);
}

/** One paragraph's words, with where each letter is written. Formulas, citations and the like are one letter each. */
export interface Line { text: string; at: number[]; to: number[]; /** What it is, for saying so. */ in: "text" | "title" | "caption" | "table" | "note" | "refs" | "heading" }
export function lines(list: Block[]): Line[] {
  const out: Line[] = [];
  const add = (bits: Bit[], where: Line["in"]) => {
    const l: Line = { text: "", at: [], to: [], in: where }, notes: Bit[][] = [];
    const put = (t: string, b: Bit) => { const own = b.k === "text" && t.length === b.to - b.from; for (let i = 0; i < t.length; i++) { l.at.push(own ? b.from + i : b.from); l.to.push(own ? b.from + i + 1 : b.to); } l.text += t; };
    for (const b of bits) { if (b.k === "text") put(b.t, b); else if (b.k === "code") put(b.t, { ...b, k: "text" }); else if (b.k === "br") put(" ", b); else { put(THING, b); if (b.k === "note") notes.push(b.bits); } }
    if (l.text.trim()) out.push(l);
    for (const n of notes) add(n, "note");
  };
  for (const b of list) {
    if (b.k === "title") { add(b.title, "title"); for (const p of b.places) add(p, "title"); }
    else if (b.k === "head") add(b.bits, "heading"); else if (b.k === "para") add(b.bits, "text");
    else if (b.k === "figure" || b.k === "table") { if (b.k === "table") for (const r of b.cells) for (const c of r) add(c, "table"); if (b.cap) add(b.cap, "caption"); }
    else if (b.k === "refs") for (const i of b.items) add(i.bits, "refs");
  }
  return out;
}
/** The bits between two places in the source. Something written as a piece goes with the side it starts on. */
export function part(bits: Bit[], from: number, to: number): Bit[] {
  return bits.flatMap((b): Bit[] => {
    if (b.from < 0) return [];
    if (b.k !== "text" || b.t.length !== b.to - b.from) return b.from >= from && b.from < to ? [b] : [];
    const a = Math.max(from, b.from), z = Math.min(to, b.to);
    return a < z ? [{ ...b, t: b.t.slice(a - b.from, z - b.from), from: a, to: z }] : [];
  });
}
/** A paragraph as it prints: citations and cross-references are spelled out, each letter with the place of the whole. Formulas and footnotes stay one letter each. */
export function flow(bits: Bit[], where: Line["in"]): Line {
  const l: Line = { text: "", at: [], to: [], in: where }, put = (t: string, b: Bit, own = false) => { for (let i = 0; i < t.length; i++) { l.at.push(own ? b.from + i : b.from); l.to.push(own ? b.from + i + 1 : b.to); } l.text += t; };
  for (const b of bits) {
    if (b.k === "text") put(b.t, b, b.from >= 0 && b.t.length === b.to - b.from); else if (b.k === "code" || b.k === "ref") put(b.t, b); else if (b.k === "cite") put(b.before + b.t + b.after, b); else if (b.k === "br") put("\n", b); else put(THING, b);
  }
  return l;
}
