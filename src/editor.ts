/**
 * The writing surface. The document is always the real .tex source; everything
 * here is drawing on top of it, plus keyboard behaviour that respects LaTeX.
 */
import { defaultKeymap, history, historyKeymap, deleteCharBackward, deleteCharForward } from "@codemirror/commands";
import { Annotation, EditorSelection, EditorState, Prec, StateEffect, StateField, type Range, type SelectionRange, type Text, type Transaction, type TransactionSpec } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, keymap, WidgetType, type Command, type DecorationSet } from "@codemirror/view";
import { caret } from "./caret";
import { modeOf, modes } from "./mode";
import { MARKS } from "./project";
import { parse, regionAt, wrapAt, type Doc, type Hole, type Obj, type Span, type Wrap } from "./parse";
import type { Change } from "./plot";
import { sketchOf } from "./diagrams";
import { drawnIn, outOf, readNotes, wording, type Note } from "./notes";
import { drawObj, el, objName, richText, spoken, tightenRoots } from "./render";

export interface Field extends Span { label: string }
/** What the right column is showing. */
export interface Session extends Span {
  uid: number;
  kind: Obj["kind"] | "heading";
  title: string;
  note?: string;
  fields: Field[];
  key?: string;
}
export interface Model { doc: Doc; session: Session | null; dismissed: number | null; /** The note being written in the text, which stays in sight until the cursor leaves it. */ pen: number | null; deco: DecorationSet; atomic: DecorationSet }

export const fromPanel = Annotation.define<boolean>();
/** A change worked out in full already, which the guard should leave as it is. */
export const exact = Annotation.define<boolean>();
/** A formula just started by typing, still holding its example. */
export const example: { on: boolean; cancel(as: string): void } = { on: false, cancel: () => {} };
/** Every task, note and suggested edit in the paper. */
export const notesIn = (state: EditorState): Note[] => { const { doc, pen } = state.field(model); return shown(readNotes(state.doc.toString(), doc), pen); };
const shown = (list: Note[], pen: number | null) => (pen === null ? list : list.map((n) => (n.from === pen ? { ...n, host: null, fold: null } : n)));
/** The ones written as comments in the text, whose commands and hidden lines are protected. */
const memos = (state: EditorState): Note[] => notesIn(state).filter((n) => !n.command && !n.inside);
/** What the marks for notes do when they are used: tick a task, or show one in the list. */
export const noteDesk: { tick(from: number): void; show(from: number): void } = { tick: () => {}, show: () => {} };
const openKey = StateEffect.define<{ obj: Obj; key: string }>();
const closeIt = StateEffect.define<null>();
/** Moves the cursor without opening the column. */
export const quietly = StateEffect.define<null>();

const HOLES = new Set(["math", "display", "cite", "ref", "figure", "table", "note", "macro"]);
const LEVEL = ["", "Section", "Subsection", "Subsubsection", "Paragraph"];
let nextUid = 1;

class ObjWidget extends WidgetType {
  constructor(readonly o: Obj, readonly src: string, readonly key: string, readonly open: number | null, readonly d: Doc, readonly field: (f: string) => string | null) { super(); }
  eq(w: ObjWidget) { return w.key === this.key && w.open === this.open; }
  toDOM(view: EditorView) {
    const n = drawObj(this.o, this.src, this.d, this.field, this.open);
    if (this.open !== null) n.classList.add("open");
    n.dataset.r = String(this.o.region);
    if (!this.o.block) { const glue = el("span", "tex"); glue.textContent = "\u2060"; n.append(glue); }
    if (n.querySelector("msqrt")) view.requestMeasure({ read: () => tightenRoots(n) });
    return n;
  }
  ignoreEvent() { return false; }
}
class TextWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) { super(); }
  eq(w: TextWidget) { return w.text === this.text && w.cls === this.cls; }
  toDOM() { return el("span", this.cls, this.text); }
  ignoreEvent() { return false; }
}

