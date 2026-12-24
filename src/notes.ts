/**
 * Tasks, notes and suggested edits, kept in the paper as LaTeX comments so they never print:
 *
 *     % TODO(Ana) [source]: Who measured this first?
 *     %   | nearly constant
 *     %   > Try Huygens, 1673.
 *
 *     % EDIT: Shorter.
 *     %   - in order to
 *     %   + to
 *
 *     % POINT: Period barely changes for small swings.
 *     % POINT [figure]: Period against angle
 *
 * They sit straight under the paragraph they are about. `|` quotes the words a note is on, `-` and `+`
 * are the words before and after an edit, `>` is a reply, and [x] marks a task as done.
 * A point is what a paragraph says, and one with nothing written above it is still to be written. With a kind, it is something still to be made.
 * This reads and writes that, and reads what other packages use. It is pure: every change is given back, not made.
 */
import { runs, WORD } from "./diff";
import { closeBrace, regionAt, type Doc, type Span, type Wrap } from "./parse";
import type { Change } from "./plot";

export type Kind = "note" | "todo" | "aim" | "edit" | "point";
export interface Reply { by: string; text: string }
/** Shaped like a Wrap: `open` to `close` is what it says, and `to` is the end of the lines under it. */
export interface Note extends Wrap {
  kind: Kind; label: string; tag: string; done: boolean; by: string; text: string;
  /** The words it is about, as they were. */ quote: string | null;
  /** The new words, for an edit. */ now: string | null;
  replies: Reply[];
  /** Where those words are, if they are still there. */ on: Span | null;
  /** On a line of its own. */ own: boolean;
  /** Inside a figure, table or equation, which is drawn whole. */ inside: boolean;
  /** Written with a command that prints, not a comment. */ command: boolean;
  /** The start of the paragraph whose margin has its flag, or null if it is drawn as a line of its own. */ host: number | null;
  /** Where its hidden lines begin, if they are out of sight. They end at `to`. */ fold: number | null;
}
export const TAGS: [tag: string, name: string, what: string][] = [["", "To do", "Anything else"], ["source", "Find a source", "Find a reference"], ["check", "Check a fact", "Confirm a fact or number"], ["expand", "Write more", "Write more here"], ["reword", "Reword", "Say it better"], ["ask", "Ask someone", "A question for someone"]];
export const tagName = (t: string) => TAGS.find(([k]) => k === t)?.[1] ?? t[0].toUpperCase() + t.slice(1);
const NAMES: Record<Kind, string> = { note: "Note", todo: "To do", aim: "Aim", edit: "Suggested edit", point: "Point" };

const HEAD = /^(%+[ \t]*)(?:(NOTE|AIM|POINT|EDIT|TODO|FIXME|XXX|Todo|todo)(?:\(([^)\n]*)\))?((?:[ \t]*\[[^\]\n]*\])*)[ \t]*:|(TODO|FIXME|XXX)(?![\w:(]))[ \t]?/;
const UNDER = /^[ \t]*%+[ \t]{2,}([|>+-])(?:\(([^)\n]*)\))?(?:[ \t](.*)|[ \t]*)$/;
const MARKS = /[\ue000-\ue003]/, ALL_MARKS = /[\ue000-\ue003]/g;
const flat = (t: string) => t.replace(ALL_MARKS, "").replace(/\s+/g, " ").trim();
const lineStart = (s: string, i: number) => s.lastIndexOf("\n", i - 1) + 1, lineEnd = (s: string, i: number) => { const e = s.indexOf("\n", i); return e < 0 ? s.length : e; };

