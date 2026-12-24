/** Adding things: the menu that opens when you type /, and the lists for choosing a reference, a target, a picture or a link. */
import { Prec, Transaction, type EditorState } from "@codemirror/state";
import { Decoration, EditorView, keymap, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { refBox } from "./addrefs";
import { shortNames, yearOf } from "./bib";
import { decode, encode } from "./bibtext";
import { Chooser, fits, type Choice } from "./chooser";
import { cleanDoi, learn, lookup, twin, type Work } from "./crossref";
import { exact, insert, model, notesIn } from "./editor";
import { addNote } from "./notes";
import { addRefs, asEntry, citeCommand, defineStatement, entrySource, has, keyFor, need, refSource, statements, targets, type Target } from "./elements";
import { matching, targetList } from "./reflist";
import { leads } from "./gather";
import { inWords, pasted } from "./typing";
import { blankTable, tableOf } from "./grid";
import { figureOf } from "./diagrams";
import { figure, fileStem } from "./pictures";
import { safe } from "./piece";
import { picture, type Picture } from "./images";
import { regionAt, wrapAt, type Doc } from "./parse";
import { aligns, readTable } from "./paste";
import { blankGraph, type Change } from "./plot";
import { el, math, richText } from "./render";

export interface Shop {
  /** Opens the box to write a task, or a suggested edit, about where the cursor is. */ task(): void; suggest(): void;
  /** The paper's pictures, or null when only one file is open. */
  pictures(): Promise<Picture[] | null>;
  /** Copies a picture into the paper's folder and gives its name. Missing if the folder can't be written to. */
  keep: ((f: File, as?: string) => Promise<string>) | null;
  /** Opens the diagrams, to choose or make one. */ diagram(done: (name: string) => void): void;
  findFolder(): void;
  /** A name no file in the folder has, for a first .bib file. Null with no folder. */
  newBib(): Promise<string | null>;
  say(t: string, bad?: boolean): void;
}
interface Thing { /** Offered only once something is typed. */ deep?: boolean; group: string; name: string; also: string; face: () => Node; hint?: string; inline?: boolean; args?: boolean; run: (args: string) => void }

const draw = (d: string) => () => { const t = el("template"); t.innerHTML = `<svg viewBox="0 0 28 28" width="28" height="28" aria-hidden="true"><path d="${d}"/></svg>`; return t.content.firstChild!; };
const face = (t: string, cls = "") => () => el("span", cls, t);

/** What to write on an empty line. */
const ENVS: Record<string, string> = { quote: "Write the quotation", quotation: "Write the quotation", proof: "Write the proof", abstract: "Write the abstract", verbatim: "Paste or write the code" };
let quiet = false;
const ghost = ViewPlugin.fromClass(class {
  deco: DecorationSet = Decoration.none;
  constructor(v: EditorView) { this.deco = this.build(v); }
  update(u: ViewUpdate) { this.deco = this.build(u.view); }
  build(v: EditorView) {
    const { head, empty } = v.state.selection.main, d = v.state.field(model).doc, l = v.state.doc.lineAt(head);
    const says = new Map(this.blanks(v, d));
    const mark = () => Decoration.set([...says].sort((a, b) => a[0] - b[0]).map(([at, t]) => Decoration.line({ class: "ghost", attributes: { "data-ghost": t } }).range(at)));
    if (!v.hasFocus || quiet || !empty || l.text.trim() || l.from <= d.bodyFrom || l.from >= d.bodyTo || d.gaps.includes(l.from)) { if (v.hasFocus) says.delete(l.from); return mark(); }
    const env = l.number > 1 ? /^\s*\\begin\{([^}]*)\}/.exec(v.state.doc.line(l.number - 1).text)?.[1] : undefined;
    says.set(l.from, env && env !== "document" ? ENVS[env] ?? `Write the ${env}` : "Write, or press / to add something");
    return mark();
  }
  /** Parts of the paper with nothing in them yet say so, so that it is clear where to write. */
  private blanks(v: EditorView, d: Doc): [number, string][] {
    const { doc } = v.state, out: [number, string][] = [], near = (p: number) => p >= v.viewport.from && p <= v.viewport.to;
    /** The first empty line below that shows, if there is nothing else before `stop`. */
    const under = (n: number, stop: RegExp) => { let at = -1; for (; n <= doc.lines; n++) { const l = doc.line(n); if (l.from >= d.bodyTo || stop.test(l.text)) return at; if (l.text.trim()) { if (/^\\label\{[^}]*\}$/.test(l.text.trim())) continue; return -1; } if (at < 0 && !d.gaps.includes(l.from)) at = l.from; } return at; };
    for (const w of d.wraps) if (/^h[1-3]$/.test(w.style) && near(w.from)) { const at = under(doc.lineAt(w.to).number + 1, /^\s*\\(chapter|section|appendix|bibliography|begin\{thebib|printbib)/); if (at >= 0) out.push([at, "Write this section"]); }
    for (let n = doc.lineAt(v.viewport.from).number, last = doc.lineAt(Math.min(v.viewport.to, d.bodyTo)).number; n <= last; n++) { const env = /^\s*(?:\\begin\{([a-z]+)\}|\\(abstract)\{)\s*$/.exec(doc.line(n).text), k = env?.[1] ?? env?.[2]; if (!k || !(k in ENVS)) continue; const at = under(n + 1, /^\s*(\\end\{|\}\s*$)/); if (at >= 0) out.push([at, ENVS[k]]); }
    return out;
  }
}, { decorations: (p) => p.deco });

let adder: Adder | null = null, bare = false;
const key = (k: string) => ({ key: k, run: () => adder?.key(k) ?? false });
export const adding = [
  Prec.highest(keymap.of(["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Enter", "Tab", "Escape"].map(key))), ghost,
  EditorView.updateListener.of((u) => adder?.update(u)),
  EditorView.domEventHandlers({
    drop(e, view) { const f = [...(e.dataTransfer?.files ?? [])].filter((x) => /^image\/|pdf$/.test(x.type)); if (!f.length || !adder) return false; e.preventDefault(); const at = view.posAtCoords({ x: e.clientX, y: e.clientY }); if (at !== null) view.dispatch({ selection: { anchor: at } }); adder.keep(f); return true; },
    paste(e) { const f = [...(e.clipboardData?.files ?? [])].filter((x) => /^image\//.test(x.type)); if (!f.length || !adder || e.clipboardData?.getData("text/plain")) return false; e.preventDefault(); adder.keep(f); return true; },
    keydown(e) { bare = e.shiftKey; return false; },
  }),
  // A table copied from somewhere else arrives as a table. With Shift held, as its words.
  Prec.high(EditorView.domEventHandlers({ paste(e) { if (bare || !adder || !e.clipboardData || !(adder.table(e.clipboardData.getData("text/html"), e.clipboardData.getData("text/plain")) || adder.pastedWorks(e.clipboardData.getData("text/plain")))) return false; e.preventDefault(); return true; } })),
];
const writable = (state: EditorState, at: number) => { const d = state.field(model).doc, l = state.doc.lineAt(at); return at >= d.bodyFrom && at <= d.bodyTo && !d.lines.some((x) => x.pos === l.from && x.cls === "l-code") && ![...d.objs, ...d.code, ...d.comments].some((o) => o.from < at && at < o.to) && !wrapAt(d, at); };
/** Where typing / means “add something”: ordinary text, at the start of a word. */
function canAdd(state: EditorState, at: number): { inline: boolean } | null {
  const d = state.field(model).doc, before = state.sliceDoc(Math.max(0, at - 1), at), l = state.doc.lineAt(at);
  if (at < d.bodyFrom || at > d.bodyTo || (before && !/[\s~([]/.test(before))) return null;
  if (d.lines.some((x) => x.pos === l.from && x.cls === "l-code") || [...d.objs, ...d.code, ...d.comments].some((o) => o.from < at && at < o.to)) return null;
  return { inline: !!wrapAt(d, at) };
}

export class Adder {
  private box = el("div", "pop");
  private menu: Chooser | null = null;
  /** Where the / is, while its menu is open. */
  private slash: { from: number; inline: boolean } | null = null;
  private anchor: () => DOMRect | null = () => null;
  private closed: (() => void) | null = null;

  constructor(private view: EditorView, private shop: Shop) {
    adder = this;
    this.box.hidden = true;
    document.body.append(this.box);
    this.box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(true); } });
    addEventListener("pointerdown", (e) => { if (!this.box.hidden && !this.box.contains(e.target as Node)) this.close(false); }, true);
    for (const e of ["scroll", "resize"]) addEventListener(e, () => { if (!this.box.hidden) this.place(); }, { passive: true });
  }
  get open() { return !this.box.hidden; }
  private text() { return this.view.state.doc.toString(); }
  private get doc() { return this.view.state.field(model).doc; }

  // --- the box ---
  private show(label: string, dom: HTMLElement, anchor: () => DOMRect | null, wide = false) {
    this.anchor = anchor;
    // Over a full-window view it has to live inside it.
    (document.querySelector("dialog[open]") ?? document.body).append(this.box);
    this.box.replaceChildren(dom); this.box.setAttribute("role", "dialog"); this.box.setAttribute("aria-label", label);
    this.box.classList.toggle("wide", wide); this.box.hidden = false;
    this.place();
  }
  private place() {
    const r = this.anchor();
    if (!r) return;
    const w = this.box.offsetWidth, below = innerHeight - r.bottom - 20, above = r.top - 20, up = below < (this.box.querySelector(".cols") ? 440 : 330) && above > below;
    this.box.style.left = `${Math.max(12, Math.min(r.left - 14, document.documentElement.clientWidth - w - 12))}px`;
    this.box.style.top = up ? "auto" : `${r.bottom + 8}px`; this.box.style.bottom = up ? `${innerHeight - r.top + 8}px` : "auto";
    this.box.style.setProperty("--room", `${Math.max(180, Math.min(this.slash ? 600 : 520, up ? above : below))}px`);
  }
  close(back: boolean) {
    if (this.box.hidden) return;
    this.box.hidden = true; this.box.replaceChildren(); this.menu = null; this.slash = null; quiet = false;
    const f = this.closed; this.closed = null;
    if (back) { if (f) f(); else this.view.focus(); }
  }
  private caret = () => { const p = this.view.state.selection.main.head, c = this.view.coordsAtPos(p); return c ? new DOMRect(c.left, c.top, 0, c.bottom - c.top) : null; };

  // --- the / menu ---
  update(u: ViewUpdate) {
    const s = u.state.selection.main;
    if (!this.slash) {
      const t = u.transactions.find((x) => x.docChanged && x.isUserEvent("input"));
      if (!t || !u.view.hasFocus || !s.empty || u.state.sliceDoc(s.head - 1, s.head) !== "/") return;
      let typed = ""; t.changes.iterChanges((_a, _b, _c, _d, ins) => { typed += ins.toString(); });
      const ok = typed.trim() === "/" ? canAdd(u.state, s.head - 1) : null;
      if (!ok) return;
      this.slash = { from: s.head - 1, inline: ok.inline }; quiet = true;
      this.menu = new Chooser({ label: "Add to the paper", driven: true, items: () => this.matches(), grid: () => !this.query(), marked: () => this.hint() });
      const at = this.slash;
      queueMicrotask(() => { if (this.slash === at && this.menu) this.show("Add to the paper", this.menu.dom, () => { const c = this.view.coordsAtPos(at.from); return c ? new DOMRect(c.left, c.top, 0, c.bottom - c.top) : null; }, true); this.hint(); });
      return;
    }
    if (u.docChanged) this.slash.from = u.changes.mapPos(this.slash.from, 1);
    const q = this.query();
    if (q === null || (u.focusChanged && !u.view.hasFocus)) { this.close(false); return; }
    if (u.docChanged && this.menu) { this.menu.fill(q); if (!this.menu.count && /\s/.test(q)) this.close(false); else { this.box.classList.toggle("wide", !q); this.place(); this.tell(); } }
  }
  /** Says what else the marked choice takes, under the list. */
  private hint() { const c = this.menu?.current; this.menu?.say((c && this.things().find((t) => t.name === c.name)?.hint) || (this.slash && this.query() ? "Enter to add" : "Type to find these and more, such as a theorem, proof or code")); }
  /** What has been typed after the /, or null once it is no longer a request. */
  private query(): string | null {
    const st = this.view.state, s = st.selection.main, a = this.slash!.from;
    if (!s.empty || s.head <= a || st.sliceDoc(a, a + 1) !== "/" || st.doc.lineAt(a).number !== st.doc.lineAt(s.head).number) return null;
    const q = st.sliceDoc(a + 1, s.head);
    return /^\s|\s\s/.test(q) || q.length > 60 ? null : q;
  }
  private tell() { const c = this.menu?.current; if (c) queueMicrotask(() => { if (this.open) this.view.dispatch({ effects: EditorView.announce.of(c.name) }); }); }
  key(k: string): boolean {
    if (!this.slash || !this.menu || this.box.hidden) return false;
    if (k === "Escape") { this.close(true); return true; }
    if (/Left|Right/.test(k) && this.query()) return false;
    const done = this.menu.key(k === "Tab" ? "Enter" : k);
    if (this.menu && /Arrow/.test(k)) this.tell();
    return done;
  }
  private matches(): Choice[] {
    const q = this.slash ? this.query() ?? "" : "", at = this.slash?.from ?? 0, mid = !!this.view.state.sliceDoc(this.view.state.doc.lineAt(at).from, at).trim();
    // Laid out in rows of four: headings and lists, things on their own line, things within a sentence, the rest.
    const ORDER = ["Section", "Subsection", "List", "Numbered list", "Equation", "Table", "Picture", "Graph", "Citation", "Cross-reference", "Footnote", "Maths", "Link", "Quotation", "Task", "Suggested edit", "Note"], place = (t: Thing) => (ORDER.indexOf(t.name) + 100) % 100;
    // In the middle of a sentence, what goes in sentences comes first.
    const list = this.things().filter((t) => !this.slash?.inline || t.inline).sort((a, b) => (mid ? Number(!!b.inline) - Number(!!a.inline) : 0) || (q ? 0 : place(a) - place(b)));
    const row = (t: Thing, args: string): Choice => ({ name: t.name, cls: "thing", run: () => { this.cut(); t.run(args); }, nodes: () => [el("span", "face", t.face()), el("span", "c-text", t.name)] });
    const w = q.toLowerCase(), terms = (t: Thing) => `${t.name} ${t.also}`.toLowerCase().split(" "), rank = (t: Thing) => (t.also.split(" ").includes(w) || t.name.toLowerCase() === w ? 0 : t.name.toLowerCase().startsWith(w) ? 1 : terms(t).some((x) => x.startsWith(w)) ? 2 : 3);
    const hit = list.filter((t) => (q || !t.deep) && fits(q, `${t.name} ${t.also}`) && rank(t) < 3).sort((a, b) => (q ? rank(a) - rank(b) : 0));
    if (hit.length || !/\s/.test(q)) return hit.map((t) => row(t, ""));
    const [first, ...rest] = q.split(/\s+/);
    // Its own name counts for more than another word for it: “table 4 × 3” is a table, not a reference to one.
    const f = first.toLowerCase(), near = (t: Thing) => (t.name.toLowerCase() === f ? 0 : t.also.split(" ").includes(f) ? 1 : t.name.toLowerCase().startsWith(f) ? 2 : 3);
    return list.filter((t) => t.args && terms(t).some((x) => x.startsWith(f))).sort((a, b) => near(a) - near(b)).slice(0, 1).map((t) => row(t, rest.join(" ")));
  }
  /** Takes the /words back out, leaving no trace in undo. */
  private cut() {
    const s = this.slash, to = this.view.state.selection.main.head;
    this.close(false);
    if (s && to > s.from) this.view.dispatch({ changes: { from: s.from, to }, annotations: Transaction.addToHistory.of(false) });
  }

  // --- what can be added ---
  private put(text: string, own: boolean, o: { caret?: number; packages?: string[]; extra?: (Change | null)[]; open?: boolean; back?: number } = {}) {
    const n = need(this.text(), this.doc, o.packages ?? []);
    insert(this.view, text, own, { caret: o.caret, open: o.open, back: o.back, extra: [n.change, ...(o.extra ?? [])].filter((x) => x !== null) });
    if (n.added.length) this.shop.say(`Added ${n.added.join(" and ")} to the document setup`);
  }
  things(): Thing[] {
    const text = this.text(), d = this.doc, W = "Text", S = "Maths and figures", I = "Within a sentence", T = "Theorems and proofs";
    const mine = statements(text, d), usual = [["theorem", "Theorem"], ["definition", "Definition"], ["lemma", "Lemma"]].filter(([e]) => !mine.some((s) => s.env === e)).map(([env, name]) => ({ env, name }));
    const env = (e: string, extra: (Change | null)[] = [], packages: string[] = []) => this.put(`\\begin{${e}}\n\n\\end{${e}}`, true, { caret: e.length + 9, extra, packages });
    return [
      { group: W, name: "Section", also: "heading chapter h1", face: face("1", "big"), run: () => this.put("\\section{}", true, { caret: 9 }) },
      { group: W, name: "Subsection", also: "heading h2", face: face("1.1"), run: () => this.put("\\subsection{}", true, { caret: 12 }) },
      { group: W, name: "Subsubsection", deep: true, also: "heading h3", face: face("1.1.1", "small"), run: () => this.put("\\subsubsection{}", true, { caret: 15 }) },
      { group: W, name: "List", also: "bullets bulleted itemize points", face: draw("M11 8h12M11 14h12M11 20h9M6 8h.01M6 14h.01M6 20h.01"), run: () => this.put("\\begin{itemize}\n  \\item \n\\end{itemize}", true, { caret: 24 }) },
      { group: W, name: "Numbered list", also: "enumerate steps", face: face("1. 2."), run: () => this.put("\\begin{enumerate}\n  \\item \n\\end{enumerate}", true, { caret: 26 }) },
      { group: W, name: "Quotation", also: "quote block", face: face("“", "big"), run: () => env("quote") },
      { group: W, name: "Task", also: "todo to do comment reminder source check reword expand ask", face: face("☐"), hint: "never printed", args: true, run: (a) => this.task(a) },
      { group: W, name: "Suggested edit", also: "change reword rewrite revise propose track changes", face: face("±"), hint: "never printed", run: () => this.shop.suggest() },
      { group: W, name: "Note", deep: true, also: "comment reminder private remark", face: face("✎"), hint: "or type %%", run: () => this.note() },
      { group: W, name: "Aim of this section", deep: true, also: "purpose goal point plan", face: face("◎"), run: () => this.aim() },
      { group: S, name: "Equation", also: "maths math formula display align", face: face("∑", "big"), run: () => this.put("\\begin{equation}\n  x = y\n\\end{equation}", true) },
      { group: S, name: "Table", also: "grid cells tabular rows", face: draw("M5 6.5h18M5 11h18M5 21.5h18M5 16.2h18M12 11v10.5"), hint: "or /table 4 × 3", args: true, run: (a) => { const m = /(\d+)\s*(?:[x×*,]|by)?\s*(\d+)?/i.exec(a); if (!m) { this.pickSize(); return; } this.put(blankTable(Math.min(60, Number(m?.[1] ?? 4)), Math.max(1, Math.min(12, Number(m?.[2] ?? 3)))), true, { packages: ["booktabs"] }); } },
      { group: S, name: "Picture", also: "figure image photo png pdf includegraphics", face: draw("M5 6h18v16H5zM5 18l5.5-5 4.5 4.5 3-2.5 5 4M17.5 10.5h.01"), args: true, run: (a) => this.pickPicture(this.caret, "", (n) => this.figure([n]), a) },
      { group: S, name: "Graph", also: "plot chart figure pgfplots line data", face: draw("M6 5v17h17M9 18c4 0 5-9 13-10"), run: () => this.put(blankGraph, true, { packages: ["pgfplots"] }) },
      { group: S, name: "Diagram", also: "tikz drawing flowchart figure boxes arrows tree", face: draw("M5 5.5h7v5H5zM16 17.500h7v5h-7zM12 8h7.500v9.500"), run: () => this.shop.diagram((n) => this.put(figureOf(n), true)) },
      { group: S, name: "Code", deep: true, also: "verbatim listing program", face: face("{ }", "mono"), run: () => env("verbatim") },
      { group: I, inline: true, name: "Citation", also: "cite reference bibliography source doi paper", face: face(d.numeric ? "[1]" : "(a)"), hint: "or /cite and a name", args: true, run: (a) => this.pickWorks(this.caret, [], (keys, bib) => { const c = keys.join(","); this.put(`${citeCommand(this.text(), this.doc)}{${c}}`, false, { extra: bib, open: !!bib.length }); }, a) },
      { group: I, inline: true, name: "New reference", deep: true, also: "add doi arxiv bibtex import paper source citation", face: face("+1"), hint: "DOI, link or title", run: () => this.addWorks(this.caret, "", true) },
      { group: I, inline: true, name: "Cross-reference", also: "ref link figure table section equation see point", face: draw("M7 21V12a4 4 0 0 1 4-4h11M17.500 3.500 22 8l-4.500 4.500"), args: true, run: (a) => this.pickTarget(a) },
      { group: I, inline: true, name: "Maths", also: "inline math symbol formula", face: face("x²", "it"), run: () => this.put("$x$", false) },
      { group: I, inline: true, name: "Footnote", also: "note aside", face: () => el("span", "", "a", el("sup", "", "1")), run: () => { const p = this.view.state.selection.main.head, b = /[ ~]+$/.exec(this.view.state.sliceDoc(Math.max(0, p - 20), p))?.[0].length ?? 0; this.put("\\footnote{}", false, { back: b }); } },
      { group: I, inline: true, name: "Link", also: "url web address href hyperlink", face: draw("M12 16l4-4M10.500 12.500 8 15a3.900 3.900 0 0 0 5.500 5.500l2.500-2.500M17.500 15.500 20 13a3.900 3.900 0 0 0-5.500-5.500L12 10"), run: () => this.askLink() },
      ...[...mine, ...usual].map(({ env: e, name }) => ({ group: T, name, deep: !mine.some((s) => s.env === e), also: "theorem statement", face: face(`${name.slice(0, 3)}.`, "it"), run: () => { const def = defineStatement(this.text(), this.doc, e, name); env(e, [def]); if (def) this.shop.say(`Added ${name.toLowerCase()} to the document setup`); } })),
      { group: T, name: "Proof", deep: !mine.length, also: "qed theorem statement", face: face("∎"), run: () => env("proof", [], ["amsthm"]) },
    ];
  }
  /** Puts in a table that was copied elsewhere. False if it isn't one, or can't go here. */
  table(html: string, text: string, sure = false): boolean {
    const st = this.view.state;
    if (!sure && (/\\begin\{/.test(text) || (!/<table/i.test(html) && !/\t|^\s*\|?\s*:?-{2,}/m.test(text)) || !writable(st, st.selection.main.head))) return false;
    const data = readTable(html, text);
    if (!data || data[0].length < 2 || data.length < 2) return false;
    this.put(tableOf(data, aligns(data)), true, { packages: ["booktabs"] });
    if (!sure) this.shop.say("Pasted as a table. To paste plain text, use Ctrl+Shift+V.");
    return true;
  }
  private pickSize() {
    const big = el("span"), grid = el("div", "sizes"), foot = el("p", "c-foot", "Or paste a table here, from a spreadsheet, Word or a web page"), dom = el("div", "sizer", el("p", "lead", big, el("span", "p-hint", "rows × columns")), grid, foot);
    let rows = 4, cols = 3;
    const done = () => { this.close(true); this.put(blankTable(rows, cols), true, { packages: ["booktabs"] }); };
    const cells = Array.from({ length: 64 }, (_, i) => { const b = el("button"), r = Math.floor(i / 8) + 1, c = (i % 8) + 1; b.type = "button"; b.tabIndex = -1; b.setAttribute("aria-label", `${r} × ${c}`); b.onpointermove = () => { if (rows !== r || cols !== c) { rows = r; cols = c; show(); } }; b.onclick = () => { rows = r; cols = c; done(); }; return b; });
    const show = () => { big.textContent = `${rows} × ${cols}`; cells.forEach((b, i) => { const r = Math.floor(i / 8), c = i % 8; b.classList.toggle("lit", r < rows && c < cols); b.classList.toggle("top", !r && c < cols); }); };
    grid.append(...cells); show();
    dom.tabIndex = 0; dom.setAttribute("role", "application"); dom.setAttribute("aria-label", "Size of the table. Arrow keys change it, Enter adds it."); big.setAttribute("aria-live", "polite");
    dom.onkeydown = (e) => {
      const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key];
      if (by) { rows = Math.max(1, Math.min(8, rows + by[0])); cols = Math.max(1, Math.min(8, cols + by[1])); show(); } else if (e.key === "Enter") done(); else return;
      e.preventDefault();
    };
    dom.onpaste = (e) => { e.preventDefault(); const h = e.clipboardData?.getData("text/html") ?? "", t = e.clipboardData?.getData("text/plain") ?? "", d = readTable(h, t); if (d && d.length > 1 && d[0].length > 1) { this.close(true); this.table(h, t, true); } else { foot.textContent = "Couldn’t read that as a table. Copy the cells and try again."; foot.classList.add("bad"); } };
    this.show("New table", dom, this.caret);
    dom.focus({ preventScroll: true });
  }
  diagram(name: string) { this.put(figureOf(name), true); }
  figure(names: string[], caption = "") { this.put(figure(names, caption), true, { packages: ["graphicx"], open: !caption }); }
  /** New pictures: says what they show and what to call them, then puts them in as one figure. */
  keep(files: File[]) {
    if (!this.shop.keep) { this.shop.say("Open the paper’s folder first, so the picture can be saved there.", true); return; }
    const bad = files.find((f) => !/\.(png|jpe?g|pdf)$/i.test(f.name) && !/^image\/(png|jpeg)$/.test(f.type));
    if (bad) { this.shop.say(`LaTeX can’t use ${bad.name}. Save it as PNG, JPEG or PDF.`, true); return; }
    const many = files.length > 1, stem = files[0].name.replace(/\.\w+$/, ""), ending = /\.\w+$/.exec(files[0].name)?.[0].toLowerCase() ?? ".png";
    // “image.png” and the names screenshots get say nothing, so the caption names those.
    const dull = /^(image|img|untitled|picture|photo|figure|clipboard|download|screen ?shot|screen_?shot|snip|capture|plot|pasted)?[\s\d_.()-]*(at)?[\s\d_.()-]*([ap]m)?$/i.test(stem) || /^screen ?shot/i.test(stem);
    const urls: string[] = [], shots = el("div", "new-pics", ...files.slice(0, 6).map((f) => { if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) return el("div", "holder", f.name); const i = el("img"), u = URL.createObjectURL(f); urls.push(u); i.src = u; i.alt = f.name; return i; }));
    const said = el("textarea"), name = el("input"), foot = el("p", "c-foot", "Enter to add. You can change either later."), form = el("form", "link-form pic-new", shots, el("label", "f", el("span", "", many ? "What do they show?" : "What does it show?"), said), ...(many ? [] : [el("label", "f", el("span", "", `File name, ending ${ending}`), name)]), foot);
    said.rows = 1; name.type = "text"; name.spellcheck = false; name.autocomplete = "off"; name.value = dull ? "" : fileStem(stem); name.placeholder = "Named from the caption";
    let own = !dull, busy = false;
    said.oninput = () => { if (!own) name.value = fileStem(said.value.toLowerCase().split(/\s+/).filter((w) => !/^(the|a|an|of|and|in|on|for|to|with|by|as|at|is|are|each|its)$/.test(w)).slice(0, 5).join(" ")).slice(0, 48); };
    name.oninput = () => { own = !!name.value.trim(); };
    const free = () => urls.forEach((u) => URL.revokeObjectURL(u));
    const go = el("button"); go.type = "submit"; go.hidden = true; form.append(go);
    form.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } };
    form.onsubmit = (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      void (async () => {
        try {
          const names: string[] = [];
          for (const f of files) names.push(await this.shop.keep!(/\.\w+$/.test(f.name) ? f : new File([f], `picture${ending}`, { type: f.type }), many ? "" : fileStem(name.value)));
          free(); this.close(true);
          this.figure(names, safe(said.value.trim().replace(/\s+/g, " ")));
          this.shop.say(`Saved as ${names.join(", ")}`);
        } catch (x) { busy = false; foot.textContent = (x as Error).message; foot.classList.add("bad"); }
      })();
    };
    this.show(many ? "New pictures" : "New picture", form, this.caret);
    said.focus({ preventScroll: true });
  }

  // --- choosing ---
  private ask(label: string, c: Chooser, anchor: () => DOMRect | null, q: string, wide = false) { c.input.value = q; if (q) c.fill(); this.show(label, c.dom, anchor, wide); c.input.focus({ preventScroll: true }); c.mark(c.at); }

  /** Writes a cross-reference here, with the word before it if there isn't one. */
  private point(t: Target) {
      const head = this.view.state.selection.main.head, before = this.view.state.sliceDoc(Math.max(this.view.state.doc.lineAt(head).from, head - 60), head), label = t.label ?? t.fresh!.label;
      const r = refSource(t, label, before, has(this.text(), this.doc, "cleveref"));
      this.close(true);
      this.put(r.insert, false, { open: false, back: r.cut, extra: t.fresh ? [{ from: t.fresh.at, to: t.fresh.at, insert: `\\label{${label}}` }] : [] });
  }
  pickTarget(q = "") {
    const c = targetList({ doc: () => this.doc, text: () => this.text(), here: () => this.view.state.selection.main.head, now: () => [], done: (t) => this.point(t) });
    this.ask("Add a cross-reference", c, this.caret, q, true);
  }

  pickPicture(anchor: () => DOMRect | null, now: string, done: (name: string) => void, q = "") {
    let all: Picture[] | null = null, ready = false;
    const pick = (name: string) => { this.close(true); done(name); };
    const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); (e.target as HTMLElement).replaceChildren(picture((e.target as HTMLElement).dataset.pic!, null)); } });
    const c = new Chooser({ label: "Find a picture", tiles: true, items: (q) => [
      ...(all ?? []).filter((p) => fits(q, p.name)).map((p): Choice => ({ name: p.name, cls: "tile", on: p.name === now, run: () => pick(p.name), nodes: () => { const t = el("span", "thumb"); t.dataset.pic = p.show; seen.observe(t); return [t, el("span", "path", p.name.split("/").pop()!)]; } })),
      ...(ready && !all && /\.\w+$|\w{3}/.test(q) ? [{ name: `Use ${q}`, cls: "plain", run: () => pick(q), nodes: () => [el("span", "", "Use "), el("span", "path", q)] }] : []),
    ] });
    const foot = el("div", "c-acts"), act = (t: string, f: () => void) => { const b = el("button", "act", t); b.type = "button"; b.onclick = f; return b; };
    const take = async (f?: File | null) => { if (!f || !this.shop.keep) return; try { pick(await this.shop.keep(f)); } catch (e) { c.say((e as Error).message, true); } };
    c.dom.append(foot);
    c.dom.ondragover = (e) => { if (this.shop.keep) e.preventDefault(); };
    c.dom.ondrop = (e) => { e.preventDefault(); void take(e.dataTransfer?.files[0]); };
    c.say("Looking for pictures…");
    this.ask("Choose a picture", c, anchor, q, true);
    void this.shop.pictures().then((x) => {
      all = x; ready = true;
      if (!c.dom.isConnected) return;
      c.fill(); this.place();
      if (!x) { c.say("Only one file is open, so its pictures can’t be shown. Type a file name, or"); foot.append(act("choose the paper’s folder", () => { this.close(false); this.shop.findFolder(); })); return; }
      c.say(x.length ? "" : "No pictures in this folder yet.");
      if (this.shop.keep) { const i = el("input"); i.type = "file"; i.accept = ".png,.jpg,.jpeg,.pdf"; i.hidden = true; i.onchange = () => void take(i.files?.[0]); foot.append(i, act("Add one from your computer", () => i.click()), el("span", "quiet", "or drop it here")); }
    });
  }

  // --- references ---
  /** Opens the box for adding references. With `cut`, that many characters before the cursor were pasted, and a citation takes their place. */
  addWorks(anchor: () => DOMRect | null = this.caret, text = "", cite = false, cut = 0) {
    const box = refBox({
      text, cite, doc: this.doc, moved: () => { if (this.open) this.place(); },
      done: (add, keys) => void (async () => {
        const first = add.length > 0 && ![...this.doc.bib.values()].length && !this.doc.tails.some((t) => /\.bib$/i.test(t.path)), path = first ? await this.shop.newBib() : null;
        const src = this.text(), changes = addRefs(src, this.doc, add, path), where = path ?? this.doc.tails.filter((t) => /\.bib$/i.test(t.path)).at(-1)?.path ?? "the reference list";
        this.close(true);
        if (cite) this.put(`${citeCommand(src, this.doc)}{${keys.join(",")}}`, false, { extra: changes, open: false, back: cut });
        else this.view.dispatch({ changes, filter: !first, userEvent: "insert" });
        if (add.length) this.shop.say(`Added ${add.length === 1 ? "it" : add.length} to ${where}${cite ? "" : ". Type @ to cite"}`);
      })(),
    });
    this.show("Add references", box, anchor);
    box.querySelector("textarea")!.focus({ preventScroll: true });
  }
  /** A DOI, link or BibTeX entry pasted into a sentence. A link stays as it was pasted until you choose to cite it. */
  pastedWorks(raw: string): boolean {
    const st = this.view.state, s = st.selection.main, { list, only } = leads(raw);
    if (!only || !s.empty || !inWords(st, s.head) || raw.length > 60000) return false;
    const bib = list.some((l) => l.kind === "bibtex"), t = raw.trim().replace(/[\ue000-\ue003]/g, ""), shown = bib ? "" : pasted(t, st) ?? t;
    if (shown) this.view.dispatch(this.view.state.update(this.view.state.replaceSelection(shown), { userEvent: "input.paste", scrollIntoView: true }));
    this.addWorks(this.caret, t, true, shown.length);
    return true;
  }

  /** What typing @ opens: works to cite and things to point at, in one list. False where @ is only a character. */
  mention(): boolean {
    const st = this.view.state, s = st.selection.main;
    if (!s.empty || !canAdd(st, s.head)) return false;
    this.pickWorks(this.caret, [], (keys, bib) => this.put(`${citeCommand(this.text(), this.doc)}{${keys.join(",")}}`, false, { extra: bib, open: !!bib.length }), "", undefined, true);
    const plain = (t: string) => { this.close(true); if (t) this.view.dispatch(this.view.state.replaceSelection(t), { userEvent: "input.type" }); };
    // Escape leaves the @ as you typed it; Backspace takes it away.
    this.box.querySelector(".chooser")!.addEventListener("keydown", (e) => { const k = e as KeyboardEvent, i = this.box.querySelector("input"); if (k.key === "Escape") { e.preventDefault(); e.stopPropagation(); plain("@"); } else if (k.key === "Backspace" && i && !i.value) { e.preventDefault(); e.stopPropagation(); plain(""); } }, true);
    return true;
  }
  /** A line for yourself, kept in the file and never printed. */
  private note() { this.put("% NOTE: ", true, { caret: 8 }); }
  /** Something to do about this paragraph. A kind can follow, as in “/task source”. */
  private task(kind: string) {
    if (!kind.trim()) { this.shop.task(); return; }
    const { state } = this.view, tag = /^\s*(source|check|expand|reword|ask)\b/i.exec(kind)?.[1].toLowerCase() ?? "", { change, caret } = addNote(state.doc.toString(), this.doc, state.selection.main.head, { kind: "todo", tag, text: tag ? kind.trim().slice(tag.length) : kind });
    this.view.dispatch({ changes: change, selection: { anchor: caret }, scrollIntoView: true, userEvent: "input", annotations: exact.of(true) });
    this.view.focus();
  }
  /** What this section is for, on the line under its heading. */
  aim() {
    const { state } = this.view, d = this.doc, r = regionAt(d, state.selection.main.head), h = d.wraps.find((w) => w.region === r && /^h[1-3]$/.test(w.style)), had = notesIn(state).find((m) => m.region === r && m.kind === "aim");
    if (had) { this.view.dispatch({ selection: { anchor: had.close }, scrollIntoView: true }); this.view.focus(); return; }
    if (!h) { this.shop.say("Put the cursor in a section first"); return; }
    const at = state.doc.lineAt(h.to).to, text = "\n% AIM: ";
    this.view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length }, scrollIntoView: true, userEvent: "input", annotations: exact.of(true) });
    this.view.focus();
  }

  pickWorks(anchor: () => DOMRect | null, now: string[], done: (keys: string[], bib: Change[]) => void, q = "", back?: () => void, both = false) {
    let changed = false;
    const picked = new Set(now), d = this.doc, text = this.text(), plain = (s: string) => decode(s, "text").text;
    const bibs = d.tails.filter((t) => /\.bib$/i.test(t.path)), listed = [...d.bib.values()].filter((b) => !b.entry), can = !!bibs.length || !!listed.length;
    const works = [...d.bib].map(([key, b]) => { const e = b.entry; return { key, who: e ? `${plain(shortNames(e))}, ${yearOf(e)}` : /\D/.test(b.label) ? b.label.replace(/\(/, ", ").replace(/\)$/, "") : key, title: e ? plain(e.fields.title ?? "") : richText(text.slice(b.bodyFrom, b.to).trim(), d).textContent ?? "", all: e ? plain(Object.values(e.fields).join(" ")) : "", num: d.numeric && d.cited.includes(key) ? `[${b.label}]` : "", cited: d.cited.includes(key), doi: cleanDoi(e?.fields.doi).toLowerCase() }; }).sort((a, b) => Number(b.cited) - Number(a.cited) || a.who.localeCompare(b.who));
    let found: { q: string; list: Work[] } | null = null;
    const finish = (key: string | null, bib: Change[] = []) => { if (key) picked.add(key); this.close(true); if (picked.size) done([...picked], bib); };
    const toggle = (key: string) => { changed = true; if (picked.has(key)) picked.delete(key); else picked.add(key); c.fill(c.input.value, true); hint(); };
    const hint = () => c.say(picked.size ? `${picked.size} picked. Enter to finish, Tab to add or remove.` : "Enter to cite, Tab to pick several.");
    const ask = async (q: string) => {
      c.say("Asking Crossref…");
      try { found = { q, list: await lookup(q) }; } catch { c.say("Crossref could not be reached.", true); return; }
      if (!c.dom.isConnected || c.input.value.trim() !== q) return;
      c.fill(); c.say(found.list.length ? "Enter adds it to the references and cites it." : "No matches on Crossref.");
    };
    const adopt = (w: Work) => {
      const same = twin(w, d.bib);
      if (same?.sure) { finish(same.key); return; }
      learn(w);
      const key = keyFor(w, d.bib);
      finish(key, addRefs(text, d, [{ key, e: asEntry(w, key), source: (b) => entrySource(w, key, b) }], null));
    };
    const two = (a: string, b: string, n = "", doi = "") => [el("span", "c-two", el("span", "c-who", a), el("span", "c-title", b), ...(doi ? [el("span", "c-doi", doi)] : [])), el("span", "c-n", n)];
    const here = this.view.state.selection.main.head, things = both ? targets(text, d) : [];
    const pointer = (t: Target): Choice => ({ group: "In this paper", name: `${t.kind} ${t.num}, ${t.text}`, run: () => this.point(t), nodes: () => { const w = el("span", "c-title"), r = t.maths ? math(t.text.replace(/\\\\[\s\S]*(?=\\end)/, ""), false, d) : null; if (r?.html) w.innerHTML = r.html; else w.append(t.maths ? t.label ?? "" : richText(t.text, d)); return [el("span", "c-two", el("span", "c-who", `${t.kind} ${t.num}`), w), el("span", "c-n")]; } });
    const c: Chooser = new Chooser({ label: both ? "A reference, figure, table, section or equation" : "Author, title, year or DOI", items: (q) => {
      // Before anything is typed, the nearest things to where you are.
      const near = q ? matching(things, q, (t) => t) : { list: [...things].sort((a, b) => Math.abs(a.pos - here) - Math.abs(b.pos - here)).slice(0, 4), exact: true }, points = near.list.slice(0, 40).map(pointer);
      const doi = /10\.\d{4,9}\/\S+/.exec(q)?.[0].toLowerCase(), hit = works.filter((w) => (doi ? w.doi === doi : fits(q, `${w.who} ${w.title} ${w.key} ${w.all}`))).sort((a, b) => Number(fits(q, b.who)) - Number(fits(q, a.who))).slice(0, 80);
      return [
        ...(near.exact ? points : []),
        ...hit.map((w): Choice => ({ group: q ? "In the references" : w.cited ? "Cited in this paper" : "Not cited yet", name: `${w.who}. ${w.title}`, on: picked.has(w.key), run: () => finish(w.key), enter: () => finish(changed ? null : w.key), add: () => toggle(w.key), nodes: () => two(w.who, w.title, w.num) })),
        ...(near.exact ? [] : points),
        ...(can && found?.q === q ? found.list.map((w): Choice => ({ group: "On Crossref", name: `Add ${w.title}`, run: () => adopt(w), nodes: () => two(`${w.authors.length ? w.authors[0].split(",")[0] : "No author"}${w.authors.length > 1 ? " et al." : ""}, ${w.years[0] ?? "no date"}`, `${w.title}${w.journal[0] ? `. ${w.journal[0]}` : ""}`, "", w.doi) }))
          : can && q.length > 3 && !(both && near.exact) ? [{ group: "Search online", name: `Look up ${q} on Crossref`, cls: "plain", run: () => void ask(q), nodes: () => [el("span", "c-text", "Look up ", el("em", "", q), " on Crossref")] }] : []),
      ];
    } });
    if (back) this.closed = back;
    this.ask("Choose what to cite", c, anchor, q);
    if (back) this.closed = back;
    if (both) c.say(can ? "Enter puts it in. Tab picks several references. Esc leaves the @." : "Enter puts it in. Esc leaves the @."); else if (can) hint(); else c.say("No references yet. Close this and paste a DOI, or type /new reference.");
  }

  private askLink() {
    const to = el("input"), words = el("input"), form = el("form", "link-form", el("label", "f", el("span", "", "Address"), to), el("label", "f", el("span", "", "Link text (optional)"), words), el("p", "c-foot", "Enter to add"));
    to.type = "text"; to.inputMode = "url"; to.placeholder = "https://"; to.spellcheck = false; words.type = "text"; to.autocomplete = words.autocomplete = "off";
    const go = el("button"); go.type = "submit"; go.hidden = true; form.append(go);
    form.onsubmit = (e) => {
      e.preventDefault();
      let url = to.value.trim().replace(/[{}\\\s]/g, "");
      if (!url) { to.focus(); return; }
      if (!/^[a-z][a-z\d+.-]*:/i.test(url)) url = url.includes("@") && !url.includes("/") ? `mailto:${url}` : `https://${url}`;
      const shown = words.value.trim(), short = !shown && !/^mailto:/.test(url), said = shown || url.replace(/^mailto:/, "");
      this.close(true);
      this.put(short ? `\\url{${url}}` : `\\href{${url.replace(/(?<!\\)[%#]/g, "\\$&")}}{${encode(said, "text", "{")}}`, false, { open: false, packages: short && has(this.text(), this.doc, "url") ? [] : ["hyperref"] });
    };
    this.show("Add a link", form, this.caret);
    to.focus({ preventScroll: true });
  }
}