/** The name in front of a note, with a box to tick for a task. */
class NoteTag extends WidgetType {
  constructor(readonly n: Note) { super(); }
  eq(w: NoteTag) { return w.n.text === this.n.text && w.n.label === this.n.label && w.n.done === this.n.done && w.n.by === this.n.by && w.n.kind === this.n.kind; }
  toDOM(view: EditorView) {
    const { n } = this, name = el("button", "n-name", n.by ? `${n.label}, ${n.by}` : n.label), out = el("span", `tag tag-${n.kind}`), at = () => { const p = view.posAtDOM(out); return notesIn(view.state).find((x) => x.from === p)?.from; };
    name.type = "button"; name.tabIndex = -1; name.title = n.kind === "point" ? "Show in Plan" : "Show in Tasks"; name.onclick = () => { const p = at(); if (p !== undefined) noteDesk.show(p); };
    if (n.kind === "todo") { const b = el("button", "n-box"); b.type = "button"; b.tabIndex = -1; b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", String(n.done)); b.setAttribute("aria-label", `Done: ${n.text || n.label}`); b.onclick = () => { const p = at(); if (p !== undefined) noteDesk.tick(p); }; out.append(b); }
    out.append(name);
    return out;
  }
  ignoreEvent() { return true; }
}
/** New words of a suggested edit, beside the old ones. */
/** New words with the spaces that part them from the words around: words put in bring their own, words put in place of others need one before. */
const apart = (now: string, added: boolean, words: Node) => el("span", "edit-new", !added || /^\s/.test(now) ? " " : "", words, /\s$/.test(now) ? " " : "");
class NewWords extends WidgetType {
  constructor(readonly now: string, readonly n: Note, readonly d: Doc, readonly added: boolean) { super(); }
  eq(w: NewWords) { return w.now === this.now && w.n.now === this.n.now && w.added === this.added; }
  toDOM(view: EditorView) {
    const b = el("span", "edit-now", this.now.trim() ? richText(this.now.trim(), this.d) : "✕");
    b.setAttribute("role", "button"); b.title = "Suggested edit. Click to accept or reject"; b.setAttribute("aria-label", this.now.trim() ? `Suggested instead: ${b.textContent}` : "Suggested: delete these words");
    b.onclick = () => { const p = view.posAtDOM(b), n = notesIn(view.state).find((x) => drawnIn(x) && x.on!.from <= p && p <= x.on!.to && x.now === this.n.now); if (n) noteDesk.show(n.from); };
    // The space goes with the line before if the new words begin a line.
    return apart(this.now, this.added, b);
  }
  ignoreEvent() { return true; }
}
/** New words that are still being written, with nothing to click yet. */
class Coming extends WidgetType {
  constructor(readonly now: string, readonly d: Doc, readonly added: boolean) { super(); }
  eq(w: Coming) { return w.now === this.now && w.added === this.added; }
  toDOM() { return apart(this.now, this.added, el("span", "edit-now", richText(this.now.trim(), this.d))); }
}
export const newWords = (now: string, d: Doc, added: boolean): WidgetType => new Coming(now, d, added);
const FLAG = "M5.5 17V3.5M5.5 4h9l-2.200 3.250L14.500 10.500h-9", PENCIL = "M4 16l.8-3.4L13.200 4.200a1.300 1.300 0 0 1 1.900 0l.7.7a1.300 1.300 0 0 1 0 1.900L7.400 15.200z";
/** What a flag in the margin stands for, in words. */
export const flagSays = (n: Note) => (n.kind === "edit" ? `Suggested edit${n.text ? `: ${n.text}` : ""}` : `${n.done ? "Done" : n.label}: ${n.text || "nothing written yet"}`);
/** A paragraph's tasks, notes and suggested edits, as one small flag beside it. */
class Flag extends WidgetType {
  private key: string;
  constructor(readonly list: Note[]) { super(); this.key = list.map((n) => n.kind + n.done + n.label + n.by + n.text + n.now).join("|"); }
  eq(w: Flag) { return w.key === this.key; }
  toDOM(view: EditorView) {
    const live = this.list.filter((n) => !n.done), first = live[0] ?? this.list[0], out = el("span", "mflag-w"), b = el("button", `mflag is-${live.length ? first.kind : "done"}`), svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 20 20"); svg.setAttribute("aria-hidden", "true"); path.setAttribute("d", live.length && live.every((n) => n.kind === "edit") ? PENCIL : FLAG); svg.append(path);
    b.type = "button"; b.tabIndex = -1; b.append(svg, ...(live.length > 1 ? [String(live.length)] : [])); b.setAttribute("aria-label", `${this.list.map(flagSays).join(". ")}. Open`);
    b.dataset.say = this.list.map(flagSays).join("\n"); b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => { const p = view.posAtDOM(out), here = notesIn(view.state).filter((n) => n.host === p), n = here.find((x) => !x.done) ?? here[0]; if (n) noteDesk.show(n.from); };
    out.append(b);
    return out;
  }
  ignoreEvent() { return true; }
}
class Thread extends WidgetType {
  constructor(readonly n: number) { super(); }
  eq(w: Thread) { return w.n === this.n; }
  toDOM() { return el("span", "n-more", `${this.n} ${this.n === 1 ? "reply" : "replies"}`); }
}

function sessionFor(o: Obj, d: Doc, text: (r: Span) => string, key?: string): Session | null {
  const own = { from: o.from, to: o.to, label: "" };
  const s: Session = { uid: nextUid++, kind: o.kind, from: o.from, to: o.to, title: objName(o), fields: [own], key };
  if (o.kind === "cite") {
    own.label = "In the text";
    s.title = "Citation";
    const missing: string[] = [];
    for (const k of o.keys ?? []) { const b = d.bib.get(k); if (b) s.fields.push({ from: b.from, to: b.to, label: b.entry ? `In ${fileAt(d, b.from) ?? "the bibliography"}` : "In the reference list" }); else missing.push(k); }
    if (missing.length) s.note = `No entry for “${missing.join("”, “")}” in this paper’s references.`;
  } else if (o.kind === "ref") {
    const missing = (o.keys ?? []).filter((k) => !d.labels.has(k));
    if (missing.length) s.note = `Nothing in this paper is labelled “${missing.join("”, “")}”.`;
  } else if (o.kind === "macro") {
    const def = d.defs.get(o.keys![0]);
    own.label = "In the text";
    s.title = `\\${o.keys![0]}`;
    if (def) s.fields.push({ from: def.from, to: def.to, label: "Defined as" });
  } else if (o.kind === "title") {
    s.fields = ["title", "author", "affiliation", "date"].flatMap((f) => { const r = d.fields.get(f); return r ? [{ ...r, label: f[0].toUpperCase() + f.slice(1) }] : []; });
    if (!s.fields.length) s.note = "Add \\title{…} to the document setup to name this paper.";
  } else if (o.kind === "refs") {
    const b = key ? d.bib.get(key) : undefined;
    if (b) { s.title = "Reference"; s.fields = [{ from: b.from, to: b.to, label: "" }]; }
  } else if (o.kind === "figure" && !/\\begin\{axis\}|\\includegraphics/.test(text(o)) && !sketchOf(text(o), d)) s.note = "Controls appear here for graphs written with pgfplots.";
  return s;
}
function headingSession(w: Wrap): Session {
  return { uid: nextUid++, kind: "heading", from: w.from, to: w.to, title: `${LEVEL[Number(w.style[1])]}${w.num ? ` ${w.num}` : ""}`, fields: [{ from: w.from, to: w.to, label: "" }] };
}

let outsideText = "", outsideId = 0;
function draw(lines: Text, d: Doc, session: Session | null, pen: number | null): Pick<Model, "deco" | "atomic"> {
  const all: Range<Decoration>[] = [], hidden: Range<Decoration>[] = [], text = lines.toString();
  const field = (f: string) => { const r = d.fields.get(f); return r ? text.slice(r.from, r.to) : null; };
  const replace = (from: number, to: number, widget?: WidgetType, block = false) => { if (to > from) { const r = Decoration.replace({ widget, block }).range(from, to); all.push(r); hidden.push(r); } };
  const mark = (from: number, to: number, cls: string) => { if (to > from) all.push(Decoration.mark({ class: cls }).range(from, to)); };
  const covered: Span[] = [];
  // Everything drawn from elsewhere in the paper, as one short number.
  const now = `${[...d.labels].join()}|${[...d.bib].map(([k, b]) => k + b.label).join()}|${d.macros}`;
  if (now !== outsideText) { outsideText = now; outsideId++; }
  for (const o of d.objs) {
    const src = text.slice(o.from, o.to), open = session && session.kind === o.kind && session.from === o.from ? session.uid : null;
    let key = `${o.kind}|${o.num ?? ""}|${o.region}|${o.block}|${src}|${outsideId}`;
    if (o.kind === "title") key += [field("title"), field("author"), field("affiliation"), field("date")].join("|");
    if (o.kind === "figure" && d.library) key += sketchOf(src, d)?.code ?? "";
    if (o.kind === "refs") key += d.cited.join() + [...d.bib.values()].map((b) => (b.entry ? text.slice(b.from, b.to) : "")).join("");
    replace(o.dFrom, o.dTo, new ObjWidget(o, src, key, open, d, field), o.block);
    covered.push({ from: o.dFrom, to: o.dTo });
    // Keeps a full stop or bracket from wrapping onto a line of its own.
    const tail = o.block ? null : /^[.,;:!?)\]]+/.exec(text.slice(o.dTo, o.dTo + 8));
    if (tail) all.push(Decoration.mark({ class: "keep", inclusive: true }).range(o.dFrom, o.dTo + tail[0].length));
  }
  const heads = new Map<number, Wrap>();
  for (const w of d.wraps) {
    const h = w.style[0] === "h";
    replace(w.from, w.open, h && w.style !== "h4" && w.mark ? new TextWidget(w.mark, "num") : undefined);
    replace(w.close, w.to);
    mark(w.open, w.close, `t-${w.style}`);
    if (h && w.style !== "h4") heads.set(lines.lineAt(w.from).from, w);
    covered.push({ from: w.from, to: w.open }, { from: w.close, to: w.to });
  }
  for (const h of d.hides) {
    replace(h.from, h.to, h.bullet !== undefined ? new TextWidget(h.bullet, "bullet") : h.text !== undefined ? new TextWidget(h.text, h.cls ? `${h.cls}${h.block ? " blk" : ""}` : h.text === "↵" ? "brk" : "") : undefined, h.block);
    covered.push(h);
    // Keeps “18%”, “paper’s” and the like on one line.
    const lead = h.text && h.text !== "↵" && h.text.trim() ? /[\w.]+$/.exec(text.slice(Math.max(0, h.from - 12), h.from)) : null;
    if (lead) all.push(Decoration.mark({ class: "keep", inclusive: true }).range(h.from - lead[0].length, h.to + (h.text !== "’" ? 0 : /^[a-zA-Z]{1,12}/.exec(text.slice(h.to, h.to + 12))?.[0].length ?? 0)));
  }
  for (const j of d.joins) { replace(j.from, j.to, new TextWidget(" ", "join")); covered.push(j); }
  for (const c of d.code) mark(c.from, c.to, "code");
  const notes = shown(readNotes(text, d), pen), dressed: typeof d.lines = [], flags = new Map<number, Note[]>();
  for (const n of notes) {
    if (n.command || n.inside) continue;
    const start = lines.lineAt(n.from).from;
    if (n.on && !n.done && n.kind !== "edit") mark(n.on.from, n.on.to, "noted");
    if (n.host !== null) flags.set(n.host, [...(flags.get(n.host) ?? []), n]);
    // An edit shows on the words themselves.
    if (drawnIn(n)) for (const c of wording(text, n)) { mark(c.from, c.to, "edit-was"); all.push(Decoration.widget({ widget: new NewWords(c.insert, n, d, c.from === c.to), side: 1 }).range(c.to)); }
    if (n.fold !== null) { replace(n.fold, n.to); covered.push({ from: n.fold, to: n.to }); continue; }
    replace(n.from, n.open, new NoteTag(n));
    mark(n.open, n.close, n.done ? "memo memo-done" : "memo");
    if (n.to > n.close) { replace(n.close, n.to, n.replies.length ? new Thread(n.replies.length) : undefined); covered.push({ from: n.close, to: n.to }); }
    if (n.own) dressed.push({ pos: start, cls: `memo-line memo-${n.kind}` });
  }
  for (const [at, list] of flags) all.push(Decoration.widget({ widget: new Flag(list), side: -1 }).range(at));
  for (const c of d.comments) if (!notes.some((n) => n.from <= c.from && c.from <= n.to)) mark(c.from, c.to, "comment");

  covered.sort((a, b) => a.from - b.from);
  const extra = new Map<number, string>();
  for (const l of [...d.lines, ...dressed]) extra.set(l.pos, `${extra.get(l.pos) ?? ""} ${l.cls}`);
  for (const g of d.gaps) extra.set(g, `${extra.get(g) ?? ""} gap`);
  let c = 0, reach = -1, r = 0;
  for (let n = d.bodyFrom ? lines.lineAt(d.bodyFrom).number : 1; n <= lines.lines; n++) {
    const p = lines.line(n).from;
    while (c < covered.length && covered[c].from < p) reach = Math.max(reach, covered[c++].to);
    while (r + 1 < d.regions.length && d.regions[r + 1].from <= lines.line(n).to) r++;
    if (reach >= p) continue; // drawn as part of an earlier line
    const w = heads.get(p);
    all.push(Decoration.line({ class: (w ? `h ${w.style}${text.slice(w.open, w.close).trim() ? "" : " ghost"}` : "") + (extra.get(p) ?? ""), attributes: { "data-r": String(r), ...(w && !text.slice(w.open, w.close).trim() ? { "data-ghost": LEVEL[Number(w.style[1])] } : {}), ...(w ? { role: "heading", "aria-level": String(Number(w.style[1]) + 1) } : {}) } }).range(p));
  }
  return { deco: Decoration.set(all, true), atomic: Decoration.set(hidden, true) };
}

