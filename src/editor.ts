/**
 * The writing surface. The document is always the real .tex source; everything
 * here is drawing on top of it, plus keyboard behaviour that respects LaTeX.
 */
import { defaultKeymap, history, historyKeymap, deleteCharBackward, deleteCharForward } from "@codemirror/commands";
import { Annotation, EditorSelection, EditorState, Prec, StateEffect, StateField, type Range, type SelectionRange, type Text, type TransactionSpec } from "@codemirror/state";
import { Decoration, drawSelection, EditorView, keymap, WidgetType, type Command, type DecorationSet } from "@codemirror/view";
import { MARKS } from "./project";
import { parse, regionAt, wrapAt, type Doc, type Hole, type Obj, type Span, type Wrap } from "./parse";
import type { Change } from "./plot";
import { drawObj, el, objName, spoken, tightenRoots } from "./render";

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
export interface Model { doc: Doc; session: Session | null; dismissed: number | null; deco: DecorationSet; atomic: DecorationSet }

export const fromPanel = Annotation.define<boolean>();
/** A change worked out in full already, which the guard should leave as it is. */
export const exact = Annotation.define<boolean>();
/** A formula just started by typing, still holding its example. */
export const example: { on: boolean; cancel(as: string): void } = { on: false, cancel: () => {} };
/** Notes to yourself: comments that begin with one of these words. They are never printed. */
const MEMO = /^%+[ \t]*(NOTE|TODO|AIM):[ \t]?/;
const MEMOS: Record<string, string> = { NOTE: "Note", TODO: "To do", AIM: "Aim" };
export interface Memo extends Wrap { kind: string; label: string }
export function memos(state: EditorState, d: Doc): Memo[] {
  return d.comments.flatMap((c) => { const m = MEMO.exec(state.sliceDoc(c.from, Math.min(c.to, c.from + 40))); return m ? [{ from: c.from, open: c.from + m[0].length, close: c.to, to: c.to, style: "plain" as const, region: regionAt(d, c.from), kind: m[1].toLowerCase(), label: MEMOS[m[1]] }] : []; });
}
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

function sessionFor(o: Obj, d: Doc, text: (r: Span) => string, key?: string): Session | null {
  const own = { from: o.from, to: o.to, label: "" };
  const s: Session = { uid: nextUid++, kind: o.kind, from: o.from, to: o.to, title: objName(o), fields: [own], key };
  if (o.kind === "cite") {
    own.label = "In the text";
    s.title = "Reference";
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
  } else if (o.kind === "figure" && !/\\begin\{axis\}|\\includegraphics/.test(text(o))) s.note = "Controls appear here for graphs written with pgfplots.";
  return s;
}
function headingSession(w: Wrap): Session {
  return { uid: nextUid++, kind: "heading", from: w.from, to: w.to, title: `${LEVEL[Number(w.style[1])]}${w.num ? ` ${w.num}` : ""}`, fields: [{ from: w.from, to: w.to, label: "" }] };
}

