/**
 * The paper as a plan: each section's points, in order, and the figures, tables, equations and quotations that go with them.
 *
 * A point is one sentence about what a paragraph says, kept as a `POINT:` comment under it (`src/notes.ts`).
 * One with no paragraph above it is still to be written. This is pure: every change is given back, not made.
 */
import { captionSpan, has, refSource, type Target } from "./elements";
import { footOf, readNotes, removeNote, changeNote, type Note } from "./notes";
import { closeBrace, type Doc, type Obj, type Span } from "./parse";
import { readPlot, type Change } from "./plot";
import { sketches } from "./diagrams";

export type Sort = "figure" | "graph" | "diagram" | "table" | "equation" | "quotation" | "code";
export const SORTS: [Sort, string][] = [["figure", "Picture"], ["graph", "Graph"], ["diagram", "Diagram"], ["table", "Table"], ["equation", "Equation"], ["quotation", "Quotation"], ["code", "Code"]];
/** Something a point uses, in the paper already or still to be made. */
export interface Thing extends Span { sort: Sort; name: string; obj: Obj | null; planned: Note | null }
export interface Row extends Span {
  /** The point, if one is written. */ note: Note | null;
  /** The first sentence of the paragraph, as LaTeX. */ said: string;
  /** There is a paragraph. */ written: boolean;
  /** Where the paragraph's first words are. */ at: number;
  things: Thing[];
  /** It can be moved without breaking anything around it. */ whole: boolean;
}
export interface Part { region: number; title: string; mark: string; level: number; aim: string; /** Where its first point goes. */ at: number; rows: Row[] }

const MARKS = /[\ue000-\ue003]/, blankLine = (l: string) => !l.trim();
const LIST = /^\s*\\(begin|end)\{(itemize|enumerate|description)\}/, QUOTE = /^\s*\\begin\{(quote|quotation|displayquote)\}/, CODE = /^\s*\\begin\{(verbatim|lstlisting|minted|algorithm|algorithmic)\*?\}/;