/** The point whose paragraph is being started, which stays in sight below the words until the cursor leaves them. */
function pointOver(old: Model, tr: Transaction, list: Note[], head: number): number | null {
  const n = list.find((x) => x.kind === "point" && x.fold !== null && x.from >= head && !/\n[ \t]*\n/.test(tr.newDoc.sliceString(head, x.from)));
  if (!n) return null;
  const was = readNotes(tr.startState.doc.toString(), old.doc).find((x) => x.kind === "point" && tr.changes.mapPos(x.from, 1) === n.from);
  return was && (was.fold === null || was.from === old.pen) ? n.from : null;
}

export const model = StateField.define<Model>({
  create(state) {
    const doc = parse(state.doc.toString());
    return { doc, session: null, dismissed: null, pen: null, ...draw(state.doc, doc, null, null) };
  },
  update(old, tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(openKey) || e.is(closeIt))) return old;
    let { doc, session, dismissed, pen } = old;
    const src = () => tr.newDoc.toString();
    const hole = (s: Session | null): Hole | undefined => (s && HOLES.has(s.kind) ? { from: s.from, to: s.to, kind: s.kind as Obj["kind"] } : undefined);
    if (tr.docChanged) {
      const m = <T extends Span>(r: T): T => ({ ...r, from: tr.changes.mapPos(r.from, -1), to: tr.changes.mapPos(r.to, 1) });
      if (session) { session = { ...m(session), fields: session.fields.map(m) }; if (session.from >= session.to) session = null; }
      if (dismissed !== null) dismissed = tr.changes.mapPos(dismissed, -1);
      doc = parse(src(), hole(session));
    }
    const before = session;
    if (tr.effects.some((e) => e.is(closeIt))) { dismissed = session?.kind === "heading" ? session.from : null; session = null; }
    else if (tr.selection && !tr.annotation(fromPanel)) {
      const { from, to } = tr.newSelection.main, slice = (r: Span) => tr.newDoc.sliceString(r.from, r.to);
      const o = doc.objs.find((x) => x.from === from && x.to === to), key = tr.effects.find((e) => e.is(openKey))?.value.key;
      const w = o ? undefined : wrapAt(doc, tr.newSelection.main.head, true);
      let next = o ? sessionFor(o, doc, slice, key) : w ? headingSession(w) : null;
      if (next?.kind === "heading" && tr.effects.some((e) => e.is(quietly))) dismissed = next.from;
      if (next?.kind === "heading" && next.from === dismissed) next = null; else dismissed = null;
      // Outside Edit, choosing something doesn’t open its form.
      if (modeOf(tr.startState) !== "edit") next = null;
      session = next && before && next.kind === before.kind && next.from === before.from && next.key === before.key ? { ...next, uid: before.uid } : next;
    }
    // Leaving a half-typed piece: read the document again without protecting it.
    if (before && hole(before) && session?.from !== before.from) doc = parse(src(), hole(session));
    const head = tr.newSelection.main.head, list = tr.docChanged || pen !== null ? readNotes(src(), doc) : [], on = list.find((n) => !n.command && !n.inside && n.from < head && head <= n.close)?.from ?? pointOver(old, tr, list, head);
    pen = tr.docChanged && on !== null && list.find((n) => n.from === on)?.kind === "point" ? on : tr.docChanged ? (tr.isUserEvent("note") || tr.annotation(fromPanel) ? null : on) : on === pen ? pen : null;
    return !tr.docChanged && session === old.session && doc === old.doc && pen === old.pen ? { ...old, dismissed } : { doc, session, dismissed, pen, ...draw(tr.newDoc, doc, session, pen) };
  },
  provide: (f) => [EditorView.decorations.from(f, (m) => m.deco), EditorView.atomicRanges.of((v) => v.state.field(f).atomic)],
});