let outsideText = "", outsideId = 0;
function draw(lines: Text, d: Doc, session: Session | null): Pick<Model, "deco" | "atomic"> {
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
  for (const c of d.comments) {
    const m = MEMO.exec(text.slice(c.from, c.to));
    if (!m) { mark(c.from, c.to, "comment"); continue; }
    replace(c.from, c.from + m[0].length, new TextWidget(MEMOS[m[1]], "tag"));
    mark(c.from + m[0].length, c.to, "memo");
    if (!text.slice(lines.lineAt(c.from).from, c.from).trim()) d.lines.push({ pos: lines.lineAt(c.from).from, cls: `memo-line memo-${m[1].toLowerCase()}` });
  }

  covered.sort((a, b) => a.from - b.from);
  const extra = new Map<number, string>();
  for (const l of d.lines) extra.set(l.pos, `${extra.get(l.pos) ?? ""} ${l.cls}`);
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

export const model = StateField.define<Model>({
  create(state) {
    const doc = parse(state.doc.toString());
    return { doc, session: null, dismissed: null, ...draw(state.doc, doc, null) };
  },
  update(old, tr) {
    if (!tr.docChanged && !tr.selection && !tr.effects.some((e) => e.is(openKey) || e.is(closeIt))) return old;
    let { doc, session, dismissed } = old;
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
      session = next && before && next.kind === before.kind && next.from === before.from && next.key === before.key ? { ...next, uid: before.uid } : next;
    }
    // Leaving a half-typed piece: read the document again without protecting it.
    if (before && hole(before) && session?.from !== before.from) doc = parse(src(), hole(session));
    return !tr.docChanged && session === old.session && doc === old.doc ? { ...old, dismissed } : { doc, session, dismissed, ...draw(tr.newDoc, doc, session) };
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
export function closePanel(view: EditorView) {
  const s = view.state.field(model).session;
  view.dispatch({ effects: closeIt.of(null), ...(s && s.kind !== "heading" ? { selection: { anchor: s.to } } : {}) });
  view.focus();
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
    const hit = e.button === 0 && !e.shiftKey ? objAt(view, e.target) : null;
    if (!hit) return false;
    e.preventDefault();
    openObj(view, hit.o, hit.key);
    return true;
  },
  contextmenu(e, view) {
    // Ordinary text keeps the browser's own menu, for copy and paste. Words that look wrong have theirs in spell.ts.
    const hit = objAt(view, e.target);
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
  const memo = dir < 0 ? memos(state, d).find((m) => m.open === head) : undefined;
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
  // From inside a note, Enter goes on to the paper and leaves the note whole.
  if (from === to && d.comments.some((c) => c.from < from && from <= c.to)) {
    view.dispatch({ changes: { from: line.to, insert: "\n\n" }, selection: { anchor: line.to + 2 }, scrollIntoView: true, userEvent: "input", annotations: exact.of(true) });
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
    const keep = [...d.wraps, ...d.files, ...d.tails, ...memos(state, d)].filter((w) => !(from <= w.from && w.to <= to)).flatMap((w) => [{ from: w.from, to: w.open }, { from: w.close, to: w.to }]).filter((k) => k.from < to && k.to > from).sort((a, b) => a.from - b.from);
    if (!keep.length) return tr;
    const cuts: { from: number; to: number; insert?: string }[] = [];
    let p = from;
    for (const k of keep) { if (k.from > p) cuts.push({ from: p, to: k.from }); p = Math.max(p, k.to); }
    if (p < to) cuts.push({ from: p, to });
    const at = keep[0].from <= from ? Math.min(to, keep[0].to) : from;
    if (text) { const c = cuts.find((x) => x.from === at); if (c) c.insert = text; else cuts.push({ from: at, to: at, insert: text }); }
    return redo(cuts.sort((a, b) => a.from - b.from), at + text.length);
  }
  if (!text || text.startsWith("\n")) return tr;
  const block = d.objs.find((o) => o.block && (from === o.dFrom || from === o.dTo));
  if (block) return from === block.dTo ? redo({ from, insert: `\n${text}` }, from + 1 + text.length) : redo({ from, insert: `${text}\n` }, from + text.length);
  const line = state.doc.lineAt(from);
  if (!line.text.trim() && line.from >= d.bodyFrom) {
    // Starting to write in the space between two paragraphs makes a new one.
    const above = line.number > 1 ? state.doc.line(line.number - 1).text.trim() : "", below = line.number < state.doc.lines ? state.doc.line(line.number + 1).text.trim() : "";
    const pre = above && !/^\\begin\{(?!document)[^}]*\}/.test(above) ? "\n" : "", post = below && !/^\\end\{(?!document)/.test(below) ? "\n" : "";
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

const selectBody: Command = (view) => { const d = view.state.field(model).doc; view.dispatch({ selection: { anchor: Math.min(d.bodyFrom ? d.bodyFrom + 1 : 0, d.bodyTo), head: d.bodyTo }, userEvent: "select" }); return true; };
const noMarks = (t: string) => t.replace(/[\ue000\ue002][^\n]*\n|\n?[\ue001\ue003]/g, "").replace(/[\ue000-\ue003]/g, "");

export function extensions() {
  return [
    sealed, model, guard, tidy,
    EditorView.clipboardInputFilter.of(noMarks), EditorView.clipboardOutputFilter.of(noMarks), mouse, history(), drawSelection(), EditorView.lineWrapping,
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