const FLOATS = /\\begin\{(figure|table|quote|quotation|equation|align|verbatim|lstlisting)\*?\}[\s\S]*?\\end\{\1\*?\}/g;
/** A paragraph as one run of words, still in LaTeX, without its notes or what floats beside it. */
export const proseOf = (t: string) => t.replace(FLOATS, " ").replace(/(?<!\\)%.*\n?/g, "").replace(/\\(?:begin|end)\{(?:itemize|enumerate|description)\}(?:\[[^\]]*\])?|\\item\b(?:\[[^\]]*\])?|\\label\{[^}]*\}/g, " ").replace(/\s+/g, " ").trim();
const sentence = (t: string) => {
  const x = proseOf(t);
  return (/^.*?(?<!\b(?:e\.g|i\.e|et al|cf|Fig|Figs|Eq|Dr|vs|[A-Z]))[.!?][)'”’]*(?=\s|$)/.exec(x)?.[0] ?? x).trim();
};
function thingOf(s: string, d: Doc, o: Obj): Thing {
  const src = s.slice(o.from, o.to), sort: Sort = o.kind === "table" ? "table" : o.kind === "display" ? "equation" : readPlot(src) ? "graph" : sketches(src, d).length ? "diagram" : "figure";
  const name = o.kind === "table" ? "Table" : o.kind === "display" ? "Equation" : o.num ? "Figure" : sort === "graph" ? "Graph" : sort === "diagram" ? "Diagram" : "Picture";
  return { sort, name: o.num ? `${name} ${o.num}` : name, obj: o, planned: null, from: o.from, to: o.to };
}

export function planOf(s: string, d: Doc): Part[] {
  const end = (i: number) => { const e = s.indexOf("\n", i); return e < 0 ? s.length : e; };
  const notes = new Map(readNotes(s, d).filter((n) => n.own && !n.inside && !n.command).map((n) => [s.lastIndexOf("\n", n.from - 1) + 1, n]));
  const objs = new Map(d.objs.filter((o) => o.block).map((o) => [o.dFrom, o])), heads = new Map(d.wraps.filter((w) => /^h[1-3]$/.test(w.style)).map((w) => [s.lastIndexOf("\n", w.from - 1) + 1, w]));
  const hides = new Map(d.hides.filter((h) => h.block).map((h) => [h.from, h]));
  const parts: Part[] = [{ region: 0, title: "", mark: "", level: 0, aim: "", at: -1, rows: [] }];
  let part = parts[0], cur = null as Row | null, last = null as Row | null, depth = 0, early: Thing[] = [];
  const row = (from: number, to: number, more: Partial<Row> = {}) => { const r: Row = { from, to, note: null, said: "", written: false, at: from, things: early, whole: true, ...more }; early = []; part.rows.push(r); last = r; return r; };
  /** Things with nothing before or after them still have a place of their own. */
  const settle = () => { if (early.length) { const l = early; early = []; row(l[0].from, l.at(-1)!.to, { things: l }); } cur = last = null; };
  const give = (t: Thing, from: number, to: number) => { const r = cur ?? last; if (r) { r.things.push(t); r.to = Math.max(r.to, to); } else { early.push(t); void from; } };
  let p = s.lastIndexOf("\n", Math.max(0, d.bodyFrom - 1)) + 1;
  if (d.bodyFrom) p = end(d.bodyFrom) + 1; else p = 0;
  while (p < d.bodyTo) {
    const e = Math.min(end(p), d.bodyTo), l = s.slice(p, e), h = heads.get(p), o = objs.get(p), n = notes.get(p);
    if (h) {
      settle(); depth = 0;
      const r = d.regions[h.region];
      parts.push((part = { region: h.region, title: r.title, mark: r.mark, level: r.level, aim: "", at: end(h.to), rows: [] }));
      p = Math.max(e, end(h.to)) + 1; continue;
    }
    if (n) {
      const to = n.to;
      if (n.kind === "aim") { part.aim = n.text; if (!part.rows.length) part.at = to; }
      else if (n.kind === "point" && n.tag) {
        const sort = SORTS.find(([k, name]) => n.tag === k || n.tag === name.toLowerCase())?.[0] ?? "figure", t: Thing = { sort, name: SORTS.find(([k]) => k === sort)![1], obj: null, planned: n, from: p, to };
        const r: Row = cur ?? last ?? row(p, to, { at: p }); r.things.push(t); r.to = Math.max(r.to, to);
      } else if (n.kind === "point") {
        const r = n.fold !== null ? cur ?? last : null;
        if (r && !r.note) { r.note = n; r.to = Math.max(r.to, to); } else { cur = null; row(p, to, { note: n }); }
      } else if (cur) cur.to = to; else if (last) last.to = Math.max(last.to, to);
      p = end(to) + 1; continue;
    }
    if (o) {
      const to = end(o.dTo);
      if (o.kind === "title" || o.kind === "refs" || o.kind === "preamble") { if (o.kind === "refs") settle(); else if (o.kind === "title" && part.at < 0) part.at = Math.min(to, d.bodyTo); }
      else give(thingOf(s, d, o), p, Math.min(o.dTo, d.bodyTo));
      p = to + 1; continue;
    }
    if (blankLine(l)) { if (!depth) cur = null; p = e + 1; continue; }
    if (MARKS.test(l)) { settle(); if (!part.rows.length && part.region) part.at = -1; p = e + 1; continue; }
    if (QUOTE.test(l) || CODE.test(l)) {
      const env = (QUOTE.exec(l) ?? CODE.exec(l))![1], quote = QUOTE.test(l), at = s.indexOf(`\\end{${env}`, p), stop = at < 0 ? e : end(at);
      give({ sort: quote ? "quotation" : "code", name: quote ? "Quotation" : "Code", obj: null, planned: null, from: p, to: Math.min(stop, d.bodyTo) }, p, Math.min(stop, d.bodyTo));
      p = stop + 1; continue;
    }
    // Who wrote it isn't a paragraph, however many lines it takes.
    const about = /^\s*\\(?:title|author|date|affil|affiliation|address|email|institute|thanks|keywords|markboth|IEEEpubid)\b\*?\s*(?:\[[^\]]*\]\s*)?/.exec(l);
    if (about) { const open = p + about[0].length, shut = s[open] === "{" ? closeBrace(s, open) : -1; p = Math.max(e, shut > 0 && shut < d.bodyTo ? end(shut) : e) + 1; continue; }
    const li = LIST.exec(l);
    if (li) { if (li[1] === "begin") { cur ??= row(p, e, { written: true, at: p }); depth++; } else depth = Math.max(0, depth - 1); if (cur) cur.to = e; p = e + 1; continue; }
    if (/^\s*\\begin\{(abstract|IEEEkeywords|keywords?)\}/i.test(l)) {
      settle();
      if (/abstract/.test(l)) { part.title ||= "Abstract"; part.at = e; } else { const x = s.indexOf("\\end{", p); if (x > 0) { p = end(x) + 1; continue; } }
      p = e + 1; continue;
    }
    const hide = hides.get(p);
    if (hide || /^\s*\\(begin|end)\{[^}]*\}\s*(\[[^\]]*\]|\{[^}]*\})*\s*$/.test(l)) { if (/\\end\{/.test(l)) cur = null; p = Math.max(e, hide ? end(Math.min(hide.to, d.bodyTo)) : e) + 1; continue; }
    if (/^\s*%/.test(l)) { if (cur) cur.to = e; p = e + 1; continue; }
    if (cur) cur.to = e; else cur = row(p, e, { written: true, at: p + /^\s*/.exec(l)![0].length });
    p = e + 1;
  }
  settle();
  for (const q of parts) for (const r of q.rows) {
    const src = s.slice(r.from, r.to);
    r.said = r.written ? sentence(src) : "";
    r.whole = !MARKS.test(src) && [...src.matchAll(/(?<!\\)%.*|\\(begin|end)\{/g)].reduce((n, m) => n + (m[1] === "begin" ? 1 : m[1] === "end" ? -1 : 0), 0) === 0;
  }
  // A figure or table goes with the first paragraph of its section that mentions it, wherever LaTeX lets it float to.
  for (const q of parts) for (const r of q.rows) r.things = r.things.filter((t) => {
    if (!t.obj || !/^(figure|table)$/.test(t.obj.kind)) return true;
    const own = new Set([...s.slice(t.from, t.to).matchAll(/\\label\{([^}]*)\}/g)].map((m) => m[1])), to = q.rows.find((x) => d.objs.some((k) => k.kind === "ref" && k.from >= x.from && k.to <= x.to && k.keys?.some((y) => own.has(y))));
    if (!to || to === r) return true;
    to.things.push(t); return false;
  });
  for (const q of parts) { q.rows = q.rows.filter((r) => r.written || r.note || r.things.length); for (const r of q.rows) r.things.sort((a, b) => a.from - b.from); }
  return parts.filter((q) => q.region || q.rows.length);
}
/** The words that go with something: a caption, or what was planned. */
export function wordsOf(s: string, t: Thing): string {
  if (t.planned) return t.planned.text;
  const src = s.slice(t.from, t.to), c = t.obj && t.obj.kind !== "display" ? captionSpan(src) : null;
  return c ? src.slice(c.from, c.to).replace(/\\label\{[^}]*\}/g, "").trim() : "";
}