// --- opening and closing the right column ---

let focusPanel: (fresh?: boolean) => void = () => {};
export const onFocusPanel = (f: (fresh?: boolean) => void) => { focusPanel = f; };

export function openObj(view: EditorView, o: Obj, key?: string) {
  view.dispatch({ selection: { anchor: o.from, head: o.to }, effects: key ? openKey.of({ obj: o, key }) : [] });
  focusPanel();
}
/** Opens the maths box on a formula started by typing. An empty seed starts with an example, which goes again if you leave it. */
export function startMaths(view: EditorView, seed: string, from: number, to: number) {
  const src = seed ? `$${seed}{}$` : "$x$";
  view.dispatch({ changes: { from, to, insert: src }, selection: { anchor: from + src.length }, userEvent: "input.type", scrollIntoView: true, ...(from < to ? { annotations: exact.of(true) } : {}) });
  const end = view.state.selection.main.head, o = view.state.field(model).doc.objs.find((x) => x.kind === "math" && x.to === end);
  if (!o) return;
  view.dispatch({ selection: { anchor: o.from, head: o.to } });
  if (!seed) {
    example.on = true;
    example.cancel = (as) => {
      example.on = false;
      const s = view.state.field(model).session, at = s?.kind === "math" ? s : null;
      if (!at) return;
      view.dispatch({ changes: { from: at.from, to: at.to, insert: as }, selection: { anchor: at.from + as.length }, annotations: exact.of(true), userEvent: "input.type" });
      view.focus();
    };
  }
  focusPanel(!seed);
}
/** Takes the example away once you have left it. */
const tidy = EditorView.updateListener.of((u) => {
  if (!example.on) return;
  const was = u.startState.field(model).session, now = u.state.field(model).session;
  if (!was || was.kind !== "math" || (now && now.uid === was.uid)) return;
  example.on = false;
  const from = u.changes.mapPos(was.from, -1);
  queueMicrotask(() => { if (u.view.state.sliceDoc(from, from + 3) === "$x$") u.view.dispatch({ changes: { from, to: from + 3 }, annotations: exact.of(true), userEvent: "delete" }); });
});
export function closePanel(view: EditorView, focus = true) {
  const s = view.state.field(model).session;
  view.dispatch({ effects: closeIt.of(null), ...(s && s.kind !== "heading" ? { selection: { anchor: s.to } } : {}) });
  if (focus) view.focus();
}

