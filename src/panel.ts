/** The right column: the source of whatever you are on, and controls where they help. */
import { readPics } from "./pictures";
import { defaultKeymap, redo, undo } from "@codemirror/commands";
import { Annotation, EditorState } from "@codemirror/state";
import { EditorView, keymap, type ViewUpdate } from "@codemirror/view";
import { closePanel, fromPanel, model, type Field, type Session } from "./editor";
import { shortNames, yearOf } from "./bib";
import { CiteForm, ItemForm, itemSpan, readCite } from "./citeform";
import { RefCard } from "./refcard";
import { el, math, richText, statusOf } from "./render";
import { need } from "./elements";
import { DiagramForm, GraphForm, MathForm, NoteForm, PictureForm, readDiagram, readPicture, RefForm, shell, type Form } from "./forms";
import { TableForm } from "./tableform";
import { readGrid } from "./grid";
import { tokens, type Host } from "./piece";
import { readPlot, type Change } from "./plot";

/** What the column asks of the rest of the app. */
export interface Desk {
  picture(from: HTMLElement, now: string, done: (name: string) => void): void;
  works(from: HTMLElement, now: string[], done: (keys: string[], bib: Change[]) => void): void;
  diagram(now: string, done: ((name: string) => void) | null): void;
  added(packages: string[]): void;
}

const TOP = 78;
const synced = Annotation.define<boolean>();
export class Panel {
  readonly dom = el("aside", "panel");
  private uid = 0;
  private shape = "";
  private views: { i: number; v: EditorView }[] = [];
  private card: RefCard | null = null;
  private cite: CiteForm | null = null;
  private item: ItemForm | null = null;
  private picks: (() => void) | null = null;
  /** Which of a citation's works is showing, and whether as code. */
  private pick = 0;
  private code = false;
  /** How far the column is lifted so all of it can be seen. */
  private shift = 0;
  private unfit = false;
  private status = el("p", "p-note");
  private form: Form | null = null;
  private flip = el("button", "act");

