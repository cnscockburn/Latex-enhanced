/** Every diagram of the paper, kept in one file: where each is used, and a place to write them and see them drawn. */
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { ask } from "./ask";
import { fits } from "./chooser";
import { badName, drawsOf, lostDiagrams, nameOf, STARTS, strays, unclosed } from "./diagrams";
import { captionSpan } from "./elements";
import type { Doc, Span } from "./parse";
import { tokens } from "./piece";
import { el, richText } from "./render";
import { isDrawing, onDrawn, sketch, stateOf, waiting } from "./sketch";

export interface DiagramShelf {
  text: string; doc: Doc; name: string;
  /** There is a folder to keep the file in. */ can: boolean; folder(): void;
  /** What the file is called, or will be. */ path: string;
  goAt(pos: number): void; put(name: string): void;
  add(name: string, code: string): void; change(name: string, code: string): void; rename(name: string, to: string): void; remove(name: string): void;
  /** Moves a drawing from the text into the file. */ adopt(at: Span, name: string): void;
  undo(): void;
  /** Starts drawing this paper's diagrams, now that the person has come to look at them. */ allow(): void;
}
interface Item { key: string; name: string; code: string; uses: { at: number; label: string; caption: string }[]; state: "kept" | "stray" | "lost"; at?: Span }
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };

