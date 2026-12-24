/**
 * One piece of LaTeX with an editor of its own: a caption, a table cell, the inside of an equation.
 * Words are set in the text face, with commands drawn as what they print until the cursor reaches them.
 */
import { defaultKeymap } from "@codemirror/commands";
import { Annotation, EditorSelection, EditorState, Prec, RangeSetBuilder, StateEffect, StateField, type Extension, type Range } from "@codemirror/state";
import { Decoration, EditorView, keymap, placeholder, ViewPlugin, WidgetType, type DecorationSet, type KeyBinding, type ViewUpdate } from "@codemirror/view";
import { balanced } from "./bibtext";
import { parse, type Doc, type Span } from "./parse";
import { MARKS } from "./project";
import { drawObj, el } from "./render";
import { spellPiece } from "./spell";

/** The element a form edits. Forms read its source, and hand back the whole of it changed. */
export interface Host {
  src(): string;
  /** Puts the element's new source in the paper, with any packages it now needs. */
  put(next: string, event?: string, packages?: string[]): void;
  /** Where the element is in the paper. */
  at(): number;
  doc(): Doc; undo(): void; redo(): void;
  /** Back to the text, after the element. */
  done(): void;
}

export const tokens = ViewPlugin.fromClass(class {
  deco: DecorationSet;
  constructor(v: EditorView) { this.deco = this.build(v); }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged) this.deco = this.build(u.view); }
  build(v: EditorView) {
    const b = new RangeSetBuilder<Decoration>();
    for (const { from, to } of v.visibleRanges)
      for (const m of v.state.sliceDoc(from, to).matchAll(/(?<!\\)(%.*)|(\\[a-zA-Z]+\*?|\\.)|([{}$&^_[\]])/g))
        b.add(from + m.index, from + m.index + m[0].length, Decoration.mark({ class: m[1] ? "k-note" : m[2] ? "k-cmd" : "k-dim" }));
    return b.finish();
  }
}, { decorations: (p) => p.deco });

class Drawn extends WidgetType {
  constructor(readonly key: string, readonly make: () => HTMLElement) { super(); }
  eq(w: Drawn) { return w.key === this.key; }
  toDOM() { return this.make(); }
  ignoreEvent() { return false; }
}
const focused = StateEffect.define<boolean>();
/** Shows styled words, maths and citations as they print, and as written while the cursor is in them. */
function prose(doc: () => Doc): Extension {
  interface S { on: boolean; deco: DecorationSet; atomic: DecorationSet }
  const build = (state: EditorState, on: boolean): S => {
    const s = state.doc.toString(), base = doc(), d = parse(s, undefined, base), all: Range<Decoration>[] = [], atomic: Range<Decoration>[] = [], { from, to } = state.selection.main;
    const near = (x: Span) => on && from <= x.to && to >= x.from;
    const mark = (a: number, b: number, cls: string) => { if (b > a) all.push(Decoration.mark({ class: cls }).range(a, b)); };
    const hide = (a: number, b: number, w?: WidgetType) => { if (b > a) { const r = Decoration.replace({ widget: w }).range(a, b); all.push(r); atomic.push(r); } };
    for (const o of d.objs) { const src = s.slice(o.from, o.to); if (near(o)) mark(o.from, o.to, "k-cmd k-tex"); else hide(o.from, o.to, new Drawn(o.kind + src, () => { const n = drawObj({ ...o, block: false }, src, base, () => null, null); n.removeAttribute("role"); return n; })); }
    for (const w of d.wraps) {
      mark(w.open, w.close, `t-${w.style}`);
      if (near(w)) { mark(w.from, w.open, "k-dim k-tex"); mark(w.close, w.to, "k-dim k-tex"); } else { hide(w.from, w.open); hide(w.close, w.to); }
    }
    for (const h of d.hides) hide(h.from, h.to, h.text ? new Drawn(h.text, () => el("span", "", h.text!)) : undefined);
    for (const c of d.code) mark(c.from, c.to, "k-tex");
    // A line break in the file is only a space on the page.
    for (const m of s.matchAll(/[ \t]*\n[ \t]*/g)) { const a = m.index, b = a + m[0].length; if (![...d.objs, ...d.hides, ...d.comments].some((x) => x.from < b && x.to > a)) hide(a, b, new Drawn("join", () => el("span", "join", " "))); }
    return { on, deco: Decoration.set(all, true), atomic: Decoration.set(atomic, true) };
  };
  const field = StateField.define<S>({
    create: (s) => build(s, false),
    update(v, tr) { const f = tr.effects.find((e) => e.is(focused)); return f || tr.docChanged || tr.selection ? build(tr.state, f ? (f.value as boolean) : v.on) : v; },
    provide: (f) => [EditorView.decorations.from(f, (x) => x.deco), EditorView.atomicRanges.of((v) => v.state.field(f).atomic)],
  });
  return [field, EditorView.focusChangeEffect.of((_, on) => focused.of(on))];
}