function objAt(view: EditorView, target: EventTarget | null): { o: Obj; key?: string } | null {
  const n = target instanceof Element ? target.closest<HTMLElement>(".o") : null;
  if (!n || !view.contentDOM.contains(n)) return null;
  const pos = view.posAtDOM(n), o = view.state.field(model).doc.objs.find((x) => x.dFrom <= pos && pos <= x.dTo && n.classList.contains(`o-${x.kind}`));
  return o ? { o, key: (target as Element).closest<HTMLElement>(".ref-entry")?.dataset.key } : null;
}
const mouse = EditorView.domEventHandlers({
  beforeinput(e, view) {
    // Typing goes straight to the source. Reading it back from the page is unreliable next to hidden commands.
    if (e.inputType !== "insertText" || !e.data || e.isComposing || view.composing) return false;
    e.preventDefault();
    view.dispatch(view.state.update(view.state.replaceSelection(e.data), { userEvent: "input.type", scrollIntoView: true }));
    return true;
  },
  mousedown(e, view) {
    if ((e.target as Element).closest?.(".act")) { e.preventDefault(); return true; }
    const m = modeOf(view.state), hit = e.button === 0 && !e.shiftKey && m !== "view" ? objAt(view, e.target) : null;
    if (!hit) return false;
    if (m === "review") { e.preventDefault(); view.focus(); view.dispatch({ selection: { anchor: hit.o.from, head: hit.o.to } }); return true; }
    e.preventDefault();
    openObj(view, hit.o, hit.key);
    return true;
  },
  contextmenu(e, view) {
    // Ordinary text keeps the browser's own menu, for copy and paste. Words that look wrong have theirs in spell.ts.
    const hit = modeOf(view.state) === "edit" ? objAt(view, e.target) : null;
    if (!hit) return false;
    e.preventDefault();
    openObj(view, hit.o, hit.key);
    return true;
  },
});

// --- keyboard ---

const sel = (view: EditorView) => view.state.selection.main;
const selected = (view: EditorView): Obj | undefined => { const { from, to } = sel(view); return view.state.field(model).doc.objs.find((o) => o.from === from && o.to === to); };
const announce = (view: EditorView, o: Obj) => EditorView.announce.of(`${spoken(o, view.state.sliceDoc(o.from, o.to))}. Press Enter to edit.`);
const selectObj = (view: EditorView, o: Obj) => { view.dispatch({ selection: { anchor: o.from, head: o.to }, effects: announce(view, o), scrollIntoView: true, userEvent: "select" }); return true; };

const isGap = (view: EditorView, pos: number) => { const p = view.state.doc.lineAt(pos).from; return view.state.field(model).doc.gaps.includes(p); };
function past(view: EditorView, o: Obj, dir: 1 | -1): number {
  if (!o.block) return dir > 0 ? o.to : o.from;
  const { doc } = view.state, first = dir > 0 ? o.dTo + 1 : o.dFrom - 1;
  let p = first;
  while (p >= 0 && p <= doc.length && isGap(view, p)) p = dir > 0 ? doc.lineAt(p).to + 1 : doc.lineAt(p).from - 1;
  const beyond = view.state.field(model).doc;
  const blocked = p < beyond.bodyFrom || p > beyond.bodyTo || beyond.objs.some((x) => x.block && x.dFrom <= p && p <= x.dTo) || beyond.hides.some((h) => h.block && h.from <= p && p <= h.to);
  return Math.max(0, Math.min(doc.length, blocked ? first : p));
}
/** Moves the cursor, passing over the space between paragraphs. */
function step(view: EditorView, move: (r: SelectionRange) => SelectionRange): SelectionRange {
  let r = move(sel(view));
  for (let i = 0; i < 4 && isGap(view, r.head); i++) { const n = move(r); if (n.head === r.head) break; r = n; }
  return r;
}
const sideways = (dir: 1 | -1): Command => (view) => {
  const d = view.state.field(model).doc, cur = selected(view);
  if (cur) { view.dispatch({ selection: { anchor: past(view, cur, dir) }, scrollIntoView: true, userEvent: "select" }); return true; }
  if (!sel(view).empty) return false;
  const to = step(view, (r) => view.moveByChar(r, dir > 0)), next = to.head, a = Math.min(next, sel(view).head), b = Math.max(next, sel(view).head);
  const hit = d.objs.filter((o) => o.from < b && o.to > a);
  if (hit.length) return selectObj(view, dir > 0 ? hit[0] : hit[hit.length - 1]);
  view.dispatch({ selection: EditorSelection.create([to]), scrollIntoView: true, userEvent: "select" });
  return true;
};
const vertical = (dir: 1 | -1): Command => (view) => {
  const d = view.state.field(model).doc, cur = selected(view);
  if (cur?.block) return sideways(dir)(view);
  if (!sel(view).empty) return false;
  const head = sel(view).head, next = step(view, (r) => view.moveVertically(r, dir > 0)), a = Math.min(next.head, head), b = Math.max(next.head, head);
  const hit = d.objs.filter((o) => o.block && o.from < b && o.to > a && !(o.from <= head && head <= o.to));
  if (hit.length) return selectObj(view, dir > 0 ? hit[0] : hit[hit.length - 1]);
  view.dispatch({ selection: EditorSelection.create([next]), scrollIntoView: true, userEvent: "select" });
  return true;
};

