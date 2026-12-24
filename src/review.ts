/**
 * The card for a suggested edit, a task or a note, under the words it is about.
 * In Review, typing over the paper opens it, so nothing typed there changes the paper itself.
 */
import { isolateHistory, undo, undoDepth } from "@codemirror/commands";
import { Prec, StateEffect, StateField, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, keymap, type Command, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { exact, model, newWords, notesIn } from "./editor";
import { modeOf, setMode } from "./mode";
import { addNote, drawnIn, narrow, TAGS, wording, wordsAt, type Note } from "./notes";
import type { Span } from "./parse";
import { Piece, safe } from "./piece";
import { el, objName } from "./render";

export type Way = "edit" | "todo" | "note";
export interface ReviewDesk { say(t: string): void; /** The name to put on what is added, if any. */ by(): string; /** Shows a note that is already there. */ show(from: number): void; opened(): void }
interface Draft { on: Span; /** The new wording so far, or null for a task or note. */ now: string | null }
const draft = StateEffect.define<Draft | null>();
/** What the card will do, drawn on the words themselves while it is being written. */
export const drafting = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(old, tr) {
    let now = old.map(tr.changes);
    for (const e of tr.effects) if (e.is(draft)) now = e.value ? drawDraft(tr.newDoc.toString(), e.value, tr.state) : Decoration.none;
    return now;
  },
  provide: (f) => EditorView.decorations.from(f),
});
function drawDraft(s: string, { on, now }: Draft, state: EditorState) {
  // Once the wording differs, the change itself shows where it is.
  const all = now === null || now === s.slice(on.from, on.to) ? [Decoration.mark({ class: "about-now" }).range(on.from, on.to)] : [], d = state.field(model).doc;
  if (now !== null) for (const c of wording(s, { on, now } as Note)) {
    if (c.to > c.from) all.push(Decoration.mark({ class: "edit-was" }).range(c.from, c.to));
    if (c.insert.trim()) all.push(Decoration.widget({ widget: newWords(c.insert, d, c.from === c.to), side: 1 }).range(c.to));
  }
  return Decoration.set(all, true);
}
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const WAYS: [Way, string][] = [["edit", "New wording"], ["todo", "Task"], ["note", "Note"]];