const synced = Annotation.define<boolean>();
/** In the middle of $…$ */
const inMaths = (s: string) => (s.replace(/\\./g, "  ").match(/\$/g)?.length ?? 0) % 2 === 1;
/** Types a character, keeping brackets in pairs and ordinary signs safe for LaTeX. */
function type(v: EditorView, data: string, words: boolean): void {
  const { from, to, empty } = v.state.selection.main, before = v.state.sliceDoc(0, from), next = v.state.sliceDoc(to, to + 1), picked = v.state.sliceDoc(from, to), escaped = /(^|[^\\])(\\\\)*\\$/.test(before);
  let text = data, caret = data.length, over = false;
  if (!escaped) {
    if (data === "{") { text = `{${picked}}`; caret = 1 + picked.length; }
    else if ((data === "}" || (data === "$" && words && inMaths(before))) && empty && next === data) over = true;
    else if (data === "$" && words && !inMaths(before)) { text = `$${picked}$`; caret = 1 + picked.length; }
    else if (words && !inMaths(before) && /^[%&#_]$/.test(data)) { text = `\\${data}`; caret = 2; }
  }
  v.dispatch(over ? { selection: { anchor: to + 1 }, userEvent: "select" } : { changes: { from, to, insert: text }, selection: { anchor: from + caret }, userEvent: "input.type", scrollIntoView: true });
}
/** Pasted words have their signs escaped; pasted LaTeX is left alone. */
export const safe = (t: string) => (/\\[a-zA-Z&%$#_]|\$[^$]+\$/.test(t) && balanced(t) ? t : t.replace(/[\\{}&%$#_]/g, (c) => (c === "\\" ? "\\textbackslash{}" : `\\${c}`)));

export interface PieceOptions {
  span(src: string): Span | null;
  /** Space at the ends is not part of it, so it stays here while you type and out of the paper. */
  trim?: boolean;
  label: string; words?: boolean; /** Names and titles in any language, so spelling isn’t checked. */ names?: boolean; ghost?: string; keys?: KeyBinding[]; cls?: string;
  /** Given pasted text first. True if it dealt with it. */
  paste?(t: string, html: string): boolean;
  change?(v: EditorView, typed: boolean): void;
}
export class Piece {
  readonly view: EditorView;
  /** The text here is half-typed and not yet in the paper. */
  held = false;
  constructor(private host: Host, private o: PieceOptions) {
    const src = host.src(), at = o.span(src);
    this.view = new EditorView({
      state: EditorState.create({ doc: at ? src.slice(at.from, at.to) : "", extensions: [
        o.words ? [prose(() => host.doc()), o.names ? [] : spellPiece(() => host.doc())] : tokens, EditorView.lineWrapping, EditorState.tabSize.of(2), o.ghost ? placeholder(o.ghost) : [],
        EditorView.contentAttributes.of({ "aria-label": o.label, spellcheck: "false" }), EditorView.editorAttributes.of({ class: `piece ${o.words ? "words" : "tex-src"} ${o.cls ?? ""}` }),
        EditorView.domEventHandlers({
          beforeinput(e, v) { if (e.inputType !== "insertText" || !e.data || e.isComposing || v.composing) return false; e.preventDefault(); for (const c of e.data) type(v, c, !!o.words); return true; },
          paste(e, v) {
            const t = (e.clipboardData?.getData("text/plain") ?? "").replace(/[\ue000-\ue003]/g, "").replace(/\r\n?/g, "\n");
            if (!t) return false;
            e.preventDefault();
            if (o.paste?.(t, e.clipboardData?.getData("text/html") ?? "")) return true;
            v.dispatch(v.state.replaceSelection(o.words ? safe(t.trim().replace(/\s*\n\s*/g, " ")) : t), { userEvent: "input.paste", scrollIntoView: true });
            return true;
          },
        }),
        Prec.high(keymap.of([
          ...(o.keys ?? []),
          { key: "Backspace", run: (v) => { const { from, empty } = v.state.selection.main; if (!empty || !/^(\{\}|\$\$)$/.test(v.state.sliceDoc(from - 1, from + 1))) return false; v.dispatch({ changes: { from: from - 1, to: from + 1 }, userEvent: "delete.backward" }); return true; } },
          { key: "Mod-b", run: (v) => wrap(v, "textbf"), preventDefault: true }, { key: "Mod-i", run: (v) => wrap(v, "emph"), preventDefault: true },
          { key: "Mod-Enter", run: () => { host.done(); return true; } },
          { key: "Mod-z", run: () => { this.held = false; host.undo(); this.sync(); return true; }, preventDefault: true }, { key: "Mod-y", run: () => { host.redo(); return true; }, preventDefault: true }, { key: "Mod-Shift-z", run: () => { host.redo(); return true; }, preventDefault: true },
        ])),
        keymap.of(defaultKeymap),
        EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(synced))) this.push(u.transactions.some((t) => t.isUserEvent("delete"))); if (u.docChanged || u.selectionSet) o.change?.(u.view, u.docChanged && !u.transactions.some((t) => t.annotation(synced))); }),
      ] }),
    });
    const wrap = (v: EditorView, cmd: string) => { if (!o.words) return true; const { from, to } = v.state.selection.main; v.dispatch({ changes: [{ from, insert: `\\${cmd}{` }, { from: to, insert: "}" }], selection: EditorSelection.range(from + cmd.length + 2, to + cmd.length + 2), userEvent: "input" }); return true; };
  }
  get dom() { return this.view.dom; }
  get focused() { return this.view.hasFocus; }
  private push(gone: boolean) {
    const all = this.view.state.doc.toString(), text = this.o.trim ? all.trim() : all, src = this.host.src(), at = this.o.span(src);
    // A missing bracket would swallow what follows it, so wait until it is closed.
    const next = at ? src.slice(0, at.from) + text + src.slice(at.to) : "", then = at && this.o.span(next);
    // So does anything after which this piece could no longer be found where it was.
    this.held = !then || next.slice(then.from, then.to) !== text || !balanced(text) || MARKS.test(text) || (!!this.o.words && inMaths(text));
    this.dom.classList.toggle("held", this.held);
    if (!this.held) this.host.put(next, gone ? "delete.backward" : "input.type");
  }
  /** Takes in a change made elsewhere. False if the piece is no longer there. */
  sync(): boolean {
    const src = this.host.src(), at = this.o.span(src);
    if (!at) return false;
    const want = src.slice(at.from, at.to), have = this.view.state.doc.toString();
    if (want === (this.o.trim && this.focused ? have.trim() : have) || (this.held && this.focused)) return true;
    this.held = false; this.dom.classList.remove("held");
    let a = 0, b = 0;
    while (a < want.length && a < have.length && want[a] === have[a]) a++;
    while (b < want.length - a && b < have.length - a && want.at(-1 - b) === have.at(-1 - b)) b++;
    this.view.dispatch({ changes: { from: a, to: have.length - b, insert: want.slice(a, want.length - b) }, annotations: synced.of(true) });
    return true;
  }
  focus(all = false) { const s = this.view.state.doc.toString(), n = s.length - (!all && /[_^]\{\}$/.test(s) ? 1 : 0); this.view.dispatch({ selection: { anchor: all ? 0 : n, head: n } }); this.view.contentDOM.focus({ preventScroll: true }); }
  destroy() { this.view.destroy(); }
}