function unwrap(view: EditorView, w: Wrap): boolean {
  view.dispatch({ changes: [{ from: w.from, to: w.open }, { from: w.close, to: w.style[0] === "h" ? w.close + 1 : w.to }], userEvent: "delete" });
  return true;
}
const erase = (dir: 1 | -1): Command => (view) => {
  const { state } = view, d = state.field(model).doc, { empty, head } = sel(view);
  if (!empty) return false; // the filter below keeps commands whole
  const inner = d.wraps.find((w) => head === (dir < 0 ? w.open : w.close) && (dir < 0 || w.style[0] !== "h"));
  if (inner) return unwrap(view, inner);
  const edge = d.wraps.find((w) => head === (dir < 0 ? w.to : w.from) && w.close > w.open);
  if (edge) { view.dispatch({ selection: { anchor: dir < 0 ? edge.close : edge.open } }); return erase(dir)(view); }
  const o = d.objs.find((x) => head === (dir < 0 ? x.to : x.from));
  if (o) return selectObj(view, o);
  const list = memos(state), real = dir < 0 ? outOf(list, head) : head;
  // From the end of the lines hidden under a note, start at what can be seen.
  if (real !== head) { view.dispatch({ selection: { anchor: real } }); return erase(dir)(view); }
  if (dir > 0 && list.some((m) => m.to > m.close && head === m.close || m.fold === head)) return true;
  const memo = dir < 0 ? list.find((m) => m.open === head) : undefined;
  if (memo) {
    // Taking the label off would put a private note in the paper, so only an empty one goes.
    if (state.sliceDoc(memo.open, memo.to).trim()) return true;
    const l = state.doc.lineAt(memo.from), own = !state.sliceDoc(l.from, memo.from).trim(), from = own && l.from ? l.from - 1 : memo.from;
    view.dispatch({ changes: { from, to: memo.to }, selection: { anchor: from }, userEvent: "delete", annotations: exact.of(true), scrollIntoView: true });
    return true;
  }
  const line = state.doc.lineAt(head);
  if (!line.text.trim() && dir < 0 && line.number > 1) {
    let n = line.number - 1;
    while (n > 1 && !state.doc.line(n).text.trim()) n--;
    const to = state.doc.line(n).to, before = d.objs.find((x) => x.block && x.dTo === to);
    if (before) return selectObj(view, before);
    view.dispatch({ changes: { from: to, to: head }, selection: { anchor: to }, scrollIntoView: true, userEvent: "delete.backward" });
    return true;
  }
  if (dir < 0 && head === line.from && line.number > 2 && !state.doc.line(line.number - 1).text.trim()) {
    let n = line.number - 1;
    while (n > 1 && !state.doc.line(n).text.trim()) n--;
    const prev = state.doc.line(n), before = d.objs.find((x) => x.block && x.dTo === prev.to);
    if (before) return selectObj(view, before);
    if (d.hides.some((h) => h.block && h.to === prev.to) || wrapAt(d, prev.from + 12, true)) return true;
    view.dispatch({ changes: { from: prev.to, to: head, insert: "\n" }, selection: { anchor: prev.to + 1 }, userEvent: "delete.backward" });
    return true;
  }
  return (dir < 0 ? deleteCharBackward : deleteCharForward)(view);
};

const enter: Command = (view) => {
  const { state } = view, d = state.field(model).doc;
  if (selected(view)) { focusPanel(); return true; }
  const { from, to } = sel(view), line = state.doc.lineAt(from);
  if (d.lines.some((l) => l.pos === line.from && l.cls === "l-code")) return false;
  // From inside a note, or the end of a paragraph with notes under it, Enter goes on to the paper and leaves them whole.
  const under = line.number < state.doc.lines && !state.sliceDoc(from, line.to).trim() && line.text.trim() && memos(state).some((m) => state.doc.lineAt(m.from).number === line.number + 1);
  if (from === to && (under || d.comments.some((c) => c.from < from && from <= c.to))) {
    let end = line.to;
    while (end < d.bodyTo) { const next = state.doc.lineAt(end + 1); if (!/^\s*%/.test(next.text)) break; end = next.to; }
    view.dispatch({ changes: { from: end, insert: "\n\n" }, selection: { anchor: end + 2 }, scrollIntoView: true, userEvent: "input", annotations: exact.of(true) });
    return true;
  }
  const h = wrapAt(d, from, true);
  if (h && h.style !== "h4") {
    const rest = state.sliceDoc(to, h.close);
    view.dispatch({ changes: [{ from, to: h.close }, { from: h.to, insert: `\n\n${rest.trimStart()}` }], selection: { anchor: h.to - (h.close - from) + 2 }, scrollIntoView: true, userEvent: "input" });
    return true;
  }
  const item = /^([ \t]*)\\item\s?/.exec(line.text) ?? (() => {
    // a wrapped item: look back to the line its bullet is on
    for (let n = line.number; n > 0; n--) { const t = state.doc.line(n).text, m = /^([ \t]*)\\item\s?/.exec(t); if (m) return m; if (!t.trim() || /\\(begin|end)\{/.test(t)) return null; }
    return null;
  })();
  if (item) {
    const own = /^[ \t]*\\item\s*$/.test(line.text), after = own ? /^\s*\\end\{(itemize|enumerate|description)\}/.exec(state.sliceDoc(line.to)) : null;
    if (after) {
      const end = line.to + after[0].length, cut = line.from ? line.from - 1 : 0;
      // Out of a list inside a list is on to the next point of the outer one.
      const open: string[] = [];
      for (const m of state.sliceDoc(d.bodyFrom, line.from).matchAll(/^([ \t]*)\\(begin|end)\{(?:itemize|enumerate|description)\}/gm)) if (m[2] === "begin") open.push(m[1]); else open.pop();
      if (open.length > 1) {
        const next = `\n${open.at(-1)}\\item `;
        view.dispatch({ changes: [{ from: cut, to: line.to }, { from: end, insert: next }], selection: { anchor: end - (line.to - cut) + next.length }, scrollIntoView: true, userEvent: "input" });
        return true;
      }
      view.dispatch({ changes: [{ from: cut, to: line.to }, { from: end, insert: "\n\n" }], selection: { anchor: end - (line.to - cut) + 2 }, scrollIntoView: true, userEvent: "input" });
      return true;
    }
    const ins = `\n${item[1]}\\item `;
    view.dispatch({ changes: { from, to, insert: ins }, selection: { anchor: from + ins.length }, scrollIntoView: true, userEvent: "input" });
    return true;
  }
  // Enter on an empty line at the end of a quotation or theorem leaves it.
  const out = line.text.trim() ? null : /^\s*\\end\{(?!document|itemize|enumerate|description)[^}]*\}/.exec(state.sliceDoc(line.to, d.bodyTo));
  if (out && line.number > 1 && !state.doc.line(line.number - 1).text.trim()) {
    let n = line.number - 1;
    while (n > 1 && !state.doc.line(n).text.trim()) n--;
    const start = state.doc.line(n).to, end = line.to + out[0].length;
    view.dispatch({ changes: [{ from: start, to: line.to }, { from: end, insert: "\n\n" }], selection: { anchor: end - (line.to - start) + 2 }, scrollIntoView: true, userEvent: "input" });
    return true;
  }
  let a = from, b = to;
  while (a > line.from && state.sliceDoc(a - 1, a) === " ") a--;
  while (state.sliceDoc(b, b + 1) === " ") b++;
  view.dispatch({ changes: { from: a, to: b, insert: "\n\n" }, selection: { anchor: a + 2 }, scrollIntoView: true, userEvent: "input" });
  return true;
};

