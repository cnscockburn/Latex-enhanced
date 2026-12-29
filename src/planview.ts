/** The points in the Plan: each beside the figures, tables, equations and quotations that go with it. `src/map.ts` draws the sections around them. */
import { addPoint, addRef, addThing, dropRow, dropThing, moveRow, planOf, proseOf, setPoint, setThing, SORTS, wordsOf, type Part, type Row, type Thing } from "./plan";
import { targets, type Target } from "./elements";
import { picture, type Picture } from "./images";
import type { Doc, Span } from "./parse";
import type { Change } from "./plot";
import { targetList } from "./reflist";
import { drawObj, el, richText } from "./render";
import { sketch } from "./sketch";

export interface PlanDesk {
  text: string; doc: Doc;
  apply(c: Change[]): void;
  /** Leaves the plan for a place in the paper. */ go(pos: number): void;
  /** Leaves it to write a point's paragraph. */ write(r: Row): void;
  /** Puts something planned in the paper, with the picture or diagram it shows. Gives back where it is, and what happened. */ make(t: Thing, name?: string): { at: number; news: string } | null;
  /** The pictures in the paper's folder. Null when only one file is open. */ pictures(): Promise<Picture[] | null>;
  /** Copies a picture into the folder. */ keep: ((f: File) => Promise<string>) | null;
  /** Leaves to choose the paper's folder. */ folder(): void;
  /** Draws a new diagram, over the Plan. */ sketch(done: (name: string) => void): void;
}
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
export const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The first words of a paragraph, as many as fit. */
const opening = (t: string, n: number) => (t.length <= n ? `“${t}”` : `“${t.slice(0, n).replace(/[\s,;:(]+\S*$/, "")}…”`);
const ASK = "What does this paragraph say?";
/** What the Plan gives the points inside it. */
export interface Host {
  box: HTMLElement; /** Holds every section, each with its points. */ list: HTMLElement; /** Whether the Plan is showing. */ readonly open: boolean;
  /** Draws it all again, and puts the cursor in the part with that name. */ redraw(focus?: string): void;
  /** The paper has changed, but nothing needs drawing. */ changed(): void;
  /** Leaves the Plan for the paper, with a way back. */ leave(then: () => void): void;
  /** Shows what a paragraph or a thing is linked to. */ pick(what: "row" | "thing", at: number): void;
  /** Opens the section with that part in it. */ reveal(part: number): void;
  /** The last part of a section that is closed, by its row on the page. */ partIn(row: number): number;
  /** Says what happened. */ tell(news: string): void;
  /** Shows something that was just made. */ made(at: number, news: string): void;
  /** Fills the side for a moment, until something is chosen. */ side(...x: Node[]): void;
}
export type Pick = [name: string, run: () => void];
/** A small menu under a button. */
export class Menu {
  private menu: HTMLElement | null = null; private from: HTMLElement | null = null;
  constructor(box: HTMLElement) { box.addEventListener("pointerdown", (e) => { if (this.menu && !this.menu.contains(e.target as Node) && !this.from?.contains(e.target as Node)) this.shut(false); }, true); }
  get open() { return !!this.menu; }
  shut(focus = true) { const m = this.menu, b = this.from; this.menu = this.from = null; if (!m) return; m.remove(); b?.setAttribute("aria-expanded", "false"); if (focus) b?.focus(); }
  show(from: HTMLElement, label: string, items: Pick[]) {
    if (this.menu) { const same = this.from === from; this.shut(); if (same) return; }
    const m = el("div", "pl-menu", ...items.map(([name, run]) => { const b = button("", () => { this.shut(false); run(); }, name); b.setAttribute("role", "menuitem"); return b; })), all = () => [...m.children] as HTMLElement[];
    m.setAttribute("role", "menu"); m.setAttribute("aria-label", label);
    m.onkeydown = (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (e.key === "Tab") { e.preventDefault(); this.shut(); } if (!by) return; e.preventDefault(); e.stopPropagation(); const l = all(); l[(l.indexOf(document.activeElement as HTMLElement) + by + l.length) % l.length].focus(); };
    from.after(m); from.setAttribute("aria-expanded", "true"); this.menu = m; this.from = from;
    if (m.getBoundingClientRect().bottom > innerHeight - 8) m.classList.add("up");
    all()[0].focus();
  }
}
/** Leaves for the paper. Everything else that can be clicked stays in the Plan. */
export const outTo = (run: () => void) => { const b = button("act t-out", run, "Open in paper"); b.title = "Leaves the Plan. A bar in the paper brings you back"; return b; };
export class Points {
  parts: Part[] = [];
  private get!: () => PlanDesk; private x!: PlanDesk; private line = el("div", "pl-drop"); private box: HTMLElement; private list: HTMLElement;
  /** Drops a click that only ended a drag. */
  private moved = false;
  /** An empty point just left with the mouse. It goes once the click is over, so that nothing moves from under it. */ private leaving: [number, number] | null = null; private held = false;
  constructor(private host: Host, private menu: Menu) {
    this.box = host.box; this.list = host.list; this.line.hidden = true; this.box.append(this.line);
    this.box.addEventListener("pointerdown", () => { this.held = true; }, true);
    for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => { this.held = false; if (this.leaving) setTimeout(() => this.settle()); }, true);
  }
  use(get: () => PlanDesk) { this.get = get; this.leaving = null; }
  /** Reads the plan again. */
  load() { this.x = this.get(); this.parts = planOf(this.x.text, this.x.doc); }
  /** Puts the line that shows where a point will go back on the page. */
  attach() { this.box.append(this.line); }
  private draw(focus?: string) { this.host.redraw(focus); }
  /** Where a browser can't size a box by its words, this does. */
  grow() { if (CSS.supports("field-sizing", "content")) return; for (const t of this.list.querySelectorAll("textarea")) { t.style.height = "0"; t.style.height = `${t.scrollHeight}px`; } }
  /** The paragraph, or the figure or anything else, at a place in the paper. */
  rowOf(at: number): [number, number] | null { return this.find((r) => r.from <= at && at <= r.to); }
  thingOf(at: number): [number, number, number] | null { for (const [i, q] of this.parts.entries()) for (const [j, r] of q.rows.entries()) { const k = r.things.findIndex((t) => t.from <= at && at < t.to); if (k >= 0) return [i, j, k]; } return null; }
  /** The row on the page that holds a place in the paper, whether in its words or in something that goes with them. */
  rowAt(at: number): HTMLElement | null { const f = this.find((r) => r.things.some((t) => t.from <= at && at < t.to)) ?? this.find((r) => r.from <= at && at < r.to); return f && this.node(...f); }
  /** Adds the first point of a section just made. */
  begin(region: number) { const i = this.parts.findIndex((q) => q.region === region); if (i >= 0) this.insert(i, this.parts[i].rows.length - 1); }
  /** What is done and what is left, in one section and those inside it, or in the paper. */
  left(regions?: number[]) {
    const rows = this.parts.filter((q) => !regions || regions.includes(q.region)).flatMap((q) => q.rows);
    return { written: rows.filter((r) => r.written).length, toWrite: rows.filter((r) => !r.written && r.note).length, toMake: rows.flatMap((r) => r.things).filter((t) => t.planned).length, noted: rows.some((r) => r.note), made: rows.some((r) => r.written || r.things.some((t) => !t.planned)) };
  }

  private find(f: (r: Row) => boolean): [number, number] | null { for (const [i, q] of this.parts.entries()) { const j = q.rows.findIndex(f); if (j >= 0) return [i, j]; } return null; }
  private node(i: number, j: number) { return this.list.querySelector<HTMLElement>(`.pl-row[data-at="${i}.${j}"]`); }
  private apply(c: Change[] | null): boolean { if (!c) return false; this.x.apply(c); this.load(); this.host.changed(); return true; }

  // --- drawing ---
  /** The points of one section. */
  section(i: number): HTMLElement[] {
    const { doc } = this.x, q = this.parts[i], add = q.at >= doc.bodyFrom || q.rows.length ? button("pl-add", () => this.insert(i, q.rows.length - 1), "Add a point") : null;
    if (add) add.dataset.f = `${i}.add`;
    return [...q.rows.map((r, j) => this.row(r, i, j)), ...(add ? [add] : [])];
  }
  private row(r: Row, i: number, j: number): HTMLElement {
    const now = () => this.parts[i].rows[j], dot = el("button", "pl-dot"), text = el("textarea"), things = el("div", "pl-things"), out = el("div", `pl-row${r.written ? "" : " is-planned"}`, dot, text, things);
    out.dataset.at = `${i}.${j}`; dot.type = "button"; dot.dataset.f = `${i}.${j}.dot`;
    const label = r.written ? "Choose this paragraph" : "Choose this point"; dot.setAttribute("aria-label", label); dot.title = r.whole ? "Drag to move it" : label;
    dot.onclick = () => { if (this.moved) { this.moved = false; return; } text.focus(); const y = now(); if (y && !out.matches(".is-on")) this.host.pick("row", y.at); };
    if (r.whole) this.drag(dot, out, i, j);
    const said = r.said ? richText(r.said, this.x.doc).textContent!.replace(/\s+/g, " ").trim() : "";
    // One line of them, with room left for the names of what goes with it.
    const wide = this.list.clientWidth || 600, big = this.box.dataset.lead === "things" && r.things.length > 0, room = Math.max(34, Math.floor((big ? wide * 0.34 * 2 : wide - 70 - (r.things.length ? Math.min(230, r.things.reduce((n, t) => n + 30 + t.name.length * 7, 70)) : 40)) / 8));
    text.rows = 1; text.value = text.dataset.was = r.note?.text ?? ""; text.placeholder = r.written ? (said ? opening(said, room) : ASK) : "What will this paragraph say?"; if (r.written) { const idle = text.placeholder; text.onfocus = () => { text.placeholder = ASK; }; text.addEventListener("blur", () => { text.placeholder = idle; }); } text.dataset.f = `${i}.${j}`;
    text.setAttribute("aria-label", r.written ? `Point of the paragraph that begins: ${said}` : "Point still to be written");
    if (!r.written && !r.note) { text.placeholder = ""; text.setAttribute("aria-label", "Add a point here"); }
    const keep = () => {
      const t = text.value.replace(/\s+/g, " ").trim();
      if (t === text.dataset.was) { if (!t && !now()?.written && now()?.note) this.gone(i, j); return; }
      // A planned point with nothing in it isn't kept.
      if (!t && !now().written) { this.gone(i, j); return; }
      if (this.apply(setPoint(this.x.text, this.x.doc, now(), t))) text.dataset.was = t;
    };
    text.oninput = () => { if (text.value.includes("\n")) text.value = text.value.replace(/\s*\n\s*/g, " "); this.grow(); };
    text.onblur = keep; text.addEventListener("focus", () => { const y = now(); if (y) this.host.pick("row", y.at); });
    text.onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!text.value.trim() && !r.written) { text.blur(); return; } keep(); this.insert(i, j); }
      else if (e.key === "Backspace" && !text.value && !r.written && !r.things.length) { e.preventDefault(); this.gone(i, j, true); }
      else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); keep(); this.step(i, j, e.key === "ArrowUp" ? -1 : 1); }
      else if ((e.key === "ArrowUp" && !text.selectionStart) || (e.key === "ArrowDown" && text.selectionStart === text.value.length)) { const l = [...this.list.querySelectorAll<HTMLElement>(".pl-row > textarea")], n = l[l.indexOf(text) + (e.key === "ArrowUp" ? -1 : 1)]; if (n) { e.preventDefault(); n.focus(); } }
    };
    const plus = button("pl-plus", () => this.choose(plus, i, j), "Add"); plus.setAttribute("aria-label", "Plan a figure, table or something else for this point"); plus.setAttribute("aria-haspopup", "menu"); plus.dataset.f = `${i}.${j}.plus`;
    things.append(...r.things.map((t, k) => this.thing(t, i, j, k)), ...(r.written || r.note ? [plus] : []));
    return out;
  }
  /** A figure or anything else that goes with a paragraph: its name, or with more room, what it looks like. */
  private thing(t: Thing, i: number, j: number, k: number): HTMLElement {
    const b = el("div", `pl-thing is-${t.sort}${t.planned ? " is-planned" : ""}`), cap = richText(wordsOf(this.x.text, t), this.x.doc).textContent ?? "";
    b.append(...(t.planned ? [] : [el("div", "pl-art", ...this.drawn(t))]), el("span", "pl-name", t.name), ...(t.planned ? [el("span", "pl-said", t.planned.text || "Not described yet")] : []));
    if (b.querySelector(".pl-art .caption")) b.classList.add("has-cap");
    b.tabIndex = 0; b.setAttribute("role", "button"); b.setAttribute("aria-label", `${t.name}${t.planned ? ", still to be made" : ""}${cap ? `: ${cap}` : ""}`); b.title = cap || t.name; b.dataset.f = `${i}.${j}.${k}`; b.dataset.thing = `${i}.${j}.${k}`;
    const go = () => { const y = this.parts[i]?.rows[j]?.things[k]; if (y) this.host.pick("thing", y.from); };
    b.onclick = (e) => { if (!(e.target as Element).closest("button")) go(); }; b.onkeydown = (e) => { if (e.target === b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(); } };
    return b;
  }
  private drawn(t: Thing): Node[] {
    const { doc, text } = this.x, src = text.slice(t.from, t.to);
    if (t.obj) { const n = drawObj({ ...t.obj, block: true }, src, doc, () => null, null); n.className = `pl-o o-${t.obj.kind}`; n.removeAttribute("role"); n.removeAttribute("aria-label"); n.querySelectorAll<HTMLElement>("button").forEach((b) => { b.tabIndex = -1; }); return [n]; }
    if (t.sort === "quotation") return [el("div", "pl-quote", richText(src.replace(/^\s*\\begin\{\w+\}|\\end\{\w+\}\s*$/g, "").trim(), doc))];
    return [el("pre", "", src.replace(/^\s*\\begin\{\w+\*?\}(\[[^\]]*\])?(\{[^}]*\})?\n?|\n?\\end\{\w+\*?\}\s*$/g, ""))];
  }

  // --- what the side says ---
  /** The paragraph as it reads, and what can be done with it. */
  aboutRow(i: number, j: number): { nodes: Node[]; span: Span } {
    const r = this.parts[i].rows[j], { doc, text } = this.x, now = () => this.parts[i]?.rows[j], words = r.written ? proseOf(text.slice(r.from, r.to)) : "";
    return { span: r, nodes: r.written ? [el("h3", "", "Paragraph"), el("p", "pl-prose", richText(words, doc)), el("div", "t-do", outTo(() => { const y = now(); if (y) this.host.leave(() => this.x.go(y.at)); }), button("act", () => this.refer(i, j), "Add a cross-reference"))]
      : r.note ? [el("h3", "", "Not written yet"), el("p", "t-says", r.note.text || "Say what this paragraph will be about."), el("div", "t-do", button("act r-go", () => { const y = now(); if (y) this.host.leave(() => this.x.write(y)); }, "Write it"))] : [] };
  }
  aboutThing(i: number, j: number, k: number): { nodes: Node[]; span: Span } {
    const t = this.parts[i].rows[j].things[k], now = () => this.parts[i]?.rows[j]?.things[k], { doc, text } = this.x;
    if (!t.planned) {
      const r = this.parts[i].rows[j], to = r.written && /^(figure|graph|diagram|table)$/.test(t.sort) ? targets(text, doc).find((x) => x.pos === t.from) : undefined;
      const unsaid = to && !doc.objs.some((o) => o.kind === "ref" && !!to.label && o.keys?.includes(to.label)) ? [button("act", () => this.mention(i, j, to), "Mention it in this paragraph")] : [];
      const cap = wordsOf(text, t), art = el("div", `t-art is-${t.sort}`, ...this.drawn(t)); return { span: t, nodes: [el("h3", "", t.name), art, ...(cap && !art.querySelector(".caption") ? [el("p", "t-says", richText(cap, doc))] : []), el("div", "t-do", outTo(() => { const y = now(); if (y) this.host.leave(() => this.x.go(y.from)); }), ...unsaid)] };
    }
    const says = el("textarea"), put = (name?: string) => { says.blur(); this.load(); const y = now(), at = y && this.x.make(y, name); if (at) this.host.made(at.at, at.news); }, make = button("act r-go", () => put(), `Make this ${t.name.toLowerCase()}`), drop = button("act", () => { says.onblur = null; const y = now(); if (y) this.apply(dropThing(this.x.text, y)); this.draw(`${i}.${j}`); }, "Remove");
    says.rows = 1; says.value = says.dataset.was = t.planned.text; says.placeholder = t.sort === "quotation" ? "Which words?" : "What will it show?"; says.setAttribute("aria-label", `${t.name}, still to be made`); says.dataset.f = `${i}.${j}.${k}.says`;
    says.oninput = () => { if (says.value.includes("\n")) says.value = says.value.replace(/\s*\n\s*/g, " "); };
    says.onblur = () => {
      const y = now(), v = says.value.replace(/\s+/g, " ").trim(); if (!y?.planned || v === says.dataset.was) return;
      if (this.apply(setThing(this.x.text, y, v))) { says.dataset.was = v; const on = this.list.querySelector(`[data-thing="${i}.${j}.${k}"] .pl-said`); if (on) on.textContent = v || "Not described yet"; }
    };
    says.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); this.list.querySelector<HTMLElement>(`textarea[data-f="${i}.${j}"]`)?.focus(); } };
    return { span: t, nodes: [el("h3", "", `${t.name}, still to be made`), says, ...(t.sort === "figure" ? this.pictures(put) : t.sort === "diagram" ? this.diagrams(put) : []), el("div", "t-do", ...(/^(figure|diagram)$/.test(t.sort) ? [] : [make]), drop)] };
  }
  /** The pictures in the folder, to click the one that goes here. */
  private pictures(put: (name: string) => void): Node[] {
    const box = el("div", "pl-tiles"), says = el("p", "quiet", "Looking for pictures…"), more = el("div", "t-do"), tell = (t: string) => { says.textContent = t; says.hidden = !t; };
    const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); (e.target as HTMLElement).replaceChildren(picture((e.target as HTMLElement).dataset.pic!, null)); } });
    void this.x.pictures().then((all) => {
      if (!box.isConnected) return;
      if (!all) { tell("Only one file is open, so its pictures can’t be shown."); more.append(button("act", () => this.host.leave(() => this.x.folder()), "Choose the paper’s folder")); return; }
      tell(all.length ? "Choose the picture it shows:" : "No pictures in this folder yet.");
      box.append(...all.map((p) => { const t = el("span", "thumb"), short = p.name.split("/").pop()!, b = button("tile", () => put(p.name), t, el("span", "path", short)); t.dataset.pic = p.show; b.title = p.name; b.setAttribute("aria-label", `Use ${short}`); seen.observe(t); return b; }));
      const keep = this.x.keep; if (!keep) return;
      const i = el("input"); i.type = "file"; i.accept = ".png,.jpg,.jpeg,.pdf"; i.hidden = true;
      i.onchange = () => { const f = i.files?.[0]; if (f) void keep(f).then((name) => { if (box.isConnected) put(name); }, (e) => tell((e as Error).message)); };
      more.append(i, button("act", () => i.click(), "Add one from your computer"));
    }, (e) => tell((e as Error).message));
    return [says, box, more];
  }
  /** The paper's own diagrams, to click the one that goes here. */
  private diagrams(put: (name: string) => void): Node[] {
    const all = [...this.x.doc.diagrams.values()];
    return [el("p", "quiet", all.length ? "Choose the diagram it shows:" : "This paper has no diagrams yet."),
      el("div", "pl-tiles", ...all.map((d) => { const b = button("tile", () => put(d.name), el("span", "thumb", sketch(d.code, d.name)), el("span", "path", d.name)); b.title = d.name; b.setAttribute("aria-label", `Use ${d.name}`); return b; })),
      el("div", "t-do", button("act", () => this.x.sketch(put), "New diagram"))];
  }
  /** Chooses what a paragraph refers to, from everything in the paper. */
  private refer(i: number, j: number) {
    const r = this.parts[i].rows[j], back = () => this.host.pick("row", r.at), said = this.x.doc.objs.filter((o) => o.kind === "ref" && r.from <= o.from && o.to <= r.to).flatMap((o) => o.keys ?? []);
    back();
    const c = targetList({ doc: () => this.x.doc, text: () => this.x.text, here: () => r.at, now: () => said, done: (t) => this.mention(i, j, t) }), box = el("div", "pl-refer", c.dom);
    // Esc goes back to the paragraph, not out of the Plan.
    box.addEventListener("keydown", (e) => { if (e.key !== "Escape") return; e.preventDefault(); e.stopPropagation(); back(); this.list.querySelector<HTMLElement>(`[data-f="${i}.${j}.dot"]`)?.focus(); }, true);
    this.host.side(el("h3", "", "What does this paragraph refer to?"), box, el("div", "t-do", button("act", back, "Cancel")));
    c.input.focus({ preventScroll: true }); c.mark(c.at);
  }
  /** Writes a cross-reference at the end of a paragraph. */
  private mention(i: number, j: number, t: Target) {
    const r = this.parts[i]?.rows[j], c = r && addRef(this.x.text, this.x.doc, r, t), name = `${t.kind} ${t.num}`;
    if (!c) { this.host.tell(`${name} can’t be added here, because this paragraph doesn’t end in words. Open it in the paper to add it.`); return; }
    if (this.apply(c.changes)) this.host.tell(`Added “see ${name}” to the end of the paragraph`);
  }

  // --- changing it ---
  private insert(i: number, j: number) {
    const q = this.parts[i], after = q.rows[j] ?? null;
    if (this.leaving && this.leaving[0] === i && this.leaving[1] > j) this.leaving[1]++;
    if (this.apply(addPoint(this.x.text, this.x.doc, q, after))) this.draw(`${i}.${j + 1}`);
  }
  private settle() { const l = this.leaving; this.leaving = null; if (!l) return; if (!this.host.open) this.load(); this.gone(...l); }
  private gone(i: number, j: number, back = false) {
    if (this.held) { this.leaving = [i, j]; return; }
    const r = this.parts[i]?.rows[j];
    if (!r || r.written || (r.things.length && !r.note)) return;
    if (r.things.length ? !this.apply(setPoint(this.x.text, this.x.doc, { ...r, written: true }, "")) : !this.apply(dropRow(this.x.text, r))) return;
    if (back) { this.draw(j ? `${i}.${j - 1}` : `${i}.add`); return; }
    // The next thing to be used is only known once this one has been left.
    setTimeout(() => { if (!this.host.open) return; const on = (document.activeElement as HTMLElement | null)?.dataset.f, m = on && /^(\d+)\.(\d+)(.*)$/.exec(on); this.draw(m && Number(m[1]) === i && Number(m[2]) > j ? `${i}.${Number(m[2]) - 1}${m[3]}` : on || undefined); });
  }
  private place(i: number, j: number, to: number, before: number, stay = false) {
    const r = this.parts[i].rows[j], q = this.parts[to];
    if (!this.apply(moveRow(this.x.text, this.x.doc, r, q, q.rows[before] ?? null))) return;
    // Dropped on a section that is closed, it goes there and you stay here.
    if (stay) { this.host.tell(`Moved to the end of ${richText(this.parts[to].title, this.x.doc).textContent || "the opening"}`); return; }
    this.host.reveal(to); this.draw(`${to}.${to === i && before > j ? before - 1 : before}`);
  }
  private step(i: number, j: number, by: number) {
    const n = this.parts[i].rows.length;
    if (!this.parts[i].rows[j]?.whole) return;
    if (by < 0) { if (j) this.place(i, j, i, j - 1); else if (i) this.place(i, j, i - 1, this.parts[i - 1].rows.length); }
    else if (j < n - 1) this.place(i, j, i, j + 2); else if (i < this.parts.length - 1) this.place(i, j, i + 1, 0);
  }
  private drag(dot: HTMLElement, me: HTMLElement, i: number, j: number) {
    dot.onpointerdown = (e) => {
      if (e.button) return;
      const y0 = e.clientY; let to: [number, number] | null = null, on = false, onto: HTMLElement | null = null;
      dot.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        if (!on && Math.abs(m.clientY - y0) < 5) return;
        on = true; me.classList.add("is-moving");
        const edge = m.clientY < 90 ? -14 : m.clientY > innerHeight - 70 ? 14 : 0; if (edge) this.box.scrollTop += edge;
        let best = Infinity, y = 0;
        const put = (d: number, at: [number, number]) => { if (Math.abs(d - m.clientY) < best) { best = Math.abs(d - m.clientY); y = d; to = at; } };
        this.list.querySelectorAll<HTMLElement>(".pl-sec").forEach((s) => { const a = Number(s.dataset.i), rows = [...s.querySelectorAll<HTMLElement>(".pl-row")]; rows.forEach((r, b) => put(r.getBoundingClientRect().top, [a, b])); if (this.parts[a].at >= this.x.doc.bodyFrom || rows.length) put(rows.at(-1)?.getBoundingClientRect().bottom ?? s.getBoundingClientRect().top, [a, rows.length]); });
        // A closed section takes it at its end.
        onto?.classList.remove("is-onto"); onto = [...this.list.querySelectorAll<HTMLElement>(".m-row:not(.is-open) > .m-head")].find((h) => { const b = h.getBoundingClientRect(); return b.top <= m.clientY && m.clientY < b.bottom && this.host.partIn(Number(h.parentElement!.dataset.i)) >= 0; }) ?? null;
        if (onto) { const q = this.host.partIn(Number(onto.parentElement!.dataset.i)); to = [q, this.parts[q].rows.length]; onto.classList.add("is-onto"); this.line.hidden = true; return; }
        const l = this.list.getBoundingClientRect();
        this.line.hidden = false; this.line.style.cssText = `left:${l.left}px;width:${l.width}px;top:${y - 1}px`;
      };
      const end = () => {
        dot.removeEventListener("pointermove", move); dot.onpointerup = dot.onpointercancel = null;
        this.line.hidden = true; onto?.classList.remove("is-onto"); me.classList.remove("is-moving"); if (on) { this.moved = true; setTimeout(() => { this.moved = false; }); }
        return on ? to : null;
      };
      dot.addEventListener("pointermove", move);
      dot.onpointerup = () => { const t = end(); if (t) this.place(i, j, ...t, !!onto); };
      dot.onpointercancel = () => { end(); };
    };
  }
  private choose(from: HTMLElement, i: number, j: number) {
    this.menu.show(from, "What to add", [...SORTS.map(([k, name]): Pick => [name, () => { const r = this.parts[i].rows[j]; if (!this.apply(addThing(r, k))) return; const n = this.parts[i].rows[j].things.findLastIndex((t) => t.planned); this.draw(); this.host.pick("thing", this.parts[i].rows[j].things[n].from); this.box.querySelector<HTMLElement>(`[data-f="${i}.${j}.${n}.says"]`)?.focus(); }]), ...(this.parts[i].rows[j].written ? [["Cross-reference", () => this.refer(i, j)] as Pick] : [])]);
  }
}