// --- changes ---
const flat = (t: string) => t.replace(/[\ue000-\ue003]/g, "").replace(/\s+/g, " ").trim();
const line = (text: string, sort?: Sort) => `% POINT${sort ? ` [${sort}]` : ""}: ${flat(text)}`.trimEnd();
const emptyAfter = (s: string, i: number) => { const e = s.indexOf("\n", i + 1); return i >= s.length || !s.slice(i + 1, e < 0 ? s.length : e).trim(); };
/** Says what a paragraph's point is, or changes it. Null if there is nothing to do. */
/** New words for a point, with a space after its colon even if there was none. */
const reword = (s: string, n: Note, t: string): Change[] => changeNote(s, n, { text: t }).map((c) => (s[c.from - 1] === ":" && /^\S/.test(c.insert) ? { ...c, insert: ` ${c.insert}` } : c));
export function setPoint(s: string, d: Doc, r: Row, text: string): Change[] | null {
  const t = flat(text);
  if (r.note) return t === r.note.text ? null : !t ? (r.written ? [removeNote(s, r.note)] : dropRow(s, r)) : reword(s, r.note, t);
  if (!t) return null;
  if (!r.written) return [{ from: r.from, to: r.from, insert: `${line(t)}\n` }];
  const at = footOf(s, d, r.at);
  return [{ from: at, to: at, insert: `\n${line(t)}` }];
}
/** A new point after another, or first in its section. */
export function addPoint(s: string, d: Doc, q: Part, after: Row | null, text = ""): Change[] | null {
  const at = after ? after.to : q.at;
  if (at < d.bodyFrom) return null;
  return [{ from: at, to: at, insert: `\n\n${line(text)}${emptyAfter(s, at) ? "" : "\n"}` }];
}
/** Takes out a point that has no paragraph, with anything planned for it. */
export function dropRow(s: string, r: Row): Change[] {
  let { from, to } = r;
  while (to < s.length && /[ \t\n]/.test(s[to]) && !MARKS.test(s[to])) to++;
  if (to >= s.length || MARKS.test(s[to]) || s.startsWith("\\end{", to)) { to = r.to; while (from > 0 && /[ \t\n]/.test(s[from - 1])) from--; } else to = s.lastIndexOf("\n", to - 1) + 1;
  return [{ from, to, insert: "" }];
}
/** Plans something to go with a paragraph. */
export const addThing = (r: Row, sort: Sort, text = ""): Change[] => [{ from: r.to, to: r.to, insert: `\n${line(text, sort)}` }];
export const setThing = (s: string, t: Thing, text: string): Change[] | null => (!t.planned || flat(text) === t.planned.text ? null : reword(s, t.planned, flat(text)));
export const dropThing = (s: string, t: Thing): Change[] => (t.planned ? [removeNote(s, t.planned)] : []);
/** Refers to something at the end of a paragraph, before its full stop. Null where the paragraph doesn't end in words. */
export function addRef(s: string, d: Doc, r: Row, t: Target): { changes: Change[]; label: string } | null {
  if (!r.written) return null;
  let at = Math.min(footOf(s, d, r.at), r.to);
  // Back over notes and comments under it, to its last line of words.
  for (;;) {
    const from = Math.max(r.at, s.lastIndexOf("\n", at - 1) + 1), l = s.slice(from, at), words = l.replace(/(?<!\\)%.*$/, "").trimEnd();
    if (words.trim()) { if (/^\s*\\(begin|end)\{/.test(l)) return null; at = from + words.length; break; }
    if (from <= r.at) return null;
    at = from - 1;
  }
  if (/[.!?:;,]$/.test(s.slice(r.at, at)) && s[at - 2] !== "\\") at--;
  // Not inside maths, a citation or anything else that is drawn whole.
  if (d.objs.some((o) => o.from < at && at < o.to)) return null;
  const label = t.label ?? t.fresh!.label;
  return { label, changes: [...(t.fresh ? [{ from: t.fresh.at, to: t.fresh.at, insert: `\\label{${label}}` }] : []), { from: at, to: at, insert: ` (see ${refSource(t, label, "see ", has(s, d, "cleveref")).insert})` }].sort((a, b) => a.from - b.from) };
}
/** Moves a paragraph, with its point and what sits under it, to before another or to the end of a section. */
export function moveRow(s: string, d: Doc, r: Row, q: Part, before: Row | null): Change[] | null {
  if (!r.whole || r === before) return null;
  const tail = q.rows.at(-1) ?? null, k = before ? q.rows.indexOf(before) : q.rows.length;
  if (q.rows[k - 1] === r || (!before && tail === r)) return null;
  const at = before ? before.from : tail ? tail.to : q.at, block = s.slice(r.from, r.to).replace(/\s+$/, "");
  if (at < d.bodyFrom || (at > r.from && at < r.to)) return null;
  const put: Change = before ? { from: at, to: at, insert: `${block}\n\n` } : { from: at, to: at, insert: `\n\n${block}${emptyAfter(s, at) ? "" : "\n"}` }, cut = dropRow(s, r)[0];
  // The empty lines around it belong to whichever side the new place isn't on.
  if (cut.from < put.from && put.from < cut.to) cut.to = put.from;
  if (cut.from < put.from && put.from === cut.to && !before) cut.to = r.to;
  if (put.from < r.from && put.from > cut.from) { cut.from = r.from; cut.to = r.to; }
  return [cut, put].sort((a, b) => a.from - b.from || a.to - b.to);
}
/** An empty line above a point for its paragraph to go on, and where that is. */
export function startWriting(s: string, r: Row): { changes: Change[]; caret: number } {
  const up = s.lastIndexOf("\n", r.from - 2) + 1, above = s.slice(up, Math.max(up, r.from - 1)), two = s.slice(s.lastIndexOf("\n", up - 2) + 1, Math.max(0, up - 1));
  if (blankLine(above) && blankLine(two) && !MARKS.test(two)) return { changes: [], caret: up };
  return { changes: [{ from: r.from, to: r.from, insert: "\n" }], caret: r.from };
}