/** Reads the head of one comment. */
function head(c: string) {
  const m = HEAD.exec(c);
  if (!m) return null;
  const word = m[2] ?? m[5], marks = [...(m[4] ?? "").matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].trim()), kind: Kind = word === "NOTE" ? "note" : word === "AIM" ? "aim" : word === "POINT" ? "point" : word === "EDIT" ? "edit" : "todo";
  return { size: m[0].length, lead: m[1], word, kind, by: (m[3] ?? "").trim(), done: marks.some((x) => /^x$/i.test(x)), tag: marks.find((x) => x && !/^x$/i.test(x))?.toLowerCase() ?? "" };
}
function writeHead(lead: string, word: string, n: Pick<Note, "by" | "done" | "tag">) { return `${lead}${word}${n.by ? `(${n.by})` : ""}${n.done ? " [x]" : ""}${n.tag ? ` [${n.tag}]` : ""}: `; }

/** Finds words in a stretch of the text, however its lines are broken. The last place wins, as the nearest to the note. */
export function places(s: string, words: string, from: number, to: number): Span[] {
  const w = flat(words);
  if (!w) return [];
  const re = new RegExp(w.split(" ").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g");
  // Comments are blanked, so a note can't be about the words of another note.
  const body = s.slice(from, to).replace(/(?<!\\)%[^\n]*/g, (c) => "\ue000".repeat(c.length));
  return [...body.matchAll(re)].filter((m) => !/\n[ \t]*\n/.test(m[0])).map((m) => ({ from: from + m.index, to: from + m.index + m[0].length }));
}
/** The paragraph a line follows on from, looking up past other comments. */
function above(s: string, at: number, stop: number): Span {
  let a = lineStart(s, at);
  while (a > stop) { const p = lineStart(s, a - 1), l = s.slice(p, a - 1); if (!l.trim() || MARKS.test(l)) break; a = p; }
  return { from: Math.max(a, stop), to: lineStart(s, at) };
}
function locate(s: string, d: Doc, words: string, at: number): Span | null {
  const near = above(s, at, d.bodyFrom), hit = places(s, words, near.from, near.to).at(-1);
  if (hit) return hit;
  // The paragraph may have been split since, leaving the words in the one before.
  let b = near.from;
  while (b > d.bodyFrom && /\s/.test(s[b - 1])) b--;
  const prev = above(s, b, d.bodyFrom), close = places(s, words, prev.from, b).at(-1);
  return close ?? (flat(words).length >= 12 ? places(s, words, d.regions[regionAt(d, at)].from, near.from).at(-1) ?? null : null);
}

/** Whether there are words straight above a point, so that it is about a paragraph and not waiting for one. */
function written(s: string, d: Doc, n: Note): boolean {
  for (let a = lineStart(s, n.from); a > d.bodyFrom; ) {
    const e = a - 1, l = s.slice((a = lineStart(s, e)), e);
    if (!l.trim() || MARKS.test(l) || /^\s*\\(begin\{(?!document)|part\b|chapter\b|(sub)*section\b|input\b|include\b|maketitle\b)/.test(l)) return false;
    if (!/^\s*(%|\\label\{[^}]*\}\s*$|\\end\{(figure|table|wrapfigure)\*?\})/.test(l)) return a >= d.bodyFrom;
    const f = /^\s*\\end\{(\w+\*?)\}/.exec(l);
    if (f) { const b = s.lastIndexOf(`\\begin{${f[1]}}`, a); if (b < d.bodyFrom) return false; a = lineStart(s, b); }
  }
  return false;
}
/** The paragraph beside which a note shows its flag. Null if there is only something drawn whole, or nothing, above it. */
function hostOf(s: string, d: Doc, n: Note): number | null {
  if (n.kind === "aim" || n.kind === "point" || n.inside || n.command || n.from < d.bodyFrom) return null;
  const drawn = (x: number) => d.objs.some((o) => o.block && o.dFrom <= x && x <= o.dTo) || d.hides.some((h) => h.block && h.from <= x && x <= h.to), up = (a: number) => lineStart(s, a - 1), remark = (a: number) => /^\s*%/.test(s.slice(a, lineEnd(s, a)));
  const top = above(s, n.from, d.bodyFrom).from;
  let a = lineStart(s, n.from);
  if (n.own) do { if (a <= top) return null; a = up(a); } while (remark(a));
  if (drawn(a) || drawn(lineEnd(s, a)) || !s.slice(a, lineEnd(s, a)).trim() || MARKS.test(s.slice(a, lineEnd(s, a)))) return null;
  if (n.on) a = lineStart(s, n.on.from);
  const first = (x: number) => /^\s*\\(item|begin|end|part|chapter|(sub)*section)\b/.test(s.slice(x, lineEnd(s, x)));
  while (a > top && !first(a)) { const b = up(a); if (b < d.bodyFrom || drawn(b) || remark(b) || !s.slice(b, a).trim() || MARKS.test(s.slice(b, a)) || /^\s*\\(begin|end)\{/.test(s.slice(b, a))) break; a = b; }
  return drawn(a) ? null : a;
}

const cache = new WeakMap<Doc, { s: string; list: Note[] }>();
export function readNotes(s: string, d: Doc): Note[] {
  const had = cache.get(d);
  if (had?.s === s) return had.list;
  const out: Note[] = [], taken = new Set<number>();
  const read = (from: number, inside: boolean) => {
    if (taken.has(from)) return;
    const end = lineEnd(s, from), h = head(s.slice(from, end));
    if (!h) return;
    const own = !s.slice(lineStart(s, from), from).trim();
    const n: Note = { from, open: from + h.size, close: end, to: end, style: "plain", region: regionAt(d, from), kind: h.kind, label: h.kind === "todo" ? tagName(h.tag) : h.kind === "point" && h.tag ? `Planned ${h.tag}` : NAMES[h.kind], tag: h.tag, done: h.done, by: h.by, text: s.slice(from + h.size, end).trim(), quote: null, now: null, replies: [], on: null, own, inside, command: false, host: null, fold: null };
    let was: string | null = null;
    if (own) for (let p = end + 1; p < s.length; ) {
      const e = lineEnd(s, p), m = UNDER.exec(s.slice(p, e));
      if (!m) break;
      const t = (m[3] ?? "").trim();
      if (m[1] === "|") n.quote = t; else if (m[1] === "-") was = t; else if (m[1] === "+") n.now = t; else n.replies.push({ by: (m[2] ?? "").trim(), text: t });
      taken.add(s.indexOf("%", p)); n.to = e; p = e + 1;
    }
    if (n.kind === "edit") { n.quote = was; if (was !== null) n.now ??= ""; }
    if (n.quote && !inside && from >= d.bodyFrom) n.on = locate(s, d, n.quote, from);
    n.host = hostOf(s, d, n);
    if (n.host !== null || drawnIn(n) || (n.kind === "point" && own && !inside && !n.tag && from >= d.bodyFrom && written(s, d, n))) n.fold = own ? (lineStart(s, from) || null) && lineStart(s, from) - 1 : from - /[ \t]*$/.exec(s.slice(lineStart(s, from), from))![0].length;
    if (n.fold === null) n.host = null;
    out.push(n);
  };
  for (const c of d.comments) read(c.from, false);
  for (const o of d.objs) if (/^(figure|table|display)$/.test(o.kind)) {
    const src = s.slice(o.from, o.to);
    if (!/\\begin\{(verbatim|lstlisting|minted)/.test(src)) for (const m of src.matchAll(/(?<!\\)%[^\n]*/g)) read(o.from + m.index, true);
  }
  for (const n of commands(s, d)) out.push(n);
  out.sort((a, b) => a.from - b.from);
  cache.set(d, { s, list: out });
  return out;
}

/** Comments made with commands: todonotes, the changes package, and the \name{…} macros people write for each other. */
function commands(s: string, d: Doc): Note[] {
  const people = new Map<string, string>(), out: Note[] = [];
  for (const [name, def] of d.defs) if (def.nargs === 1 && def.opt === undefined && /\\(textcolor|color|marginpar|todo|colorbox|fbox)\b|\[/.test(def.body)) {
    const m = /(?:^|[[{\s])([\p{L}][\p{L} .-]{0,24}):\s*\}?\s*\{?#1/u.exec(def.body);
    if (m) people.set(name, m[1].trim());
  }
  const changes = /\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\bchanges\b[^}]*\}/.test(s.slice(0, d.bodyFrom)), names = ["todo", "missingfigure", "added", "deleted", "replaced", ...(changes ? ["comment"] : []), ...people.keys()];
  const hidden = [...d.comments, ...d.code.filter((c) => s.slice(c.from, c.to).startsWith("\\begin") && c.to > lineEnd(s, c.from))];
  const re = new RegExp(`(?<!\\\\)%[^\\n]*|\\\\(${names.join("|")})(?![a-zA-Z])\\*?\\s*(\\[[^\\]]*\\])?\\s*(?=\\{)`, "g");
  re.lastIndex = d.bodyFrom;
  for (let m; (m = re.exec(s)) && m.index < d.bodyTo; ) {
    const from = m.index, name = m[1];
    if (!name || hidden.some((h) => h.from <= from && from < h.to)) continue;
    const a = from + m[0].length, b = closeBrace(s, a, d.bodyTo);
    if (b < 0) continue;
    const arg = s.slice(a + 1, b - 1), id = /\b(?:id|author)\s*=\s*\{?([^,\]}]+)/.exec(m[2] ?? "")?.[1].trim() ?? "", second = name === "replaced" ? closeBrace(s, b, d.bodyTo) : b;
    if (second < 0) continue;
    const change = name === "added" || name === "deleted" || name === "replaced", o = d.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= from && from < x.to);
    const kind: Kind = change ? "edit" : "todo", why = change ? /\bcomment\s*=\s*\{([^}]*)\}/.exec(m[2] ?? "")?.[1] ?? "" : arg.trim();
    out.push({ from, open: a + 1, close: b - 1, to: second, style: "plain", region: regionAt(d, from), kind, label: change ? NAMES.edit : "To do", tag: "", done: false, by: people.get(name) ?? id, text: why, quote: name === "added" ? "" : name === "deleted" ? arg : name === "replaced" ? s.slice(b + 1, second - 1) : null, now: change ? (name === "deleted" ? "" : arg) : null, replies: [], on: change ? { from, to: second } : null, own: false, inside: !!o, command: true, host: null, fold: null });
    re.lastIndex = second;
  }
  return out;
}

/** Whether an edit is drawn on the words themselves, with no line of its own. */
export const drawnIn = (n: Note) => n.kind === "edit" && !n.command && n.own && !n.inside && !!n.on && n.now !== null;
/** The end of a paragraph and of any notes under it: where the next note goes. */
export function footOf(s: string, d: Doc, at: number): number {
  let e = lineEnd(s, at);
  if (s.slice(lineStart(s, at), e).trim()) while (e < d.bodyTo) {
    const l = s.slice(e + 1, lineEnd(s, e + 1));
    if (e + 1 >= s.length || !l.trim() || MARKS.test(l) || /^\s*\\(begin|end|item|part|chapter|section|subsection|subsubsection|paragraph|input|include|bibliography|bibliographystyle|printbibliography|maketitle|appendix)\b/.test(l)) break;
    e = lineEnd(s, e + 1);
  }
  return Math.min(e, d.bodyTo);
}

/** The words a selection means: whole commands, in one paragraph. With nothing selected, the sentence the cursor is in. */
export function wordsAt(s: string, d: Doc, from: number, to: number): Span | null {
  const block = (x: number) => d.objs.find((o) => o.block && o.from <= x && x < o.to);
  if (block(from) || from < d.bodyFrom || to > d.bodyTo || d.comments.some((c) => c.from < from && from <= c.to)) return null;
  const a0 = lineStart(s, from), foot = footOf(s, d, from), stop = d.comments.find((c) => c.from >= from && c.from < foot)?.from ?? foot;
  if (from === to) {
    const para = above(s, a0, d.bodyFrom), top = Math.max(para.from, ...[...s.slice(para.from, foot).matchAll(/\\(?:item\b(?:\[[^\]]*\])?|begin\{[^}]*\}|(?:sub)*section\*?\{[^\n]*\}(?:\\label\{[^}]*\})?)\s*/g)].map((m) => para.from + m.index + m[0].length).filter((x) => x <= from), ...d.comments.filter((c) => c.to < from).map((c) => c.to + 1));
    const ends = [...s.slice(top, stop).matchAll(/(?<!\b(?:e\.g|i\.e|et al|cf|Fig|Figs|Eq|Dr|vs|[A-Z]))[.!?][)'”’]*(?=\s|$)/g)].map((m) => top + m.index + m[0].length).filter((x) => !d.objs.some((o) => o.from < x && x < o.to));
    const cuts = [top, ...ends, stop], k = cuts.findIndex((x, i) => i + 1 < cuts.length && x <= to && to <= cuts[i + 1] && !!s.slice(x, cuts[i + 1]).trim());
    if (k < 0) return null;
    from = cuts[k]; to = cuts[k + 1];
  }
  to = Math.min(to, stop);
  const gap = /\n[ \t]*\n/.exec(s.slice(from, to));
  if (gap) to = from + gap.index;
  const trim = () => { while (from < to && /\s/.test(s[from])) from++; while (to > from && /\s/.test(s[to - 1])) to--; };
  trim();
  // Half a word is never what is meant.
  const letter = (x: number) => /[\p{L}\p{N}]/u.test(s[x] ?? ""), inside = (x: number) => letter(x - 1) && letter(x) && !/\\[a-zA-Z]*$/.test(s.slice(Math.max(0, x - 30), x));
  while (from > a0 && inside(from)) from--;
  while (to < stop && inside(to)) to++;
  for (let again = true; again; ) {
    again = false;
    for (const w of [...d.wraps, ...d.objs.filter((o) => !o.block), ...d.hides.filter((h) => !h.block), ...d.code] as (Span | Wrap)[]) if (w.from < to && w.to > from && !(from <= w.from && w.to <= to)) {
      if ("open" in w && w.open <= from && to <= w.close) continue;
      from = Math.min(from, w.from); to = Math.max(to, w.to); again = true;
    }
  }
  trim();
  return to > from && !MARKS.test(s.slice(from, to)) ? { from, to } : null;
}
/** Widens a choice of words until they are found only once in their paragraph. */
function alone(s: string, d: Doc, at: Span): Span {
  const near = { from: above(s, at.from, d.bodyFrom).from, to: footOf(s, d, at.to) };
  let { from, to } = at;
  for (let i = 0; i < 12 && places(s, s.slice(from, to), near.from, near.to).length > 1; i++) {
    const back = /\S+\s+$/.exec(s.slice(near.from, from)), on = /^\s*\S+/.exec(s.slice(to, near.to)), want = back ? { from: from - back[0].length, to } : on ? { from, to: to + on[0].length } : null;
    const next = want && wordsAt(s, d, want.from, want.to);
    if (!next || (next.from >= from && next.to <= to)) break;
    ({ from, to } = next);
  }
  return { from, to };
}