export class DiagramLibrary {
  private box = el("dialog", "map lib dgs");
  private get: (() => DiagramShelf) | null = null;
  private x!: DiagramShelf;
  private items: Item[] = [];
  private lit: string | null = null;
  /** The one being written. Without a name it isn't in the file yet. */
  private open: { name: string | null; view: EditorView; was: string } | null = null;
  private pick: ((name: string) => void) | null = null;
  private q = el("input");
  private grid = el("div", "lib-grid");
  private side = el("aside", "tell");
  private news = el("p", "quiet news");
  private drew = () => {};
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "The paper’s diagrams"); this.news.setAttribute("role", "status");
    this.q.type = "text"; this.q.placeholder = "Find a diagram"; this.q.setAttribute("aria-label", "Find a diagram"); this.q.oninput = () => this.draw();
    this.box.addEventListener("cancel", (e) => { e.preventDefault(); void this.leave(); });
    this.box.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key === "Enter" && this.open) { e.preventDefault(); this.done(); return; }
      if (e.key.toLowerCase() === "z" && !this.open && !(e.target as Element).matches("input")) { e.preventDefault(); this.x.undo(); this.again(); }
    });
    onDrawn(() => { if (this.box.open) this.drew(); });
  }
  get isOpen() { return this.box.open; }
  /** `pick` is given when a diagram is being chosen for a place in the paper. `edit` opens one to change. */
  show(get: () => DiagramShelf, o: { pick?: (name: string) => void; edit?: string; fresh?: boolean } = {}) {
    if (this.box.open) return;
    this.get = get; this.pick = o.pick ?? null; this.lit = null; this.q.value = ""; this.news.textContent = "";
    this.load(); if (this.x.can) this.x.allow();
    this.box.showModal();
    if (o.edit !== undefined && this.x.doc.diagrams.has(o.edit)) this.write(o.edit); else if (o.fresh && this.x.can) this.write(null);
    else { this.frame(); this.draw(); this.grid.querySelector<HTMLElement>("button")?.focus(); }
  }
  again(news = "") { if (!this.box.open || this.open) return; this.news.textContent = news; this.load(); this.frame(); this.draw(); }
  private shut(then?: () => void) { this.open?.view.destroy(); this.open = null; this.box.close(); this.back(); then?.(); }
  private load() {
    const x = (this.x = this.get!()), use = (from: number) => { const o = x.doc.objs.find((k) => k.from <= from && from < k.to), src = o ? x.text.slice(o.from, o.to) : "", c = o && captionSpan(src); return { at: o?.from ?? from, label: o?.num ? `Figure ${o.num}` : "The text", caption: c ? src.slice(c.from, c.to).replace(/\\label\{[^}]*\}/g, "").trim() : "" }; };
    this.items = [
      ...lostDiagrams(x.text, x.doc).map((name): Item => ({ key: `lost:${name}`, name, code: "", state: "lost", uses: drawsOf(x.text, x.doc, name).map((u) => use(u.from)) })),
      ...[...x.doc.diagrams.values()].map((d): Item => ({ key: d.name, name: d.name, code: d.code, state: "kept", uses: drawsOf(x.text, x.doc, d.name).map((u) => use(u.from)) })),
      ...strays(x.text, x.doc).map((s, i): Item => ({ key: `stray:${i}`, name: s.num ? `Figure ${s.num}` : "In the text", code: x.text.slice(s.from, s.to), state: "stray", at: s, uses: [use(s.from)] })),
    ];
  }

  // --- all of them ---
  private frame() {
    this.drew = () => {};
    const x = this.x, n = x.doc.diagrams.size, used = this.items.filter((i) => i.state === "kept" && i.uses.length).length;
    const sub = !n ? "No diagrams yet" : `${n} in ${x.path}, ${used === n ? "all used" : `${used} used`}`;
    const head = el("header", "", el("div", "", el("h2", "", this.pick ? "Choose a diagram" : "Diagrams"), el("p", "", sub)), el("div", "map-do", ...(x.can && this.items.length ? [button("act", () => this.write(null), "New diagram")] : []), button("act", () => this.shut(), "Close")));
    const body = !x.can ? el("div", "v-none", el("p", "", `Only ${x.name} is open. Open the folder it is in to keep its diagrams in a file of their own.`), button("act r-go", () => this.shut(() => x.folder()), "Choose the paper’s folder"))
      : !this.items.length ? el("div", "v-none", el("p", "", `Diagrams are written in TikZ and kept together in ${x.path}. The paper uses them by name.`), button("act r-go", () => this.write(null), "New diagram")) : null;
    this.box.replaceChildren(el("div", "map-in", head, ...(body ? [this.news, body] : [el("div", "lib-find", this.q, this.news), el("div", "lib-body", this.grid, this.side)])));
  }
  private draw() {
    const q = this.q.value, shown = this.items.filter((i) => fits(q, `${i.name} ${i.uses.map((u) => `${u.label} ${u.caption}`).join(" ")}`)), first = (i: Item) => Math.min(...i.uses.map((u) => u.at));
    const groups: [string, Item[]][] = [["Missing from the file", shown.filter((i) => i.state === "lost")], ["In the paper", shown.filter((i) => i.state === "kept" && i.uses.length).sort((a, b) => first(a) - first(b))], ["Not used", shown.filter((i) => i.state === "kept" && !i.uses.length)], ["Written in the text", this.pick ? [] : shown.filter((i) => i.state === "stray")]];
    if (this.lit && !this.items.some((i) => i.key === this.lit)) this.lit = null;
    const on = (document.activeElement as HTMLElement | null)?.dataset.name;
    this.grid.replaceChildren(...groups.flatMap(([name, list]) => (list.length ? [el("h3", "", name), el("div", "shelf", ...list.map((i) => this.tile(i)))] : [])));
    if (!shown.length && q) this.grid.append(el("p", "quiet", "Nothing matches"));
    if (on) this.grid.querySelector<HTMLElement>(`[data-name="${CSS.escape(on)}"]`)?.focus();
    this.tell();
  }
  private tile(i: Item) {
    const t = el("span", "thumb", ...(i.state === "lost" ? ["?"] : [sketch(i.code, i.name)]));
    t.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.tabIndex = -1; });
    const b = button(`shot${i.state === "lost" ? " lost" : ""}`, () => { this.lit = i.key; for (const k of this.grid.querySelectorAll<HTMLElement>(".shot")) k.setAttribute("aria-pressed", String(k.dataset.name === i.key)); this.tell(); }, t, el("span", "s-num", i.state === "stray" ? i.name : i.uses.length ? i.uses[0].label + (i.uses.length > 1 ? ` and ${i.uses.length - 1} more` : "") : ""), el("span", "path", i.state === "stray" ? "" : i.name));
    b.dataset.name = i.key; b.setAttribute("aria-pressed", String(this.lit === i.key));
    b.ondblclick = () => { if (this.pick && i.state === "kept") this.choose(i.name); else if (i.state === "kept") this.write(i.name); };
    return b;
  }
  private choose(name: string) { const f = this.pick!; this.pick = null; this.shut(() => f(name)); }
  private tell() {
    const i = this.items.find((k) => k.key === this.lit), x = this.x;
    if (!i) { this.side.replaceChildren(el("p", "quiet", this.pick ? "Choose a diagram to see it larger." : "Choose a diagram to see where it’s used, or to change it.")); return; }
    const uses = i.uses.length && i.state !== "stray" ? [el("h3", "", "Used in"), ...i.uses.map((u) => button("lib-use", () => this.shut(() => x.goAt(u.at)), el("b", "", u.label), " ", richText(u.caption, x.doc)))] : [];
    if (i.state === "lost") { this.side.replaceChildren(el("p", "t-head", i.name), el("p", "bad", `The paper uses this diagram, but it isn’t in ${x.path}.`), ...uses, el("p", "lib-acts", button("act", () => this.write(null, i.name), "Make this diagram"))); return; }
    const kids: Node[] = [el("div", "lib-big", sketch(i.code, i.name))], acts = el("p", "lib-acts");
    if (i.state === "stray") {
      const u = i.uses[0];
      kids.push(el("p", "t-head", u.label), ...(u.caption ? [el("p", "", richText(u.caption, x.doc))] : []), el("p", "quiet", "This drawing is written in the text of the paper."));
      acts.append(button("act", () => { const name = nameOf(u.caption || "diagram", x.doc); x.adopt(i.at!, name); this.lit = name; this.again(`Moved to ${x.path} as ${name}`); }, `Move to ${x.path.split("/").pop()}`), button("act", () => this.shut(() => x.goAt(u.at)), "Show in the paper"));
    } else {
      const name = el("input"), go = button("act", () => save(), "Rename"), said = el("p", "quiet");
      said.setAttribute("role", "status"); name.type = "text"; name.value = i.name; name.spellcheck = false; go.hidden = true;
      const save = () => { const to = name.value.trim(), no = badName(to) ?? (x.doc.diagrams.has(to) ? `There is already a diagram called ${to}` : null); if (no) { said.className = "bad"; said.textContent = no; name.focus(); return; } x.rename(i.name, to); this.lit = to; this.again(i.uses.length ? "Renamed here and in the paper" : "Renamed"); };
      name.oninput = () => { go.hidden = !name.value.trim() || name.value.trim() === i.name; said.className = "quiet"; said.textContent = ""; };
      name.onkeydown = (e) => { if (e.key === "Enter" && !go.hidden) { e.preventDefault(); save(); } else if (e.key === "Escape" && !go.hidden) { e.preventDefault(); e.stopPropagation(); name.value = i.name; name.dispatchEvent(new Event("input")); } };
      kids.push(el("label", "f lib-name", el("span", "", "Name"), name), said, go, ...uses);
      if (this.pick) acts.append(button("act r-go", () => this.choose(i.name), "Use this diagram"));
      acts.append(button("act", () => this.write(i.name), "Edit"));
      if (!this.pick) acts.append(button("act", () => this.shut(() => x.put(i.name)), i.uses.length ? "Insert again" : "Insert in the paper"));
      acts.append(button("act", () => { const to = nameOf(`${i.name} copy`, x.doc); x.add(to, i.code); this.lit = to; this.again(`Copied as ${to}`); }, "Duplicate"));
      if (!i.uses.length) acts.append(button("act", () => { x.remove(i.name); this.lit = null; this.again(`Deleted ${i.name}. Ctrl+Z brings it back.`); }, "Delete"));
    }
    this.side.replaceChildren(...kids, acts);
  }

  // --- writing one ---
  private write(name: string | null, want = "") {
    this.load();
    const x = this.x, d = name === null ? null : x.doc.diagrams.get(name)!, was = d ? d.code : STARTS[0][1], title = el("input"), said = el("p", "dg-say"), stage = el("div", "dg-stage"), pane = el("div", "dg-code");
    let shown = d ? d.code : "", timer = 0;
    said.setAttribute("role", "status"); title.type = "text"; title.value = name ?? want; title.spellcheck = false; title.placeholder = "Name this diagram"; title.setAttribute("aria-label", "Name of the diagram");
    const say = (t: string, bad = false) => { said.textContent = t; said.classList.toggle("bad", bad); };
    /** The last drawing stays up while a line is half written. */
    const paint = () => {
      const code = view.state.doc.toString(), no = unclosed(code), st = no ? null : stateOf(code);
      if (!no && (isDrawing(st) || !shown || !stage.childElementCount || (st && !stage.querySelector("img")))) { shown = code; stage.replaceChildren(sketch(code)); }
      else if (!no && !st) sketch(code);
      if (no) say(`${no}.`, true); else if (isDrawing(st)) say(st.say, !!st.say); else if (st) say(stage.querySelector("img") ? st.say : "", true); else say(waiting(code) && stage.querySelector("img") ? "Drawing…" : "");
    };
    const starts = el("p", "dg-starts", "Start from ", ...STARTS.flatMap(([n, c], k) => [...(k ? [", "] : []), button("act", () => { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: c } }); view.focus(); }, n.toLowerCase())]));
    const view = new EditorView({ parent: pane, state: EditorState.create({ doc: was, extensions: [
      tokens, history(), EditorState.tabSize.of(2), EditorView.lineWrapping, EditorView.contentAttributes.of({ "aria-label": "The diagram, in TikZ", spellcheck: "false" }), keymap.of([indentWithTab, ...historyKeymap, ...defaultKeymap]),
      EditorView.updateListener.of((u) => { if (u.docChanged) { clearTimeout(timer); timer = window.setTimeout(paint, 700); starts.hidden = !STARTS.some(([, c]) => c === u.state.doc.toString()); } }),
    ] }) });
    this.open = { name, view, was }; this.drew = paint;
    const uses = name === null ? [] : this.items.find((i) => i.key === name)!.uses;
    this.box.replaceChildren(el("div", "map-in dg", el("header", "", el("div", "dg-name", title), el("div", "map-do", button("act", () => void this.leave(), "Cancel"), button("act r-go", () => this.done(), name === null ? "Add diagram" : "Done"))), ...(name === null ? [starts] : []), el("div", "dg-body", el("div", "", pane), el("div", "", stage, said, ...(uses.length ? [el("p", "quiet", `Used in ${[...new Set(uses.map((u) => u.label.replace("The text", "the text")))].join(", ")}`)] : [])))));
    paint();
    if (name === null && !want) title.focus(); else view.focus();
    this.finish = () => {
      const code = view.state.doc.toString().trim(), to = title.value.trim() || (name === null ? nameOf("diagram", x.doc) : name), no = badName(to) ?? (to !== name && x.doc.diagrams.has(to) ? `There is already a diagram called ${to}` : null) ?? unclosed(code);
      if (no) { say(`${no}.`, true); if (/called|Use letters/.test(no)) title.focus(); else view.focus(); return null; }
      if (name === null) x.add(to, code); else { if (code !== was) x.change(name, code); if (to !== name) x.rename(name, to); }
      return to;
    };
  }
  private finish: () => string | null = () => null;
  private done() {
    const fresh = this.open?.name === null, to = this.finish();
    if (to === null) return;
    this.open?.view.destroy(); this.open = null;
    if (this.pick) { this.choose(to); return; }
    this.lit = to; this.q.value = ""; this.again(fresh ? `Added ${to}. Save the paper to keep it.` : ""); this.grid.querySelector<HTMLElement>(`[data-name="${CSS.escape(to)}"]`)?.focus();
  }
  private async leave() {
    const o = this.open;
    if (!o) { this.shut(); return; }
    if (o.view.state.doc.toString() !== o.was && (await ask("Close without keeping these changes?", o.name === null ? "This diagram hasn’t been added yet." : `The changes to ${o.name} haven’t been kept yet.`, [["stay", "Keep writing"], ["lose", "Close"]])) !== "lose") { o.view.focus(); return; }
    o.view.destroy(); this.open = null; this.lit = o.name; this.again();
    this.grid.querySelector<HTMLElement>("button")?.focus();
  }
}