export class Review {
  private box = el("section", "rv");
  private on: Span | null = null; private at = 0; private way: Way = "edit"; private was = ""; private now = "";
  private piece: Piece | null = null; private save: () => void = () => {};
  /** What was in the paper's history when reviewing began. Undo goes back no further. */ private floor = 0;
  constructor(private view: EditorView, private x: ReviewDesk) {
    this.box.hidden = true; document.body.append(this.box);
    this.box.onkeydown = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); } };
    addEventListener("mousedown", (e) => { if (!this.box.hidden && !this.box.contains(e.target as Node) && !this.written) this.close(false); }, true);
    addEventListener("resize", () => this.place());
  }
  get open() { return !this.box.hidden; }
  private get text() { return this.view.state.doc.toString(); }
  private get doc() { return this.view.state.field(model).doc; }
  private get written() { return this.way === "edit" ? this.now !== this.was : !!this.box.querySelector<HTMLTextAreaElement>(".rv-what")?.value.trim(); }
  begin() { this.floor = undoDepth(this.view.state); }

  /** Opens under the words selected, or where the cursor is. `put` is what was typed or pasted over them, and `cut` letters to take out before it. */
  start(way: Way, put?: string, cut = 0) {
    const s = this.text, d = this.doc, { from, to } = this.view.state.selection.main, edits = notesIn(this.view.state).filter(drawnIn).map((n) => ({ n, ...n.on! }));
    let on = from < to || way === "edit" ? wordsAt(s, d, from, to) : null;
    if (way === "edit") {
      const hit = edits.find((x) => (from < to ? x.from < to && x.to > from : x.from < from && from < x.to));
      if (hit) { this.x.show(hit.n.from); return; }
      // Other suggestions in the sentence are left as they are.
      if (on && from === to) for (const x of edits) { if (x.to <= from) on.from = Math.max(on.from, x.to); else if (x.from >= to) on.to = Math.min(on.to, x.from); }
      if (on && from === to) on = wordsAt(s, d, on.from, on.to);
      if (!on) { this.x.say("Select words in one paragraph to suggest new wording"); return; }
    }
    this.close(false);
    this.on = on; this.at = Math.max(from, d.bodyFrom); this.was = this.now = on ? s.slice(on.from, on.to) : "";
    let caret = this.now.length;
    if (on && put !== undefined) {
      const a = Math.min(Math.max(from - cut, on.from), on.to) - on.from, b = Math.min(Math.max(to, on.from), on.to) - on.from;
      this.now = this.was.slice(0, a) + put + this.was.slice(b); caret = a + put.length;
    } else if (on && from === to) caret = Math.min(Math.max(from - on.from, 0), this.now.length);
    this.x.opened();
    this.draw(way, caret, from < to && put === undefined);
  }
  /** Suggests taking out the words selected. */
  strike() {
    const { from, to } = this.view.state.selection.main, on = wordsAt(this.text, this.doc, from, to);
    if (!on || from === to) { this.start(on ? "edit" : "todo"); return; }
    if (notesIn(this.view.state).some((n) => drawnIn(n) && n.on!.from < on.to && n.on!.to > on.from)) { this.start("edit"); return; }
    this.on = on; this.add("edit", "", "", "", on);
  }
  private add(kind: Way, text: string, tag: string, now: string, on: Span | null) {
    const c = addNote(this.text, this.doc, on ? on.from : this.at, { kind, text, tag, by: this.x.by(), on, now }).change, end = on ? on.to : this.at;
    this.close(false);
    this.view.dispatch({ changes: c, selection: { anchor: end }, annotations: [exact.of(true), isolateHistory.of("full")], userEvent: "note" });
    this.view.focus();
    this.x.say(kind === "edit" ? (now ? "Edit suggested" : "Suggested deleting those words") : kind === "todo" ? "Task added" : "Note added");
  }
  close(focus = true) {
    if (this.box.hidden) return;
    this.box.hidden = true; this.box.replaceChildren(); this.piece?.destroy(); this.piece = null; this.way = "todo";
    this.view.dispatch({ effects: draft.of(null) });
    if (focus) this.view.focus();
  }
  changed(u: ViewUpdate) {
    if (this.box.hidden) return;
    if (u.docChanged) { this.at = u.changes.mapPos(this.at); if (this.on) { const from = u.changes.mapPos(this.on.from, 1), to = u.changes.mapPos(this.on.to, -1); if (to <= from) { queueMicrotask(() => this.close(false)); return; } this.on = { from, to }; } }
    if (u.docChanged || u.geometryChanged) this.place();
  }
  private light() { this.view.dispatch({ effects: draft.of(this.on && { on: this.on, now: this.way === "edit" ? this.now : null }) }); this.place(); }

  private draw(way: Way, caret = this.now.length, all = false) {
    const said = this.box.querySelector<HTMLTextAreaElement>(".rv-what")?.value ?? "";
    this.piece?.destroy(); this.piece = null; this.way = way; this.box.hidden = false;
    const ways = el("div", "seg rv-ways"), can = WAYS.filter(([w]) => w !== "edit" || this.on);
    ways.setAttribute("role", "radiogroup"); ways.setAttribute("aria-label", "What to add");
    ways.append(...can.map(([w, name]) => { const b = button("", () => { if (w !== this.way) this.draw(w); }, name); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(w === way)); b.tabIndex = w === way ? 0 : -1; return b; }));
    ways.onkeydown = (e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!by) return; e.preventDefault(); const l = [...ways.children] as HTMLElement[]; l[(l.indexOf(document.activeElement as HTMLElement) + by + l.length) % l.length].click(); this.box.querySelector<HTMLElement>(".rv-ways [aria-checked=true]")?.focus(); };
    const what = el("textarea", "tk-area rv-what"), news = el("span", "rv-news"), kind = el("select", "tk-kind"), go = button("act tk-first", () => this.save(), { edit: "Suggest", todo: "Add task", note: "Add note" }[way]);
    what.rows = 1; what.value = said; news.setAttribute("role", "status");
    what.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); this.save(); } };
    kind.setAttribute("aria-label", "Kind of task"); kind.append(...TAGS.map(([k, name, why]) => { const o = el("option", "", name); o.value = k; o.title = why; return o; }));
    const o = this.doc.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= this.at && this.at <= x.to), says = this.on ? "" : o ? `About ${objName(o)}` : "About this paragraph";
    const ready = () => { go.disabled = way === "edit" ? this.now.trim() === this.was.trim() : !what.value.trim(); if (way === "edit") go.textContent = this.now.trim() ? "Suggest" : "Suggest deleting"; };
    if (way === "edit") {
      what.placeholder = "Reason (optional)"; what.setAttribute("aria-label", "Reason (optional)");
      const past: string[] = [];
      this.save = () => {
        if (this.piece?.held) { news.textContent = "Close the bracket or formula first"; return; }
        if (!this.on || this.now.trim() === this.was.trim()) { news.textContent = "Change the words first"; return; }
        const n = narrow(this.text, this.doc, this.on, this.now.trim());
        this.add("edit", what.value, "", n.now.trim(), n.on);
      };
      this.piece = new Piece({ src: () => this.now, put: (t) => { past.push(this.now); this.now = t; news.textContent = ""; ready(); this.light(); }, at: () => 0, doc: () => this.doc, undo: () => { this.now = past.pop() ?? this.now; ready(); this.light(); }, redo: () => {}, done: () => this.save() },
        { span: (t) => ({ from: 0, to: t.length }), label: "New wording", words: true, keys: [{ key: "Enter", run: () => { this.save(); return true; } }], ghost: "Leave empty to suggest deleting the words" });
    } else {
      what.placeholder = way === "todo" ? "What needs doing?" : "Write a note"; what.setAttribute("aria-label", way === "todo" ? "Task" : "Note"); what.oninput = ready;
      this.save = () => { if (!what.value.trim()) { what.focus(); return; } this.add(way, what.value, way === "todo" ? kind.value : "", "", this.on); };
    }
    this.box.setAttribute("aria-label", way === "edit" ? "Suggest an edit" : way === "todo" ? "Add a task" : "Add a note");
    this.box.replaceChildren(ways, ...(says ? [el("p", "rv-on", says)] : []), ...(this.piece ? [this.piece.dom] : []), what, el("div", "rv-do", go, button("act", () => this.close(), "Cancel"), news, ...(way === "todo" ? [kind] : [])));
    ready(); this.light();
    if (this.piece) { const n = this.piece.view.state.doc.length; this.piece.view.dispatch({ selection: all ? { anchor: 0, head: n } : { anchor: Math.min(caret, n) } }); this.piece.view.contentDOM.focus({ preventScroll: true }); } else what.focus({ preventScroll: true });
    // Keeps the card, and the words above it, in the window.
    requestAnimationFrame(() => { this.place(); const r = this.box.getBoundingClientRect(), by = r.bottom + 20 - innerHeight; if (r.top < 90) scrollBy(0, r.top - innerHeight / 2); else if (by > 0) scrollBy(0, by); });
  }
  private place() {
    if (this.box.hidden) return;
    this.view.requestMeasure({
      key: this,
      read: () => { const p = this.on?.to ?? this.at, a = this.view.coordsAtPos(this.on?.from ?? p, 1), z = this.view.coordsAtPos(p, -1) ?? a, t = this.view.contentDOM.getBoundingClientRect(); return z && { x: Math.max(t.left - 16, Math.min((a ?? z).left - 17, t.right - this.box.offsetWidth + 16)), y: z.bottom + scrollY + 8, wide: document.documentElement.clientWidth }; },
      write: (r) => { if (!r) return; this.box.style.left = `${Math.max(12, Math.min(r.x, r.wide - this.box.offsetWidth - 12))}px`; this.box.style.top = `${r.y}px`; },
    });
  }

  /** In Review, the keys that would change the paper suggest a change instead. */
  static keys(get: () => Review) {
    const only = (f: (v: EditorView, r: Review) => void): Command => (v) => { if (modeOf(v.state) !== "review") return false; f(v, get()); return true; };
    const rub = (dir: 1 | -1) => only((v, r) => {
      const { from, to } = v.state.selection.main, d = v.state.field(model).doc;
      if (from < to) { r.strike(); return; }
      const near = [...d.objs, ...d.hides].find((x) => !x.block && (dir < 0 ? x.to : x.from) === from), edge = d.wraps.some((w) => [w.from, w.open, w.close, w.to].includes(from)), size = edge ? 0 : near ? near.to - near.from : 1;
      if (dir < 0) r.start("edit", "", size); else { v.dispatch({ selection: { anchor: Math.min(from + size, d.bodyTo) } }); r.start("edit", "", size); }
    });
    const none = only(() => {});
    return Prec.highest([
      EditorView.domEventHandlers({
        beforeinput(e, v) { if (modeOf(v.state) !== "review" || !/^insertText$/.test(e.inputType) || !e.data) return false; e.preventDefault(); const { from, to } = v.state.selection.main; if (from < to && !wordsAt(v.state.doc.toString(), v.state.field(model).doc, from, to)) get().start("todo"); else get().start("edit", safe(e.data)); return true; },
        paste(e, v) { if (modeOf(v.state) !== "review") return false; e.preventDefault(); const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/[\ue000-\ue003]/g, "").replace(/\s+/g, " ").trim(); if (t) get().start("edit", safe(t)); return true; },
      }),
      keymap.of([
        { key: "Backspace", run: rub(-1) }, { key: "Delete", run: rub(1) }, { key: "Mod-b", run: none }, { key: "Mod-i", run: none },
        { key: "Enter", run: only((v, r) => { if (!v.state.selection.main.empty) r.start("todo"); }), shift: none },
        { key: "Mod-z", run: only((v, r) => { if (undoDepth(v.state) > r.floor) undo(v); else r.x.say("Nothing to undo in this review"); }) },
      ]),
    ]);
  }
}
export const change = (view: EditorView, m: "edit" | "review" | "view") => view.dispatch({ effects: setMode.of(m) });