export interface Fresh { kind: Kind; text: string; tag?: string; by?: string; /** The words it is about. */ on?: Span | null; /** What an edit would make them. */ now?: string }
const tidyTag = (t: string) => flat(t).replace(/[[\]]/g, "").toLowerCase(), tidyBy = (t: string) => flat(t).replace(/[()]/g, "");
/** The change that adds a note under the paragraph at `at`, and where its words will start. */
export function addNote(s: string, d: Doc, at: number, f: Fresh): { change: Change; caret: number } {
  const on = f.on ? alone(s, d, f.on) : null, o = d.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= at && at <= x.to), foot = o ? footOf(s, d, Math.max(o.from, o.to - 1)) : footOf(s, d, on?.to ?? at);
  // A whole equation or figure is followed at once, before any words that carry straight on.
  let end = o ? lineEnd(s, o.to) : foot;
  if (o) while (end < d.bodyTo) { const e = lineEnd(s, end + 1); if (e <= end || !/^\s*%/.test(s.slice(end + 1, e))) break; end = e; }
  end = Math.max(Math.min(end, d.bodyTo), d.bodyFrom);
  const lead = writeHead("% ", { note: "NOTE", todo: "TODO", aim: "AIM", edit: "EDIT", point: "POINT" }[f.kind], { by: tidyBy(f.by ?? ""), done: false, tag: tidyTag(f.tag ?? "") });
  const was = on ? flat(s.slice(on.from, on.to)) : "", under = !on ? "" : f.kind === "edit" ? `\n%   - ${was}\n%   + ${flat(s.slice(on.from, f.on!.from) + (f.now ?? "") + s.slice(f.on!.to, on.to))}`.trimEnd() : `\n%   | ${was}`;
  const blank = !s.slice(lineStart(s, end), end).trim(), from = blank ? lineStart(s, end) : end, pre = blank ? "" : "\n";
  return { change: { from, to: end, insert: `${pre}${lead}${flat(f.text)}${under}` }, caret: from + pre.length + lead.length + flat(f.text).length };
}
/** The change that takes a note out, leaving the paper to print as it did. */
export function removeNote(s: string, n: Note): Change {
  if (n.command) { const gap = /\s/.test(s[n.from - 1] ?? "\n") && /[\s.,;:!?)]/.test(s[n.to] ?? "\n") && s[n.from - 1] !== "\n"; return { from: n.from - (gap ? 1 : 0), to: n.to, insert: "" }; }
  const a = lineStart(s, n.from);
  if (!n.own) { const b = /[ \t]+$/.exec(s.slice(a, n.from))?.[0].length ?? 0; return b ? { from: n.from - b, to: n.to, insert: "" } : { from: n.from, to: n.to, insert: "%" }; }
  if (a && !MARKS.test(s.slice(lineStart(s, a - 1), a))) return { from: a - 1, to: n.to, insert: "" };
  return { from: a, to: s[n.to] === "\n" && !MARKS.test(s[n.to + 1] ?? "") ? n.to + 1 : n.to, insert: "" };
}
/** The changes that alter what a note says about itself. */
export function changeNote(s: string, n: Note, to: { done?: boolean; tag?: string; text?: string; reply?: Reply }): Change[] {
  const out: Change[] = [];
  if (n.command) return to.text === undefined ? [] : [{ from: n.open, to: n.close, insert: flat(to.text) }];
  if (to.done !== undefined || to.tag !== undefined) {
    const h = head(s.slice(n.from, n.close))!;
    out.push({ from: n.from, to: n.open, insert: writeHead(h.lead, h.word, { by: n.by, done: to.done ?? n.done, tag: tidyTag(to.tag ?? n.tag) }) });
  }
  if (to.text !== undefined) out.push({ from: n.open, to: n.close, insert: flat(to.text) });
  if (to.reply) out.push({ from: n.to, to: n.to, insert: `\n%   >${to.reply.by ? `(${tidyBy(to.reply.by)})` : ""} ${flat(to.reply.text)}` });
  return out;
}
/** What an edit does to the words, a word at a time, so the lines stay as they are broken. */
export function wording(s: string, n: Note): Change[] {
  if (!n.on || n.now === null) return [];
  const { from, to } = n.on;
  if (!n.now) { const sp = s[from - 1] === " " && /^(?:[\s.,;:!?)]|$)/.test(s.slice(to, to + 1)); return [{ from: from - (sp ? 1 : 0), to, insert: "" }]; }
  const a = s.slice(from, to).match(WORD) ?? [], b = n.now.match(WORD) ?? [], same = (w: string) => (/^\s+$/.test(w) ? " " : w), out: Change[] = [];
  let p = from, i = 0, j = 0;
  for (const r of runs(a.map(same), b.map(same))) {
    const last = out.at(-1), joined = last && last.to === p ? last : null;
    if (r.s < 0) { const t = a.slice(i, i + r.n).join(""); i += r.n; if (joined) joined.to = p + t.length; else out.push({ from: p, to: p + t.length, insert: "" }); p += t.length; }
    else if (r.s) { const t = b.slice(j, j + r.n).join(""); j += r.n; if (joined) joined.insert += t; else out.push({ from: p, to: p, insert: t }); }
    else { p += a.slice(i, i + r.n).join("").length; i += r.n; j += r.n; }
  }
  // Changes on both sides of a single space read better as one.
  return out.reduce<Change[]>((l, c) => { const b = l.at(-1); if (b && c.from > b.to && /^\s+$/.test(s.slice(b.to, c.from))) { const gap = s.slice(b.to, c.from); b.insert += gap + c.insert; b.to = c.to; } else l.push({ ...c }); return l; }, []);
}
/** Puts an edit's new words in, and takes the note out. */
export function acceptEdit(s: string, n: Note): Change[] | null {
  if (n.kind !== "edit" || !n.on || n.now === null) return null;
  if (n.command) return n.now ? [{ from: n.from, to: n.to, insert: n.now }] : [removeNote(s, n)];
  return [...wording(s, n), removeNote(s, n)];
}
/** Leaves the words as they were. */
export function rejectEdit(s: string, n: Note): Change[] { return n.command && n.quote ? [{ from: n.from, to: n.to, insert: n.quote }] : [removeNote(s, n)]; }
/** Turns a comment that prints into a task that doesn't. */
export function quieten(s: string, d: Doc, n: Note): Change[] {
  const gone = removeNote(s, n), at = Math.max(d.bodyFrom, n.from), add = addNote(s, d, at, { kind: "todo", text: n.text, by: n.by }).change;
  // On its own in a line or paragraph, it is simply rewritten where it is.
  if (!s.slice(lineStart(s, n.from), n.from).trim() && !s.slice(n.to, lineEnd(s, n.to)).trim()) return [{ from: n.from, to: n.to, insert: add.insert.trim() }];
  return [gone, add].sort((x, y) => x.from - y.from);
}
/** Whether typing here would go into the lines hidden under a note. Gives the place it should go instead. */
export function outOf(list: Note[], at: number): number {
  for (let again = true; again; ) {
    again = false;
    for (const n of list) if (!n.command && !n.inside) { const a = n.fold ?? n.close; if (n.to > a && at > a && at <= n.to) { at = a; again = true; } }
  }
  return at;
}
/** The fewest whole words that carry a change of wording, so that edits near each other don't share any. */
export function narrow(s: string, d: Doc, on: Span, now: string): { on: Span; now: string } {
  const was = s.slice(on.from, on.to), x: string[] = was.match(WORD) ?? [], y: string[] = now.match(WORD) ?? [], size = (l: string[]) => l.reduce((n, w) => n + w.length, 0);
  let a = 0, b = 0;
  while (a < x.length && a < y.length && x[a] === y[a]) a++;
  while (b < x.length - a && b < y.length - a && x[x.length - 1 - b] === y[y.length - 1 - b]) b++;
  // Words added between two others are shown beside the one before them, or the one after.
  const bare = () => !x.slice(a, x.length - b).join("").trim();
  while (a && bare()) a--;
  while (b && bare()) b--;
  // A space that both begin or end with belongs to neither.
  const blank = (i: number, j: number) => x[i] === y[j] && !x[i]?.trim(), more = () => x.length - a - b > 1 && y.length - a - b > 1;
  while (more() && blank(x.length - 1 - b, y.length - 1 - b)) b++;
  while (more() && blank(a, a)) a++;
  const from = on.from + size(x.slice(0, a)), to = on.to - size(x.slice(x.length - b)), at = wordsAt(s, d, from, to);
  if (!at || at.from < on.from || at.to > on.to || at.from > from || at.to < to) return { on, now };
  return { on: at, now: s.slice(at.from, from) + now.slice(from - on.from, now.length - (on.to - to)) + s.slice(to, at.to) };
}
