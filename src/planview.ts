/** The Plan view: each section's points beside the figures, tables, equations and quotations that go with them. One switch says which gets more room. */
import { addPoint, addThing, dropRow, dropThing, moveRow, planOf, setPoint, setThing, SORTS, wordsOf, type Part, type Row, type Sort, type Thing } from "./plan";
import type { Doc } from "./parse";
import type { Change } from "./plot";
import { drawObj, el, richText, tightenRoots } from "./render";
import { sectionsEnd } from "./survey";

export interface PlanDesk {
  text: string; doc: Doc; name: string;
  apply(c: Change[]): void; undo(): void;
  /** Leaves the plan for a place in the paper. */ go(pos: number): void;
  /** Leaves it to write a point's paragraph. */ write(r: Row): void;
  /** Leaves it to make something planned. */ make(t: Thing): void;
}
type Lead = "text" | "things";
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const KEY = "plan:lead", many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const ASK = "What does this paragraph say?";
export class PlanView {
  private box = el("dialog", "map plan");
  private get: (() => PlanDesk) | null = null;
  private x!: PlanDesk;
  private parts: Part[] = [];
  private lead: Lead = "text";
  private list = el("div", "pl");
  private sum = el("p");
  private line = el("div", "pl-drop");
  private menu: HTMLElement | null = null;
  /** Drops a click that only ended a drag. */
  private moved = false;
  /** An empty point just left with the mouse. It goes once the click is over, so that nothing moves from under it. */ private leaving: [number, number] | null = null; private held = false;
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Plan of this paper");
    try { if (localStorage.getItem(KEY) === "things") this.lead = "things"; } catch { /* private window */ }
    this.box.addEventListener("cancel", (e) => { e.preventDefault(); if (this.menu) { this.shutMenu(); return; } this.shut(); });
    this.box.addEventListener("pointerdown", () => { this.held = true; }, true);
    for (const up of ["pointerup", "pointercancel"]) addEventListener(up, () => { this.held = false; if (this.leaving) setTimeout(() => this.settle()); }, true);
    this.box.addEventListener("pointerdown", (e) => { if (this.menu && !this.menu.contains(e.target as Node)) this.shutMenu(false); }, true);
    this.box.addEventListener("keydown", (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement;
      // While words are being typed, undo is about them.
      if (t instanceof HTMLTextAreaElement && t.value !== t.dataset.was) return;
      e.preventDefault(); this.x.undo(); this.draw();
    });
  }
  get open() { return this.box.open; }
  show(get: () => PlanDesk, at?: number) {
    if (this.box.open) return;
    this.get = get;
    const pick = ([["text", "Text"], ["things", "Artifacts"]] as [Lead, string][]).map(([k, name]) => { const b = button("", () => this.turn(k), name); b.setAttribute("role", "radio"); b.dataset.k = k; b.title = k === "text" ? "Give the text more room" : "Give the figures, tables, equations and quotations more room"; return b; });
    const seg = el("div", "seg pl-seg", ...pick); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Which gets more room");
    seg.onkeydown = (e) => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); this.turn(this.lead === "text" ? "things" : "text"); seg.querySelector<HTMLElement>('[aria-checked="true"]')!.focus(); };
    const close = button("act", () => this.shut(), "Close"); close.title = "Esc";
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Plan"), this.sum), el("div", "map-do", seg, close)), this.list), this.line);
    this.line.hidden = true;
    this.box.showModal(); this.turn(this.lead); this.draw();
    const near = at === undefined ? null : this.find((r) => r.from <= at && at <= r.to) ?? null;
    const n = near && this.node(...near); n?.scrollIntoView({ block: "center" });
    (n?.querySelector<HTMLElement>("textarea") ?? pick[this.lead === "text" ? 0 : 1]).focus({ preventScroll: true });
  }
  private shut(then?: () => void) { (document.activeElement as HTMLElement | null)?.blur?.(); this.shutMenu(false); this.box.close(); this.back(); then?.(); }
  private turn(k: Lead) {
    // What you are looking at stays where it is while the columns change.
    const seen = [...this.list.querySelectorAll<HTMLElement>(".pl-row")].find((n) => n.getBoundingClientRect().bottom > 90), top = seen?.getBoundingClientRect().top;
    this.lead = k; this.box.dataset.lead = k;
    try { localStorage.setItem(KEY, k); } catch { /* private window */ }
    for (const b of this.box.querySelectorAll<HTMLElement>(".pl-seg button")) { const on = b.dataset.k === k; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
    this.grow();
    if (seen && top !== undefined && this.box.scrollTop > 0) this.box.scrollTop += seen.getBoundingClientRect().top - top;
  }
  /** Where a browser can't size a box by its words, this does. */
  private grow() { if (CSS.supports("field-sizing", "content")) return; for (const t of this.list.querySelectorAll("textarea")) { t.style.height = "0"; t.style.height = `${t.scrollHeight}px`; } }

  private find(f: (r: Row) => boolean): [number, number] | null { for (const [i, q] of this.parts.entries()) { const j = q.rows.findIndex(f); if (j >= 0) return [i, j]; } return null; }
  private node(i: number, j: number) { return this.list.querySelector<HTMLElement>(`.pl-row[data-at="${i}.${j}"]`); }
  private load() { this.x = this.get!(); this.parts = planOf(this.x.text, this.x.doc); }
  private apply(c: Change[] | null): boolean { if (!c) return false; this.x.apply(c); this.load(); return true; }
  private total() {
    const rows = this.parts.flatMap((q) => q.rows), left = rows.filter((r) => !r.written).length, make = rows.flatMap((r) => r.things).filter((t) => t.planned).length;
    const plan = rows.some((r) => r.note);
    this.sum.textContent = !plan && rows.length ? "Write the point each paragraph makes. Drag a dot to move its paragraph." : `${this.x.name}: ${[many(rows.filter((r) => r.written).length, "paragraph"), left ? `${left} to write` : "", make ? `${make} to make` : ""].filter(Boolean).join(", ")}`;
  }

  // --- drawing ---
  private draw(focus?: string) {
    this.load(); this.total();
    const keep = this.box.scrollTop, now = document.activeElement as HTMLElement | null, on = focus ?? (this.list.contains(now) ? now!.dataset.f : undefined);
    this.list.replaceChildren(...this.parts.map((q, i) => this.part(q, i)), this.fresh());
    this.box.scrollTop = keep; this.grow(); tightenRoots(this.list);
    if (on) { const n = this.list.querySelector<HTMLElement>(`[data-f="${on}"]`); n?.focus({ preventScroll: !focus }); if (focus && n instanceof HTMLTextAreaElement) n.setSelectionRange(n.value.length, n.value.length); }
  }
  private part(q: Part, i: number): HTMLElement {
    const { doc } = this.x, h = el("h3", `pl-h lv${Math.max(1, q.level)}`, el("span", "pl-n", q.mark), el("span", "", q.title ? richText(q.title, doc) : "Opening"));
    const add = q.at >= doc.bodyFrom || q.rows.length ? button("pl-add", () => this.insert(i, q.rows.length - 1), "Add a point") : null;
    if (add) add.dataset.f = `${i}.add`;
    return el("section", q.rows.length ? "" : "is-empty", h, ...(q.aim ? [el("p", "pl-aim", richText(q.aim, doc))] : []), ...q.rows.map((r, j) => this.row(r, i, j)), ...(add ? [add] : []));
  }
  private row(r: Row, i: number, j: number): HTMLElement {
    const now = () => this.parts[i].rows[j], dot = el("button", "pl-dot"), text = el("textarea"), things = el("div", "pl-things"), out = el("div", `pl-row${r.written ? "" : " is-planned"}`, dot, text, things);
    out.dataset.at = `${i}.${j}`; dot.type = "button"; dot.dataset.f = `${i}.${j}.dot`;
    const label = r.written ? "Go to this paragraph" : r.note ? "Write this paragraph" : "Go to this place"; dot.setAttribute("aria-label", label); dot.title = `${label}${r.whole ? ". Drag to move it" : ""}`;
    dot.onclick = () => { if (this.moved) { this.moved = false; return; } const y = now(); if (y) this.shut(() => (y.written || !y.note ? this.x.go(y.at) : this.x.write(y))); };
    if (r.whole) this.drag(dot, out, i, j);
    const said = r.said ? richText(r.said, this.x.doc).textContent!.replace(/\s+/g, " ").trim() : "";
    text.rows = 1; text.value = text.dataset.was = r.note?.text ?? ""; text.placeholder = r.written ? (said ? `Begins “${said}”` : ASK) : "What will this paragraph say?"; if (r.written) { const idle = text.placeholder; text.onfocus = () => { text.placeholder = ASK; }; text.addEventListener("blur", () => { text.placeholder = idle; }); } text.dataset.f = `${i}.${j}`;
    text.setAttribute("aria-label", r.written ? `Point of the paragraph that begins: ${said}` : "Point still to be written");
    if (!r.written && !r.note) { text.placeholder = ""; text.setAttribute("aria-label", "Add a point here"); }
    const keep = () => {
      const t = text.value.replace(/\s+/g, " ").trim();
      if (t === text.dataset.was) { if (!t && !now()?.written && now()?.note) this.gone(i, j); return; }
      // A planned point with nothing in it isn't kept.
      if (!t && !now().written) { this.gone(i, j); return; }
      if (this.apply(setPoint(this.x.text, this.x.doc, now(), t))) { text.dataset.was = t; this.total(); }
    };
    text.oninput = () => { if (text.value.includes("\n")) text.value = text.value.replace(/\s*\n\s*/g, " "); this.grow(); };
    text.onblur = keep;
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
  private thing(t: Thing, i: number, j: number, k: number): HTMLElement {
    const now = () => this.parts[i].rows[j].things[k], { doc, text } = this.x;
    if (t.planned) {
      const says = el("textarea"), make = button("act", () => { const y = now(); if (y) this.shut(() => this.x.make(y)); }, "Make"), drop = button("act", () => { this.apply(dropThing(this.x.text, now())); this.draw(`${i}.${j}`); }, "Remove");
      make.setAttribute("aria-label", `Make this ${t.name.toLowerCase()}`); make.title = `Make the ${t.name.toLowerCase()} in the paper`; drop.setAttribute("aria-label", `Remove this planned ${t.name.toLowerCase()}`);
      says.rows = 1; says.value = says.dataset.was = t.planned.text; says.placeholder = t.sort === "quotation" ? "Which words?" : "What will it show?"; says.setAttribute("aria-label", `${t.name}, still to be made`); says.dataset.f = `${i}.${j}.${k}`;
      says.oninput = () => { if (says.value.includes("\n")) says.value = says.value.replace(/\s*\n\s*/g, " "); this.grow(); };
      says.onblur = () => { if (this.apply(setThing(this.x.text, now(), says.value))) says.dataset.was = says.value.trim(); };
      says.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); this.list.querySelector<HTMLElement>(`[data-f="${i}.${j}"]`)?.focus(); } };
      return el("div", "pl-thing is-planned", el("span", "pl-name", t.name), says, el("span", "pl-do", make, drop));
    }
    const src = text.slice(t.from, t.to), art = el("div", "pl-art"), cap = wordsOf(text, t);
    if (t.obj) { const n = drawObj({ ...t.obj, block: true }, src, doc, () => null, null); n.className = `pl-o o-${t.obj.kind}`; n.removeAttribute("role"); n.removeAttribute("aria-label"); art.append(n); n.querySelectorAll<HTMLElement>("button").forEach((b) => { b.tabIndex = -1; }); }
    else if (t.sort === "quotation") art.append(el("div", "pl-quote", richText(src.replace(/^\s*\\begin\{\w+\}|\\end\{\w+\}\s*$/g, "").trim(), doc)));
    else art.append(el("pre", "", src.replace(/^\s*\\begin\{\w+\*?\}(\[[^\]]*\])?(\{[^}]*\})?\n?|\n?\\end\{\w+\*?\}\s*$/g, "")));
    const b = el("div", `pl-thing is-${t.sort}${art.querySelector(".caption") ? " has-cap" : ""}`, art, el("span", "pl-name", t.name));
    b.tabIndex = 0; b.setAttribute("role", "button"); b.setAttribute("aria-label", `${t.name}${cap ? `: ${richText(cap, doc).textContent}` : ""}. Go to it in the paper`); b.title = "Go to it in the paper"; b.dataset.f = `${i}.${j}.${k}`;
    const go = () => { const at = now()?.from; if (at !== undefined) this.shut(() => this.x.go(at)); };
    b.onclick = (e) => { if (!(e.target as Element).closest("button")) go(); }; b.onkeydown = (e) => { if (e.target === b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); go(); } };
    return b;
  }
  /** The line at the end that adds a section. */
  private fresh(): HTMLElement {
    const i = el("input", "pl-new"); i.type = "text"; i.placeholder = "Add a section"; i.setAttribute("aria-label", "Title of a new section"); i.dataset.f = "new";
    i.onkeydown = (e) => {
      const t = i.value.trim();
      if (e.key !== "Enter" || !t) return;
      e.preventDefault();
      const { text, doc } = this.x; let at = sectionsEnd(text, doc.bodyFrom, doc.bodyTo);
      while (at > doc.bodyFrom && /[ \t\n]/.test(text[at - 1])) at--;
      const cmd = /^[^%\n]*\\chapter\b/m.test(text.slice(doc.bodyFrom, doc.bodyTo)) ? "chapter" : "section";
      this.apply([{ from: at, to: at, insert: `\n\n\\${cmd}{${t.replace(/(?<!\\)([%#&_])/g, "\\$1")}}${/^\n[ \t]*\n/.test(text.slice(at, at + 40)) ? "" : "\n"}` }]);
      const n = this.parts.findLastIndex((q) => q.level === 1); i.value = ""; this.insert(n, this.parts[n].rows.length - 1);
    };
    return i;
  }

  // --- changing it ---
  private insert(i: number, j: number) {
    const q = this.parts[i], after = q.rows[j] ?? null;
    if (this.leaving && this.leaving[0] === i && this.leaving[1] > j) this.leaving[1]++;
    if (this.apply(addPoint(this.x.text, this.x.doc, q, after))) this.draw(`${i}.${j + 1}`);
  }
  private settle() { const l = this.leaving; this.leaving = null; if (!l) return; if (!this.box.open) this.load(); this.gone(...l); }
  private gone(i: number, j: number, back = false) {
    if (this.held) { this.leaving = [i, j]; return; }
    const r = this.parts[i]?.rows[j];
    if (!r || r.written || (r.things.length && !r.note)) return;
    if (r.things.length ? !this.apply(setPoint(this.x.text, this.x.doc, { ...r, written: true }, "")) : !this.apply(dropRow(this.x.text, r))) return;
    if (back) { this.draw(j ? `${i}.${j - 1}` : `${i}.add`); return; }
    // The next thing to be used is only known once this one has been left.
    setTimeout(() => { if (!this.box.open) return; const on = (document.activeElement as HTMLElement | null)?.dataset.f, m = on && /^(\d+)\.(\d+)(.*)$/.exec(on); this.draw(m && Number(m[1]) === i && Number(m[2]) > j ? `${i}.${Number(m[2]) - 1}${m[3]}` : on || undefined); });
  }
  private place(i: number, j: number, to: number, before: number) {
    const r = this.parts[i].rows[j], q = this.parts[to];
    if (!this.apply(moveRow(this.x.text, this.x.doc, r, q, q.rows[before] ?? null))) return;
    this.draw(`${to}.${to === i && before > j ? before - 1 : before}`);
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
      const y0 = e.clientY; let to: [number, number] | null = null, on = false;
      dot.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        if (!on && Math.abs(m.clientY - y0) < 5) return;
        on = true; me.classList.add("is-moving");
        const edge = m.clientY < 90 ? -14 : m.clientY > innerHeight - 70 ? 14 : 0; if (edge) this.box.scrollTop += edge;
        let best = Infinity, y = 0;
        const put = (d: number, at: [number, number]) => { if (Math.abs(d - m.clientY) < best) { best = Math.abs(d - m.clientY); y = d; to = at; } };
        this.list.querySelectorAll<HTMLElement>(":scope > section").forEach((s, a) => { const rows = [...s.querySelectorAll<HTMLElement>(".pl-row")]; rows.forEach((r, b) => put(r.getBoundingClientRect().top, [a, b])); if (this.parts[a].at >= this.x.doc.bodyFrom || rows.length) put((rows.at(-1) ?? s.querySelector(".pl-aim") ?? s.querySelector("h3")!).getBoundingClientRect().bottom, [a, rows.length]); });
        const l = this.list.getBoundingClientRect();
        this.line.hidden = false; this.line.style.cssText = `left:${l.left}px;width:${l.width}px;top:${y - 1}px`;
      };
      const end = () => {
        dot.removeEventListener("pointermove", move); dot.onpointerup = dot.onpointercancel = null;
        this.line.hidden = true; me.classList.remove("is-moving"); if (on) { this.moved = true; setTimeout(() => { this.moved = false; }); }
        return on ? to : null;
      };
      dot.addEventListener("pointermove", move);
      dot.onpointerup = () => { const t = end(); if (t) this.place(i, j, ...t); };
      dot.onpointercancel = () => { end(); };
    };
  }
  private shutMenu(focus = true) { const m = this.menu; this.menu = null; if (!m) return; const b = m.parentElement?.querySelector<HTMLElement>(".pl-plus"); m.remove(); b?.setAttribute("aria-expanded", "false"); if (focus) b?.focus(); }
  private choose(from: HTMLElement, i: number, j: number) {
    if (this.menu) { this.shutMenu(); return; }
    const pick = (k: Sort) => { this.shutMenu(false); const r = this.parts[i].rows[j]; if (this.apply(addThing(r, k))) this.draw(`${i}.${j}.${this.parts[i].rows[j].things.findLastIndex((t) => t.planned)}`); };
    const m = el("div", "pl-menu", ...SORTS.map(([k, name]) => { const b = button("", () => pick(k), name); b.setAttribute("role", "menuitem"); return b; })), all = () => [...m.children] as HTMLElement[];
    m.setAttribute("role", "menu"); m.setAttribute("aria-label", "What to plan");
    m.onkeydown = (e) => { const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (e.key === "Tab") { e.preventDefault(); this.shutMenu(); } if (!by) return; e.preventDefault(); const l = all(); l[(l.indexOf(document.activeElement as HTMLElement) + by + l.length) % l.length].focus(); };
    from.after(m); from.setAttribute("aria-expanded", "true"); this.menu = m;
    if (m.getBoundingClientRect().bottom > innerHeight - 8) m.classList.add("up");
    all()[0].focus();
  }
}
