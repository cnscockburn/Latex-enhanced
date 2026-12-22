/** The right column: the source of whatever you are on, and controls where they help. */
import { defaultKeymap, redo, undo } from "@codemirror/commands";
import { Annotation, EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { closePanel, fromPanel, model, type Session } from "./editor";
import { el, math } from "./render";
import { readPlot, setOption, type Change, type Plot } from "./plot";

const synced = Annotation.define<boolean>();
const tokens = ViewPlugin.fromClass(class {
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

export class Panel {
  readonly dom = el("aside", "panel");
  private uid = 0;
  private shape = "";
  private views: EditorView[] = [];
  private status = el("p", "p-note");
  private controls: ((p: Plot | null) => void) | null = null;

  constructor(private main: EditorView) {
    this.dom.hidden = true;
    this.dom.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePanel(this.main); } });
  }
  get focused() { return this.dom.contains(document.activeElement); }
  focus() {
    const v = this.views[this.views.length > 1 && this.dom.dataset.kind === "cite" ? 1 : 0];
    if (!v) { this.dom.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }); return; }
    v.contentDOM.focus({ preventScroll: true });
    if (!v.state.selection.main.head) v.dispatch({ selection: { anchor: this.caret(v.state.doc.toString()) } });
  }
  /** Starts the caret at the useful end: after the content, inside any closing command. */
  private caret(s: string) { return s.length - (/(\s*\\end\{[^}]*\}\s*|\$\$?|\}(\s*\\label\{[^}]*\})?)$/.exec(s)?.[0].length ?? 0); }

  update() {
    const s = this.main.state.field(model).session;
    if (!s) {
      if (this.dom.hidden) return;
      this.dom.hidden = true; this.uid = 0; this.destroy();
      return;
    }
    const shape = s.fields.map((f) => f.label).join("|") + (s.note ?? "");
    if (s.uid !== this.uid || (shape !== this.shape && !this.focused)) { this.uid = s.uid; this.shape = shape; this.build(s); } else this.sync(s);
    this.report(s);
    this.placeNow();
  }
  private destroy() { this.views.forEach((v) => v.destroy()); this.views = []; this.controls = null; }

  private build(s: Session) {
    this.destroy();
    const esc = el("button", "p-esc", "Esc");
    esc.type = "button"; esc.setAttribute("aria-label", "Close and return to the text");
    esc.onclick = () => closePanel(this.main);
    this.dom.replaceChildren(el("div", "p-head", el("span", "", s.title), esc));
    this.dom.dataset.kind = s.kind;
    this.dom.setAttribute("aria-label", s.title);
    if (s.kind === "figure") { const c = el("div", "p-controls"); this.dom.append(c); this.controls = this.figure(c); }
    s.fields.forEach((f, i) => {
      if (f.label && s.fields.length > 1) this.dom.append(el("div", "p-label", f.label));
      const v = new EditorView({
        state: EditorState.create({ doc: this.main.state.sliceDoc(f.from, f.to), extensions: [
          tokens, EditorView.lineWrapping, EditorState.tabSize.of(2),
          EditorView.contentAttributes.of({ "aria-label": `${s.title}${f.label ? `, ${f.label.toLowerCase()}` : ""}, LaTeX` }),
          keymap.of([{ key: "Mod-z", run: () => undo(this.main), preventDefault: true }, { key: "Mod-y", run: () => redo(this.main), preventDefault: true }, { key: "Mod-Shift-z", run: () => redo(this.main), preventDefault: true }, ...defaultKeymap]),
          EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(synced))) this.push(i, u); }),
        ] }),
        parent: this.dom,
      });
      this.views.push(v);
    });
    this.status = el("p", "p-note");
    this.status.setAttribute("role", "status");
    this.dom.append(this.status);
    this.dom.hidden = false;
  }

  /** Copies an edit made here into the document, touching only the characters that changed. */
  private push(i: number, u: ViewUpdate) {
    const s = this.main.state.field(model).session;
    if (!s) return;
    const changes: Change[] = [], base = s.fields[i].from;
    u.changes.iterChanges((from, to, _a, _b, ins) => changes.push({ from: base + from, to: base + to, insert: ins.toString() }));
    this.apply(changes, u.transactions.some((t) => t.isUserEvent("delete")) ? "delete.backward" : "input.type");
  }
  private apply(changes: Change[], userEvent: string) {
    const s = this.main.state.field(model).session!, set = this.main.state.changes(changes);
    const keep = s.kind === "heading" || s.kind === "refs" ? undefined : { anchor: set.mapPos(s.from, -1), head: set.mapPos(s.to, 1) };
    this.main.dispatch({ changes: set, selection: keep, annotations: fromPanel.of(true), userEvent });
  }
  private sync(s: Session) {
    this.views.forEach((v, i) => {
      const f = s.fields[i];
      if (!f) return;
      const want = this.main.state.sliceDoc(f.from, f.to), have = v.state.doc.toString();
      if (want === have) return;
      let a = 0, b = 0;
      while (a < want.length && a < have.length && want[a] === have[a]) a++;
      while (b < want.length - a && b < have.length - a && want.at(-1 - b) === have.at(-1 - b)) b++;
      v.dispatch({ changes: { from: a, to: have.length - b, insert: want.slice(a, want.length - b) }, annotations: synced.of(true) });
    });
    this.controls?.(readPlot(this.main.state.sliceDoc(s.from, s.to)));
  }
  private report(s: Session) {
    let t = s.note ?? "", bad = false;
    if (s.kind === "math" || s.kind === "display") {
      const e = math(this.main.state.sliceDoc(s.from, s.to), s.kind === "display", this.main.state.field(model).doc).error;
      if (e) { t = `Not finished, or not supported here: ${e}`; bad = true; }
    }
    if (this.status.textContent !== t) this.status.textContent = t;
    this.status.classList.toggle("bad", bad);
  }

  private figure(box: HTMLElement) {
    const edit = (f: (src: string, p: Plot) => Change | null) => {
      const s = this.main.state.field(model).session;
      if (!s) return;
      const src = this.main.state.sliceDoc(s.from, s.to), p = readPlot(src), c = p && f(src, p);
      if (c) this.apply([{ from: s.from + c.from, to: s.from + c.to, insert: c.insert }], "input.control");
    };
    const range = el("input"), rangeText = el("span");
    range.type = "range";
    range.oninput = () => edit((src, p) => setOption(src, p.opts, p.axis.from + "\\begin{axis}".length, "xmax", range.value));
    const row = el("label", "p-row", rangeText, range), checks = el("div");
    const s0 = this.main.state.field(model).session!, first = readPlot(this.main.state.sliceDoc(s0.from, s0.to));
    let count = -1;
    const show = (p: Plot | null) => {
      box.hidden = !p;
      if (!p) return;
      const step = Number((10 ** Math.floor(Math.log10((p.dataMax - p.dataMin) / 10))).toPrecision(3));
      range.min = String(Number((p.xmin + step).toPrecision(6))); range.max = String(Math.max(p.dataMax, p.xmax)); range.step = String(step);
      range.value = String(p.xmax);
      rangeText.textContent = `Up to ${p.xmax}`;
      range.setAttribute("aria-label", `Right-hand end of the horizontal axis${p.xlabel ? `, ${p.xlabel}` : ""}`);
      if (p.series.length !== count) {
        count = p.series.length;
        const check = (name: string, on: (yes: boolean) => void) => { const i = el("input"); i.type = "checkbox"; i.onchange = () => on(i.checked); checks.append(el("label", "p-row check", i, el("span", "", name))); };
        checks.replaceChildren();
        p.series.forEach((_, k) => check("", (yes) => edit((src, q) => setOption(src, q.series[k].opts, q.series[k].at, "draw", yes ? null : "none"))));
        check("Grid lines", (yes) => edit((src, q) => setOption(src, q.opts, q.axis.from + "\\begin{axis}".length, "grid", yes ? "major" : "none")));
      }
      checks.querySelectorAll("label").forEach((l, k) => {
        const q = p.series[k];
        l.querySelector("input")!.checked = q ? !q.hidden : p.grid;
        if (q) l.querySelector("span")!.textContent = q.name || `Series ${k + 1}`;
      });
    };
    box.append(row, checks);
    show(first);
    return show;
  }

  /** Lines the column up with the thing it describes. */
  place() { this.main.requestMeasure({ key: "panel", read: () => this.top(), write: (t) => this.move(t) }); }
  /** Same, before the next frame, so focusing the column can never scroll the page. */
  private placeNow() { this.move(this.top()); }
  private move(top: number | null) { if (top !== null) this.dom.style.setProperty("--top", `${Math.max(0, Math.round(top))}px`); }
  private top(): number | null {
    const v = this.main, s = v.state.field(model).session;
    if (!s || this.dom.hidden) return null;
    let n: Element | null | undefined = v.contentDOM.querySelector(".o.open");
    if (s.key) n = v.contentDOM.querySelector(`.ref-entry[data-key="${CSS.escape(s.key)}"]`) ?? n;
    if (s.kind === "heading") { const at = v.domAtPos(s.fields[0].from).node; n = (at instanceof Element ? at : at.parentElement)?.closest(".cm-line")?.querySelector(".t-h1, .t-h2, .t-h3, .t-h4"); }
    return n ? n.getBoundingClientRect().top - this.dom.parentElement!.getBoundingClientRect().top : null;
  }
}