export const style = (cmd: "textbf" | "emph"): Command => (view) => {
  const { from, to } = sel(view), d = view.state.field(model).doc, s = cmd === "emph" ? "em" : "bf";
  const w = d.wraps.find((x) => x.style === s && x.open <= from && to <= x.close);
  if (w) return unwrap(view, w);
  if (d.wraps.some((x) => (x.open < from && from < x.close) !== (x.open < to && to < x.close))) return true;
  view.dispatch({ changes: [{ from, insert: `\\${cmd}{` }, { from: to, insert: "}" }], selection: EditorSelection.range(from + cmd.length + 2, to + cmd.length + 2), userEvent: "input" });
  return true;
};

/** Keeps typing and deleting from breaking the commands that are hidden from view. */
const guard = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || tr.annotation(fromPanel) || tr.annotation(exact) || !(tr.isUserEvent("input") || tr.isUserEvent("delete")) || tr.isUserEvent("input.type.compose")) return tr;
  const changes: { from: number; to: number; text: string }[] = [];
  tr.changes.iterChanges((from, to, _a, _b, ins) => changes.push({ from, to, text: ins.toString() }));
  if (changes.length !== 1) return tr;
  const { from, to, text } = changes[0], state = tr.startState, d = state.field(model).doc;
  const event = tr.isUserEvent("delete") ? "delete" : "input";
  const redo = (changes: TransactionSpec["changes"], anchor: number): TransactionSpec => ({ changes, selection: { anchor }, scrollIntoView: true, userEvent: event });

  if (from < to) {
    if (text && d.objs.some((o) => o.from === from && o.to === to)) return redo({ from: to, insert: text }, to + text.length);
    // Joining a line onto a comment would hide it from the paper.
    const line = state.doc.lineAt(to);
    if (!text && from < line.from && state.sliceDoc(to, line.to).trim() && d.comments.some((c) => c.from < from && from <= c.to)) return { selection: { anchor: from }, scrollIntoView: true };
    // Cutting across a file's edge leaves the file in place.
    // Cutting through styled text: drop the words, keep both halves of the command.
    const keep = [...d.wraps, ...d.files, ...d.tails, ...memos(state)].filter((w) => !(from <= w.from && w.to <= to)).flatMap((w) => [{ from: w.from, to: w.open }, { from: w.close, to: w.to }]).filter((k) => k.from < to && k.to > from).sort((a, b) => a.from - b.from);
    if (!keep.length) return tr;
    const cuts: { from: number; to: number; insert?: string }[] = [];
    let p = from;
    for (const k of keep) { if (k.from > p) cuts.push({ from: p, to: k.from }); p = Math.max(p, k.to); }
    if (p < to) cuts.push({ from: p, to });
    const at = keep[0].from <= from ? Math.min(to, keep[0].to) : from;
    if (text) { const c = cuts.find((x) => x.from === at); if (c) c.insert = text; else cuts.push({ from: at, to: at, insert: text }); }
    return redo(cuts.sort((a, b) => a.from - b.from), at + text.length);
  }
  if (!text) return tr;
  const out = outOf(memos(state), from);
  // A comment ends with its line, so words put in one stay on it.
  const put = d.comments.some((c) => c.from < out && out <= c.to) ? text.replace(/\s*\n\s*/g, " ") : text;
  if (out !== from || put !== text) return redo({ from: out, insert: put }, out + put.length);
  if (text.startsWith("\n")) return tr;
  const block = d.objs.find((o) => o.block && (from === o.dFrom || from === o.dTo));
  if (block) return from === block.dTo ? redo({ from, insert: `\n${text}` }, from + 1 + text.length) : redo({ from, insert: `${text}\n` }, from + text.length);
  const line = state.doc.lineAt(from);
  if (!line.text.trim() && line.from >= d.bodyFrom) {
    // Starting to write in the space between two paragraphs makes a new one.
    const above = line.number > 1 ? state.doc.line(line.number - 1).text.trim() : "", below = line.number < state.doc.lines ? state.doc.line(line.number + 1).text.trim() : "";
    const pre = above && !/^\\begin\{(?!document)[^}]*\}/.test(above) ? "\n" : "", post = below && !/^\\end\{(?!document)|^%+[ \t]*POINT\b[^[]*:/.test(below) ? "\n" : "";
    if (pre || post) return redo({ from, insert: pre + text + post }, from + pre.length + text.length);
  }
  return tr;
});

/** Last line of defence for papers in several files: nothing may cut a file's edge in half. */
const sealed = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const d = tr.startState.field(model).doc;
  if (!d.files.length && !d.tails.length) return tr;
  let bad = false;
  tr.changes.iterChanges((from, to, _a, _b, ins) => {
    if (MARKS.test(ins.toString())) bad = true;
    for (const f of [...d.files, ...d.tails]) if (!(from <= f.from && f.to <= to)) for (const [a, b] of [[f.from, f.open], [f.close, f.to]]) if (from < to ? from < b && to > a : from > a && from < b) bad = true;
  });
  return bad ? [] : tr;
});
/** The file a position is in, if it isn't the main one. */
export const fileAt = (d: Doc, pos: number): string | null => [...d.files, ...d.tails].filter((f) => f.open <= pos && pos <= f.close).sort((a, b) => b.open - a.open)[0]?.path ?? null;

/** The cursor stays in the paper: what comes before the text and after \end{document} is hidden, and nothing typed there would be seen or printed. */
const inside = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || !tr.isUserEvent("select")) return tr;
  const d = tr.docChanged ? null : tr.startState.field(model).doc, m = tr.selection.main;
  if (!d || !d.bodyFrom || d.objs.some((o) => o.from === m.from && o.to === m.to)) return tr;
  const { doc } = tr.startState, taken = (from: number, to: number) => d.objs.some((o) => o.block && o.dFrom <= to && from <= o.dTo) || d.hides.some((h) => h.block && h.from <= from && to <= h.to);
  const last = doc.lineAt(d.bodyTo).from === d.bodyTo ? Math.max(d.bodyFrom, d.bodyTo - 1) : d.bodyTo;
  const first = () => { for (let l = doc.lineAt(d.bodyFrom + 1); l.from < d.bodyTo; l = doc.line(l.number + 1)) if (l.text.trim() && !taken(l.from, l.to)) return Math.max(l.from, d.bodyFrom); return last; };
  const keep = (p: number) => (p > last ? last : p < d.bodyFrom ? Math.min(first(), last) : p);
  return keep(m.anchor) === m.anchor && keep(m.head) === m.head ? tr : [tr, { selection: { anchor: keep(m.anchor), head: keep(m.head) }, sequential: true }];
});