  constructor(private main: EditorView, private desk: Desk) {
    this.dom.hidden = true;
    new ResizeObserver(() => { if (!this.dom.hidden && this.dom.getBoundingClientRect().bottom > innerHeight) { this.fit(); this.placeNow(); } }).observe(this.dom);
    this.dom.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePanel(this.main); } });
  }
  get focused() { return this.dom.contains(document.activeElement); }
  focus(fresh = false) {
    if (this.form) { this.form.focus(fresh); return; }
    const words = this.cite ?? this.card ?? this.item;
    if (words) { words.focus(); return; }
    const v = this.views[0]?.v;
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
    if (s.uid !== this.uid || (shape !== this.shape && !this.focused)) { if (s.uid !== this.uid) { this.pick = 0; this.code = false; } this.uid = s.uid; this.shape = shape; this.build(s); this.shift = 0; this.unfit = true; this.place(); } else this.sync(s);
    this.report(s);
    this.placeNow();
  }
  private destroy() { this.views.forEach((x) => x.v.destroy()); this.views = []; this.form?.destroy(); this.form = null; this.card = this.cite = null; this.item?.destroy(); this.item = null; this.picks = null; }
  /** Crossref has answered something. */
  judged() { this.card?.judge(); this.picks?.(); }

  /** The .bib entry a field covers. */
  private entry(f: Field | undefined) {
    const d = this.main.state.field(model).doc, b = f && [...d.bib.values()].find((x) => x.entry && x.from === f.from), t = b && d.tails.find((x) => x.open <= b.from && b.to <= x.close);
    return b?.entry && t ? { e: b.entry, bib: this.main.state.sliceDoc(t.open, t.close), base: t.open, label: b.label } : null;
  }
  private keys(s: Session) { return /\{([^}]*)\}\s*$/.exec(this.main.state.sliceDoc(s.from, s.to))?.[1].split(",").map((k) => k.trim()).filter(Boolean) ?? []; }
  /** A reference written in the paper itself that a field covers. */
  private typed(f: Field | undefined) { const b = f && [...this.main.state.field(model).doc.bib.values()].find((x) => !x.entry && x.from === f.from); return b && itemSpan(this.main.state.sliceDoc(b.from, b.to)) ? b : null; }
  /** A form's way to one field of what is open: it reads it, and puts it back changed. */
  private hostOf(i: number): Host {
    const f = () => this.main.state.field(model).session!.fields[i], src = () => { const x = f(); return x ? this.main.state.sliceDoc(x.from, x.to) : ""; };
    return {
      src, at: () => f().from, doc: () => this.main.state.field(model).doc, undo: () => undo(this.main), redo: () => redo(this.main), done: () => closePanel(this.main),
      put: (next, event = "input") => {
        const was = src(), at = f().from; let a = 0, b = 0;
        while (a < was.length && a < next.length && was[a] === next[a]) a++;
        while (b < was.length - a && b < next.length - a && was.at(-1 - b) === next.at(-1 - b)) b++;
        if (was !== next) this.apply([{ from: at + a, to: at + was.length - b, insert: next.slice(a, next.length - b) }], event);
      },
    };
  }
  private references(s: Session) {
    const works = s.fields.map((f, i) => ({ i, f })).filter(({ f }) => this.entry(f) || this.typed(f)), at = works[Math.min(this.pick, works.length - 1)].i, cited = s.kind === "cite";
    // What was clicked comes first: the citation as it stands in the text.
    if (cited) {
      if (!this.code && readCite(this.main.state.sliceDoc(s.from, s.to))) { this.cite = new CiteForm(this.hostOf(0)); this.dom.append(this.cite.dom); }
      else { this.dom.append(el("div", "p-label", "In the text")); this.source(s, 0); }
      this.dom.append(el("div", "p-label p-part", works.length > 1 ? "References" : "Reference"));
    }
    if (works.length > 1) {
      const list = el("div", "works");
      list.append(...works.map(({ i }, k) => {
        const x = this.entry(s.fields[i]), d = this.main.state.field(model).doc, t = this.typed(s.fields[i]), b = el("button", "", el("span", "n", d.numeric ? `[${x?.label ?? t!.label}]` : ""), el("span", "", x ? `${shortNames(x.e).replace(/[{}]/g, "")}, ${yearOf(x.e)}` : d.numeric ? richText(this.main.state.sliceDoc(t!.bodyFrom, t!.to).trim().slice(0, 60), d) : t!.label.replace(/\s*\(/, ", ").replace(/\).*$/, "")), el("span", "s"));
        b.type = "button"; b.setAttribute("aria-pressed", String(i === at));
        b.onclick = () => { this.pick = k; this.build(this.main.state.field(model).session!); (this.card ?? this.item)?.focus(); };
        return b;
      }));
      this.picks = () => [...list.children].forEach((b, k) => { const x = this.entry(this.main.state.field(model).session?.fields[works[k].i]); if (x) { const t = statusOf(x.e); const n = b.querySelector<HTMLElement>(".s")!; n.textContent = t.text; n.className = `s ${t.cls}`; } });
      this.picks();
      this.dom.append(list);
    }
    if (this.code) this.source(s, at);
    else if (this.entry(s.fields[at])) {
      this.card = new RefCard({
        now: () => this.entry(this.main.state.field(model).session?.fields[at]),
        change: (c, event) => this.apply([c], event), undo: () => undo(this.main), redo: () => redo(this.main),
      });
      this.dom.append(this.card.dom);
    } else { this.item = new ItemForm(this.hostOf(at)); this.dom.append(this.item.dom); }
    const flip = el("button", "act", this.code ? "Show as a form" : "Show as code");
    flip.type = "button"; flip.onclick = () => { this.code = !this.code; this.build(this.main.state.field(model).session!); this.focus(); };
    const more = el("button", "act", "Add or remove references");
    more.type = "button"; more.onclick = () => this.desk.works(more, this.keys(s), (keys, bib) => {
      const n = this.main.state.field(model).session, src = n && this.main.state.sliceDoc(n.from, n.to), k = (src?.lastIndexOf("{") ?? -1) + 1;
      if (n && src && k && keys.length) { this.apply([...bib, { from: n.from + k, to: n.from + src.lastIndexOf("}"), insert: keys.join(",") }], "input"); this.pick = keys.length - 1; this.focus(); }
    });
    this.dom.append(el("p", "p-foot", ...(cited ? [more] : []), flip));
  }

  private build(s: Session) {
    this.destroy();
    const esc = el("button", "p-esc", "Esc");
    esc.type = "button"; esc.setAttribute("aria-label", "Close and return to the text");
    esc.onclick = () => closePanel(this.main);
    this.dom.replaceChildren(el("div", "p-head", el("span", "", s.title), esc));
    this.dom.dataset.kind = s.kind;
    this.dom.setAttribute("aria-label", s.title);
    this.form = this.code ? null : this.make(s);
    if (this.form) this.dom.append(this.form.dom);
    else if ((s.kind === "cite" || s.kind === "refs") && s.fields.some((f) => this.entry(f) || this.typed(f))) this.references(s);
    else s.fields.forEach((f, i) => { if (f.label && s.fields.length > 1) this.dom.append(el("div", "p-label", f.label)); this.source(s, i); });
    if (this.fits(s)) {
      this.flip = el("button", "act", this.form ? "Show as code" : "Show as a form");
      this.flip.type = "button"; this.flip.onclick = () => { this.code = !!this.form; this.build(this.main.state.field(model).session!); this.focus(); };
      this.dom.append(el("p", "p-foot", this.flip));
    }
    this.status = el("p", "p-note");
    this.status.setAttribute("role", "status");
    this.dom.append(this.status);
    this.dom.hidden = false;
  }
  /** Whether there is a form that can show this element faithfully. */
  private fits(s: Session): boolean {
    const src = this.main.state.sliceDoc(s.from, s.to);
    switch (s.kind) {
      case "math": case "display": return !!shell(src);
      case "note": return /^\\footnote\{/.test(src);
      case "table": return !!readGrid(src);
      case "figure": return !!readPlot(src) || !!readPicture(src) || !!readPics(src) || !!readDiagram(src);
      case "ref": return !/\{[^}]*,[^}]*\}\s*$/.test(src);
      default: return false;
    }
  }
  private make(s: Session): Form | null {
    if (!this.fits(s)) return null;
    const text = () => this.main.state.doc.toString(), session = () => this.main.state.field(model).session ?? s;
    const host: Host = {
      at: () => session().from,
      src: () => this.main.state.sliceDoc(session().from, session().to), doc: () => this.main.state.field(model).doc,
      put: (next, event = "input", packages = []) => {
        const at = session().from, src = host.src(), n = need(text(), host.doc(), packages);
        let a = 0, b = 0;
        while (a < src.length && a < next.length && src[a] === next[a]) a++;
        while (b < src.length - a && b < next.length - a && src.at(-1 - b) === next.at(-1 - b)) b++;
        const own = next === src ? [] : [{ from: at + a, to: at + src.length - b, insert: next.slice(a, next.length - b) }];
        if (own.length || n.change) this.apply([...(n.change ? [n.change] : []), ...own], event);
        if (n.added.length) this.desk.added(n.added);
      },
      undo: () => undo(this.main), redo: () => redo(this.main), done: () => closePanel(this.main),
    };
    const shop = { text, picture: this.desk.picture, diagram: this.desk.diagram }, src = host.src();
    switch (s.kind) {
      case "math": case "display": return new MathForm(host, s.kind === "display");
      case "note": return new NoteForm(host);
      case "table": return new TableForm(host, shop);
      case "figure": return readPlot(src) ? new GraphForm(host) : readDiagram(src) ? new DiagramForm(host, shop) : new PictureForm(host, shop);
      case "ref": return new RefForm(host, shop, (t) => {
        const at = session().from, now = host.src(), k = now.lastIndexOf("{") + 1, label = t.label ?? t.fresh!.label;
        this.apply([...(t.fresh ? [{ from: t.fresh.at, to: t.fresh.at, insert: `\\label{${label}}` }] : []), { from: at + k, to: at + now.lastIndexOf("}"), insert: label }], "input");
        closePanel(this.main);
      });
      default: return null;
    }
  }
  private source(s: Session, i: number) {
      const f = s.fields[i], v = new EditorView({
        state: EditorState.create({ doc: this.main.state.sliceDoc(f.from, f.to), extensions: [
          tokens, EditorView.lineWrapping, EditorState.tabSize.of(2),
          EditorView.contentAttributes.of({ "aria-label": `${s.title}${f.label ? `, ${f.label.toLowerCase()}` : ""}, LaTeX` }),
          keymap.of([{ key: "Mod-z", run: () => undo(this.main), preventDefault: true }, { key: "Mod-y", run: () => redo(this.main), preventDefault: true }, { key: "Mod-Shift-z", run: () => redo(this.main), preventDefault: true }, ...defaultKeymap]),
          EditorView.updateListener.of((u) => { if (u.docChanged && !u.transactions.some((t) => t.annotation(synced))) this.push(i, u); }),
        ] }),
        parent: this.dom,
      });
      this.views.push({ i, v });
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
    this.card?.sync(); this.picks?.();
    // Someone has written something the form can’t show, so the code is shown instead.
    if ((this.cite && !this.cite.sync()) || (this.item && !this.item.sync())) { this.code = true; const on = this.focused; this.build(s); if (on) this.focus(); return; }
    this.views.forEach(({ i, v }) => {
      const f = s.fields[i];
      if (!f) return;
      const want = this.main.state.sliceDoc(f.from, f.to), have = v.state.doc.toString();
      if (want === have) return;
      let a = 0, b = 0;
      while (a < want.length && a < have.length && want[a] === have[a]) a++;
      while (b < want.length - a && b < have.length - a && want.at(-1 - b) === have.at(-1 - b)) b++;
      v.dispatch({ changes: { from: a, to: have.length - b, insert: want.slice(a, want.length - b) }, annotations: synced.of(true) });
    });
    if (this.form && !this.form.sync()) { this.code = true; const on = this.focused; this.build(s); if (on) this.focus(); }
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

  /** Lines the column up with the thing it describes. */
  /** The page has just moved to show something new: fit the column to where it is now. */
  refit() { this.unfit = true; this.place(); }
  place() { this.main.requestMeasure({ key: "panel", read: () => { if (this.unfit) this.fit(); return this.top(); }, write: (t) => this.move(t) }); }
  /** Same, before the next frame, so focusing the column can never scroll the page. */
  private placeNow() { if (this.unfit) this.fit(); this.move(this.top()); }
  /** Lifts the column so its foot is in the window, as far as the top bar allows. */
  private fit() {
    this.shift = 0;
    const at = this.top();
    if (at === null || getComputedStyle(this.dom).position === "fixed") return;
    const y = at + this.dom.parentElement!.getBoundingClientRect().top;
    if (y < 0 || y > innerHeight) return; // the page is still on its way there
    this.unfit = false;
    this.shift = y - Math.max(TOP, Math.min(y, innerHeight - this.dom.offsetHeight - 20));
  }
  private move(top: number | null) { if (top !== null) this.dom.style.setProperty("--top", `${Math.max(0, Math.round(top))}px`); }
  private top(): number | null {
    const v = this.main, s = v.state.field(model).session;
    if (!s || this.dom.hidden) return null;
    let n: Element | null | undefined = v.contentDOM.querySelector(".o.open");
    if (s.key) n = v.contentDOM.querySelector(`.ref-entry[data-key="${CSS.escape(s.key)}"]`) ?? n;
    if (s.kind === "heading") { const at = v.domAtPos(s.fields[0].from).node; n = (at instanceof Element ? at : at.parentElement)?.closest(".cm-line")?.querySelector(".t-h1, .t-h2, .t-h3, .t-h4"); }
    return n ? n.getBoundingClientRect().top - this.dom.parentElement!.getBoundingClientRect().top - this.shift : null;
  }
}