/** Said when something typed or pasted was left out. */
export const leftOut = StateEffect.define<string>();
/** LaTeX prints nothing after the first \\end{document}, so a second one can't be typed or pasted into the text. */
const whole = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !tr.startState.field(model).doc.bodyFrom) return tr;
  const cuts: { from: number; to: number }[] = [], now = tr.newDoc;
  tr.changes.iterChangedRanges((_a, _b, from, to) => {
    const at = Math.max(0, from - 20);
    for (const m of now.sliceString(at, Math.min(now.length, to + 20)).matchAll(/\\(?:begin|end)[ \t]*\{document\}/g)) { const a = at + m.index, b = a + m[0].length; if (a < to && b > from && a >= (cuts.at(-1)?.to ?? 0)) cuts.push({ from: a, to: b }); }
  });
  return cuts.length ? [tr, { changes: cuts, effects: leftOut.of("Left out \\begin{document} or \\end{document}. The paper already has both"), sequential: true }] : tr;
});
/** A whole paper copied from elsewhere: only what it prints is pasted. */
const bodyOnly = (t: string) => { const m = /\\begin\{document\}([\s\S]*?)(?:\\end\{document\}|$)/.exec(t); return m ? m[1].trim() : t; };

const selectBody: Command = (view) => { const d = view.state.field(model).doc; view.dispatch({ selection: { anchor: Math.min(d.bodyFrom ? d.bodyFrom + 1 : 0, d.bodyTo), head: d.bodyTo }, userEvent: "select" }); return true; };
const noMarks = (t: string) => t.replace(/[\ue000\ue002][^\n]*\n|\n?[\ue001\ue003]/g, "").replace(/[\ue000-\ue003]/g, "");

export function extensions() {
  return [
    sealed, modes, model, whole, guard, tidy, inside,
    EditorView.clipboardInputFilter.of((t) => bodyOnly(noMarks(t))), EditorView.clipboardOutputFilter.of(noMarks), mouse, history(), drawSelection(), caret, EditorView.lineWrapping,
    EditorView.scrollMargins.of(() => ({ top: 78, bottom: 40 })), // clear of the bar at the top
    EditorView.contentAttributes.of({ spellcheck: "false", "aria-label": "Document" }),
    Prec.high(keymap.of([
      { key: "ArrowRight", run: sideways(1) }, { key: "ArrowLeft", run: sideways(-1) },
      { key: "ArrowDown", run: vertical(1) }, { key: "ArrowUp", run: vertical(-1) },
      { key: "Backspace", run: erase(-1) }, { key: "Delete", run: erase(1) },
      { key: "Enter", run: enter },
      { key: "Escape", run: (v) => { if (!v.state.field(model).session) return false; closePanel(v); return true; } },
      { key: "Mod-a", run: selectBody },
      { key: "Mod-b", run: style("textbf") }, { key: "Mod-i", run: style("emph") },
    ])),
    keymap.of([...defaultKeymap, ...historyKeymap]),
  ];
}

export const currentRegion = (state: EditorState) => regionAt(state.field(model).doc, state.selection.main.head);

export interface Placing { /** Put the cursor here instead of opening it. */ caret?: number; /** Changes elsewhere that go with it, such as a package. */ extra?: Change[]; /** Open it in the right column. */ open?: boolean; /** Characters before the cursor to take out. */ back?: number }
/** Puts new LaTeX on its own lines, or drops it into the sentence, as one step to undo. */
export function insert(view: EditorView, text: string, own: boolean, { caret, extra = [], open = true, back = 0 }: Placing = {}) {
  const { state } = view, d = state.field(model).doc;
  let { from, to } = sel(view);
  from = Math.max(from - back, d.bodyFrom); to = Math.min(Math.max(to, from), d.bodyTo);
  if (selected(view)) from = to = selected(view)!.dTo;
  let pre = "", post = "";
  if (own) {
    // after the current paragraph, never inside it
    const doc = state.doc;
    let l = doc.lineAt(from);
    if (l.text.trim()) while (l.number < doc.lines && doc.line(l.number + 1).text.trim() && !MARKS.test(doc.line(l.number + 1).text) && l.to < d.bodyTo) l = doc.line(l.number + 1);
    const list = d.lines.find((x) => x.pos === l.from && x.cls.startsWith("l-item"));
    if (list) { const e = /\\end\{(itemize|enumerate|description)\}/.exec(state.sliceDoc(l.from)); if (e) l = doc.lineAt(l.from + e.index); }
    from = to = Math.min(l.to, d.bodyTo);
    pre = l.text.trim() ? "\n\n" : l.number > 1 && doc.line(l.number - 1).text.trim() ? "\n" : "";
    post = l.number < doc.lines && doc.line(l.number + 1).text.trim() ? "\n" : "";
  }
  // A new file brings its own marks, which only a change that skips the filters can add.
  const changes = [...extra, { from, to, insert: pre + text + post }], tr = state.update({ changes, userEvent: "insert", filter: !extra.some((x) => MARKS.test(x.insert)) });
  view.dispatch(tr);
  const at = tr.changes.mapPos(from, -1) + pre.length;
  const o = open && caret === undefined ? view.state.field(model).doc.objs.find((x) => x.from === at) : undefined;
  if (!o) { view.dispatch({ selection: { anchor: at + (caret ?? text.length) }, scrollIntoView: true }); view.focus(); return; }
  view.dispatch({ selection: { anchor: o.from, head: o.to } });
  focusPanel(true);
  if (own) view.dispatch({ effects: EditorView.scrollIntoView(o.from, { y: "nearest", yMargin: 220 }) });
}
