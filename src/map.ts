/**
 * The Plan: the paper as a list of sections. One opens in its place, to show its points.
 *
 * Clicking anything chooses it, and the side says what it is linked to. A link is
 * followed inside the Plan, with a way back. Only "Open in paper" leaves it.
 * The lines at the side join a cross-reference to what it points at: between whole
 * sections when none is open, and otherwise from the paragraphs of the open one.
 */
import { rowsOf, type Spot } from "./arrange";
import type { Doc, Span } from "./parse";
import { Menu, outTo, Points, type Pick, type PlanDesk } from "./planview";
import { el, richText, tightenRoots } from "./render";
import { tour, touring } from "./tour";
import { survey, type Atlas, type Kind, type Sheet } from "./survey";

const s = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) n.setAttribute(k, String(at[k])); return n; };
const some = (n: number, one: string, many = `${one}s`) => (n ? `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}` : "");
const KINDS: [Kind | "Citation", string][] = [["Section", "Sections"], ["Figure", "Figures"], ["Table", "Tables"], ["Equation", "Equations"], ["Other", "Others"], ["Citation", "Citations"]];
const PLUS = "M10 4v12M4 10h12";
const icon = (d: string) => { const g = s("svg", { viewBox: "0 0 20 20", width: 16, height: 16, "aria-hidden": "true", class: "ic" }); g.append(s("path", { d })); return g; };
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };

export interface Scene {
  doc: Doc; text: string; root: string; name: string; /** The word count shown at the top of the paper. */ words: number; missing: string[]; edited: Set<string>; /** Not in the folder until the paper is saved. */ fresh: Set<string>; /** The file and the section you are in. */ now: string; region: number;
  /** Files in the folder that the paper doesn't use. */ loose: string[];
  /** Whether sections can have files of their own; if not, what to do about it. */ files: true | { name: string; run(): void } | null;
  go(x: Sheet): void; goAt(pos: number): void; actions: { name: string; hint?: string; /** Leaves the map open. */ stay?: boolean; run(): void }[];
  /** Each of these changes the paper, and says what it did. */
  move(i: number, spot: Spot): void; create(title: string, file: string | null, spot: Spot): string | null; link(path: string, spot: Spot): void; drop(files: File[], spot: Spot): void;
  takeOut(i: number): void; split(i: number): void; supply(path: string): void; undo(): void; suggest(title: string): string;
  /** For the sections themselves, by their place among the paper's regions. */
  sections: { title(region: number): string; aim(region: number): string; canHold(region: number): boolean; canDrop(region: number): boolean; rename(region: number, t: string): void; setAim(region: number, t: string): void; addInside(region: number, t: string): void; shift(region: number, by: 1 | -1): void; drop(region: number): void };
}
/** Which side of the points gets more room. */
type View = "text" | "things";
const VIEWS: [View, string, string][] = [["text", "Text", "More room for the text"], ["things", "Artifacts", "More room for the figures, tables, equations and quotations"]];
/** Something chosen: a paragraph, a thing that goes with one, or the heading of a section inside another. */
interface Chosen { what: "row" | "thing" | "head"; at: number }
interface Stop { open: number | null; pick: Chosen | null; top: number }
/** One end of a line on the page. */
interface End { y: number; n: Element | null }
/** A box open on the page: a new section at a spot, or something about one that is there. */
type Form = { what: "new"; at: Spot } | { what: "title" | "aim" | "inside"; region: number };
type Load = { kind: "row"; i: number } | { kind: "file"; path: string };

const KEY = "plan:lead";

export class PlanView {
  private box = el("dialog", "map plan");
  private get: (() => Scene) | null = null;
  private how!: { scene: () => Scene; plan: () => PlanDesk };
  private x!: Scene;
  private a!: Atlas;
  /** Kinds of link not drawn. Citations are many, so they wait to be asked for. */
  private off = new Set<string>(["Citation"]);
  /** Where the open section begins, in the paper. */ private openAt: number | null = null;
  private pick: Chosen | null = null;
  /** Where you were before each link you followed. */ private trail: Stop[] = [];
  private top = 0;
  private form: Form | null = null;
  private view: View = "text";
  private menu: Menu; private points: Points;
  private ends: { p: SVGElement; a: Element | null; b: Element | null }[] = [];
  private sum = el("p"); private lead = el("div", "seg pl-seg");
  private news = "";
  private canUndo = false;
  private rows: HTMLElement[] = [];
  private list = el("div", "leaves");
  private art = s("svg", {});
  private side = el("aside", "tell");
  private line = el("div", "m-drop");
  private tray = el("div", "tray");

  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Plan of this paper"); this.side.setAttribute("aria-live", "polite");
    try { const v = localStorage.getItem(KEY); if (VIEWS.some(([k]) => k === v)) this.view = v as View; } catch { /* private window */ }
    const me = this;
    this.menu = new Menu(this.box);
    this.points = new Points({ box: this.box, list: this.list, get open() { return me.box.open; }, redraw: (f) => this.draw(f), changed: () => { this.read(); this.total(); }, leave: (then) => this.leave(then),
      pick: (what, at) => this.choose({ what, at }), reveal: (k) => { const at = this.start(this.home(this.points.parts[k].region)); if (this.index(at) !== this.open_) this.openAt = at; },
      partIn: (i) => this.points.parts.findLastIndex((p) => this.home(p.region) === i && (p.at >= this.x.doc.bodyFrom || p.rows.length > 0)), tell: (t) => this.again(t, !/can’t/.test(t)), made: (at, news) => { this.pick = { what: "thing", at }; this.again(news, true); }, side: (...x) => { this.side.replaceChildren(...x); } }, this.menu);
    this.lead.setAttribute("role", "radiogroup"); this.lead.setAttribute("aria-label", "What gets more room");
    this.lead.append(...VIEWS.map(([k, name, says]) => { const b = button("", () => this.turn(k), name); b.setAttribute("role", "radio"); b.dataset.k = k; b.title = says; return b; }));
    this.lead.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: 1, ArrowUp: 1 }[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation(); this.turn(VIEWS[(VIEWS.findIndex(([k]) => k === this.view) + by) % 2][0]); this.lead.querySelector<HTMLElement>("[aria-checked=true]")!.focus(); };
    this.box.addEventListener("cancel", (e) => { e.preventDefault(); if (this.menu.open) this.menu.shut(); else if (this.form) this.unform(); else this.close(); });
    this.box.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        // While words are being typed, undo is about them.
        if (t.matches("input") || (t instanceof HTMLTextAreaElement && t.value !== t.dataset.was)) return;
        e.preventDefault(); this.still(() => this.x.undo()); return;
      }
      if (e.altKey && e.key === "ArrowLeft" && this.trail.length) { e.preventDefault(); this.retrace(); return; }
      const i = this.rows.findIndex((r) => r.querySelector(".leaf") === t), by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (i < 0 || !by) return;
      e.preventDefault();
      if (!e.altKey) { for (let k = i + by; this.rows[k]; k += by) if (!this.rows[k].hidden) { this.leaf(k)?.focus(); return; } return; }
      this.shift(i, by);
    });
    // Files dragged in from the desktop.
    const files = (e: DragEvent) => [...(e.dataTransfer?.items ?? [])].some((k) => k.kind === "file");
    this.box.addEventListener("dragover", (e) => { if (!files(e)) return; e.preventDefault(); this.point(this.spotAt(e.clientY)); });
    this.box.addEventListener("dragleave", (e) => { if (!this.box.contains(e.relatedTarget as Node | null)) this.point(null); });
    this.box.addEventListener("drop", (e) => { const f = [...(e.dataTransfer?.files ?? [])]; if (!f.length) return; e.preventDefault(); const at = this.spotAt(e.clientY); this.point(null); if (at) this.x.drop(f, at); });
    this.list.addEventListener("pointerover", (e) => { if (e.pointerType === "mouse" && !this.box.classList.contains("dragging")) this.mark((e.target as Element).closest(".pl-row, h3.pl-sec-h, .m-row")); });
    this.list.addEventListener("pointerleave", () => this.mark());
    new ResizeObserver(() => requestAnimationFrame(() => { if (this.box.open) this.paint(); })).observe(this.list);
    let last = innerWidth + innerHeight;
    addEventListener("resize", () => { if (this.box.open && last !== innerWidth + innerHeight) { last = innerWidth + innerHeight; if (!this.box.contains(document.activeElement) || !(document.activeElement as HTMLElement).matches("textarea, input")) this.draw(); } });
  }
  get open() { return this.box.open; }
  /** Opens it as it was left, or as a list of sections, or at a place in the paper. */
  show(get: () => Scene, plan: () => PlanDesk, how: { all?: boolean; at?: number } = {}) {
    if (this.box.open) return;
    if (touring("Plan")) tour(null);
    this.get = get; this.how = { scene: get, plan }; this.points.use(plan); this.form = null; this.news = "";
    if (how.all) { this.openAt = this.pick = null; this.trail = []; this.top = 0; }
    if (how.at !== undefined) { this.openAt = how.at; this.pick = { what: "row", at: how.at }; this.trail = []; }
    this.box.showModal(); this.draw();
    if (how.at !== undefined) { this.seek(true); return; }
    this.box.scrollTop = this.top;
    const n = this.chosen() ?? this.leaf(this.open_ >= 0 ? this.open_ : Math.max(0, this.rows.findIndex((r) => r.querySelector("[aria-current]"))));
    (n?.matches(".pl-row") ? n.querySelector<HTMLElement>(".pl-dot") : n?.matches("h3") ? n.querySelector<HTMLElement>("button") : n)?.focus({ preventScroll: true });
  }
  /** The paper has changed, so everything remembered has moved with it. */
  moved(map: (at: number) => number) { for (const x of [...this.trail, { open: this.openAt, pick: this.pick }]) { if (x.pick) x.pick.at = map(x.pick.at); if (x.open !== null) x.open = map(x.open); if (!("top" in x)) this.openAt = x.open; } }
  /** Another paper is open. */
  forget() { if (touring("Plan")) tour(null); this.openAt = this.pick = null; this.trail = []; this.top = 0; }
  /** Draws it again after a change, with a word about what happened. */
  again(news = "", undo = false) { if (this.box.open) { this.news = news; this.canUndo = undo; this.draw(); } }
  private leaf(i: number) { return this.rows[i]?.querySelector<HTMLElement>(".leaf"); }
  private same(me: Sheet) { return this.a.sheets.findIndex((y) => y.path === me.path && y.title === me.title && y.part === me.part); }
  /** Makes a change that moves sections about, with the same one open afterwards. */
  private still(run: () => void) {
    const was = this.a.sheets[this.open_]; run();
    const now = this.a.sheets[this.open_], i = was ? this.same(was) : -1;
    if (!was || i < 0 || (now && now.title === was.title && now.path === was.path)) return;
    this.openAt = this.start(i); if (this.pick && this.index(this.pick.at) !== i) this.pick = null;
    this.draw();
  }
  private close(then?: () => void) { (document.activeElement as HTMLElement | null)?.blur?.(); this.menu.shut(false); this.top = this.box.scrollTop; this.box.close(); this.back(); then?.(); }
  /** Goes to the paper, with a bar there that comes back to this place. */
  leave(then: () => void) { const { scene, plan } = this.how; this.close(then); tour({ page: "Plan", back: () => this.show(scene, plan), done: () => {} }); }
  private short(k: number) { const y = this.a.sheets[k]; return !k ? "the opening" : y?.title.replace(/\\[a-z]+|[\\{}$]/g, "").split(":")[0].trim() || y?.path || "elsewhere"; }
  private turn(v: View) { if (v === this.view) return; this.view = v; try { localStorage.setItem(KEY, v); } catch { /* private window */ } this.draw(); this.seek(); }

  // --- what is open, and what is chosen ---
  /** The section a place is in, or the file it stands for. */
  private index(at: number | null) { return at === null ? -1 : this.a.sheets.findIndex((q) => (q.kind === "tex" ? q.own.some((o) => o.from <= at && at < o.to) : q.at === at)); }
  private get open_() { return this.index(this.openAt); }
  private start(i: number) { const q = this.a.sheets[i]; return q.region ? this.x.doc.regions[q.region].from : q.kind === "tex" ? q.own[0].from : q.at; }
  private toggle(i: number) {
    const at = this.start(i), y = this.rows[i].getBoundingClientRect().top;
    this.openAt = this.open_ === i ? null : at; this.pick = null; this.trail = []; this.form = null; this.news = ""; this.draw();
    // Its title stays under the pointer, unless what it opened would be out of sight.
    this.box.scrollTop += this.rows[i].getBoundingClientRect().top - Math.min(y, this.openAt === null ? y : innerHeight * 0.4);
  }
  /** The part of the page that is chosen. */
  private chosen(): HTMLElement | null {
    const p = this.pick; if (!p) return null;
    if (p.what === "head") return this.list.querySelector(`h3[data-head="${this.x.doc.regions.findLastIndex((r) => r.from <= p.at)}"]`);
    const t = p.what === "thing" ? this.points.thingOf(p.at) : null, r = t ?? this.points.rowOf(p.at);
    return r && this.list.querySelector(t ? `[data-thing="${t.join(".")}"]` : `.pl-row[data-at="${r[0]}.${r[1]}"]`);
  }
  private choose(p: Chosen | null) { this.pick = p; this.said(); this.mark(); }
  private seek(type = false) { const n = this.chosen(); if (!n) return; n.scrollIntoView({ block: "center" }); (n.matches(".pl-row") ? n.querySelector<HTMLElement>(type ? "textarea" : ".pl-dot") : n.matches("h3") ? n.querySelector("button") : n)?.focus({ preventScroll: true }); }
  /** Goes to the other end of a link, and remembers where you were. */
  private visit(at: number) {
    this.trail.push({ open: this.openAt, pick: this.pick && { ...this.pick }, top: this.box.scrollTop });
    const i = this.index(at), t = this.points.thingOf(at), r = this.points.rowOf(at), n = this.x.doc.regions.findLastIndex((q) => q.from <= at);
    this.openAt = at; this.form = null; this.news = "";
    this.pick = t ? { what: "thing", at } : r ? { what: "row", at } : i >= 0 && n && n !== this.a.sheets[i].region ? { what: "head", at: this.x.doc.regions[n].from } : null;
    this.draw();
    if (this.pick) this.seek(); else if (i >= 0) { this.leaf(i)?.focus({ preventScroll: true }); this.rows[i].scrollIntoView({ block: "center" }); if (this.rows[i].offsetHeight > innerHeight * 0.6) this.box.scrollTop = this.rows[i].offsetTop + this.list.offsetTop - 100; }
  }
  private retrace() { const p = this.trail.pop(); if (!p) return; this.openAt = p.open; this.pick = p.pick; this.form = null; this.news = ""; this.draw(); this.box.scrollTop = p.top; const n = this.chosen() ?? this.leaf(this.open_); (n?.matches(".pl-row") ? n.querySelector<HTMLElement>(".pl-dot") : n)?.focus({ preventScroll: true }); }
  private shift(i: number, by: number) {
    const me = this.a.sheets[i]; let k = i + by;
    while (this.a.sheets[k]?.kind === "tex" && this.a.sheets[k].depth > me.depth) k += by;
    if (me.block && k > 0 && this.a.sheets[k]?.kind === "tex" && this.a.sheets[k].depth === me.depth) { this.still(() => this.x.move(i, { row: k, side: by > 0 ? "past" : "before" })); this.leaf(this.same(me))?.focus(); }
  }

  // --- drawing ---
  private read() { this.x = this.get!(); this.a = survey(this.x.text, this.x.doc, this.x.root, this.x.missing); }
  /** Which part each section is in: 0 for the opening. */
  private home(region: number) { const at = this.x.doc.regions[region].from; return region ? this.a.sheets.findIndex((q) => q.own.some((o) => o.from <= at && at < o.to)) : 0; }
  private total() {
    const { x, a } = this, l = this.points.left();
    this.sum.textContent = `${x.name}: ${[[some(x.words, "word"), some(new Set(a.sheets.filter((q) => q.kind !== "missing").map((q) => q.path)).size, "file")].filter(Boolean).join(" in "), l.toWrite ? `${l.toWrite} to write` : "", l.toMake ? `${l.toMake} to make` : ""].filter(Boolean).join(", ")}`;
  }
  private draw(focus?: string) {
    const now = document.activeElement as HTMLElement | null, on = focus ?? (this.box.contains(now) ? now!.dataset.f : undefined), keep = this.box.scrollTop;
    // Drawing again takes the cursor out of a box for a moment. That isn't leaving it, and by now its place may hold another point.
    if (now instanceof HTMLTextAreaElement && now.value === now.dataset.was) now.onblur = null;
    this.read(); this.points.load(); this.total();
    const x = this.x, { sheets, threads, cites } = this.a, open = this.open_, within = open >= 0 && sheets[open].kind === "tex";
    if (open < 0) this.openAt = null;
    this.box.dataset.lead = this.view; this.box.classList.toggle("has-open", within); this.box.classList.toggle("wide", innerWidth >= 1000);
    this.lead.classList.toggle("is-off", !within);
    for (const b of this.lead.children as Iterable<HTMLElement>) { const me = b.dataset.k === this.view; b.setAttribute("aria-checked", String(me)); b.tabIndex = me ? 0 : -1; }
    this.rows = sheets.map((_, i) => this.row(i, open));
    const kids: HTMLElement[] = [...this.rows];
    if (this.form?.what === "new") kids.splice(this.gapOf(this.form.at), 0, this.formFor(this.form));
    const more = button("act pl-sec-add", () => this.ask({ what: "new", at: this.last() }), "Add a section"); more.dataset.f = "new"; kids.splice(rowsOf(sheets) + (kids.length - this.rows.length), 0, more);
    this.list.replaceChildren(...kids, this.line); this.line.hidden = true;
    const esc = button("act", () => this.close(), "Close"), save = x.actions.map((q) => { const b = button("act", () => (q.stay ? q.run() : this.close(q.run)), q.name); if (q.hint) b.title = q.hint; return b; });
    esc.title = "Esc";
    const all = button("act", () => { const i = this.open_; this.toggle(i); this.leaf(i)?.focus({ preventScroll: true }); }, "All sections"); all.title = "Close this section"; all.hidden = open < 0;
    const bib = sheets.some((q) => q.kind === "bib"), count = (k: string) => (k === "Citation" ? (bib ? cites.length : 0) : threads.filter((t) => t.kind === k).length);
    const key = el("div", "m-key", el("span", "", "Show links to"), ...KINDS.filter(([k]) => count(k)).map(([k, name]) => {
      const n = count(k), tick = el("input"), g = s("svg", { width: 22, height: 10, "aria-hidden": "true" }), what = k === "Other" ? "other things" : name.toLowerCase(); g.append(s("path", { d: "M1 5h20", class: `thread k-${k}`, "stroke-width": 2 }));
      tick.type = "checkbox"; tick.checked = !this.off.has(k); tick.dataset.f = `k${k}`; tick.onchange = () => { if (!this.off.delete(k)) this.off.add(k); this.draw(`k${k}`); };
      const b = el("label", "", tick, what, g); b.title = `${n} line${n === 1 ? "" : "s"} joining one section to ${k === "Citation" ? "the reference list" : `${what} in another`}`; return b;
    }));
    key.setAttribute("role", "group"); key.setAttribute("aria-label", "Show links to"); key.hidden = key.children.length < 2;
    const inner = el("div", "map-body", this.art, this.list, this.side);
    this.drawTray();
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Plan"), this.sum), el("div", "map-do", all, this.lead, ...save, esc)), key, inner), this.tray);
    this.points.attach();
    this.box.scrollTop = keep; this.points.grow(); tightenRoots(this.list);
    this.said(); this.paint();
    const field = this.form && this.list.querySelector<HTMLElement>(".naming input");
    if (field) { field.focus({ preventScroll: true }); field.scrollIntoView({ block: "nearest" }); }
    else if (on) { const n = this.box.querySelector<HTMLElement>(`[data-f="${CSS.escape(on)}"]`); n?.focus({ preventScroll: !focus }); if (focus && n instanceof HTMLTextAreaElement) n.setSelectionRange(n.value.length, n.value.length); }
  }
  /** Draws the strip and the lines, from where everything has ended up on the page. */
  private paint() {
    const { doc } = this.x, { sheets, cites, things } = this.a, open = this.box.classList.contains("has-open") ? this.open_ : -1, narrow = innerWidth < 760;
    const span = this.span(), inside = (p: number) => !!span && span.from <= p && p < span.to, sheetOf = (p: number) => sheets.findIndex((q) => q.kind === "tex" && q.own.some((o) => o.from <= p && p < o.to));
    // With a section open, its own links are enough. Links that stay inside it show for what is chosen.
    const threads = (open < 0 ? this.a.threads : things.flatMap((t, k): Atlas["threads"] => t.uses.map((from) => ({ from, to: t.pos, a: sheetOf(from), b: t.sheet, kind: t.kind, thing: k })))).filter((t) => !this.off.has(t.kind) && t.a >= 0 && t.b >= 0 && (open < 0 || (t.a === t.b ? t.a === open && inside(t.from) !== inside(t.to) : t.a === open || t.b === open)));
    const any = threads.length || (!this.off.has("Citation") && cites.length), W = !any ? 8 : narrow ? 44 : Math.min(180, innerWidth * 0.14), STRIP = 10;
    this.box.style.setProperty("--art", `${W + 24}px`);
    const zero = this.list.getBoundingClientRect(), box = (n: Element) => { const r = n.getBoundingClientRect(); return { top: r.top - zero.top, h: r.height }; }, at = this.rows.map((r) => box(r.querySelector(".m-head")!)), H = Math.ceil(zero.height), right = W + 6;
    const art = this.art; art.replaceChildren(); this.ends = [];
    for (const [k, v] of Object.entries({ width: W + 24, height: H, viewBox: `0 0 ${W + 24} ${H}`, "aria-hidden": "true" })) art.setAttribute(k, String(v));
    const len = (y: Sheet) => y.own.reduce((n, o) => n + o.to - o.from, 0);
    const place = (sheet: number, pos: number): End => {
      const q = sheets[sheet], b = at[sheet];
      if (sheet === open) {
        const row = this.points.rowAt(pos); if (this.box.classList.contains("folded")) return { y: b.top + b.h / 2, n: this.rows[sheet] }; if (row) return { y: box(row).top + 21, n: row };
        const head = this.list.querySelector(`h3[data-head="${doc.regions.findLastIndex((r) => r.from <= pos)}"]`); return { y: head ? box(head).top + 16 : b.top + 18, n: head ?? this.rows[sheet] };
      }
      if (open >= 0) return { y: b.top + b.h / 2, n: this.rows[sheet] };
      let n = 0; for (const o of q.own) { if (pos < o.to) { n += Math.max(0, pos - o.from); break; } n += o.to - o.from; }
      return { y: b.top + 7 + Math.min(1, n / (len(q) || 1)) * (b.h - 17), n: this.rows[sheet] };
    };
    const arc = (one: End, two: End, kind: string, n: number, says: string, go: () => void) => {
      const d = Math.min(W - 6, 14 + Math.abs(two.y - one.y) * 0.4) * 1.3, x = right - 6, path = `M${x} ${one.y.toFixed(1)}C${(x - d).toFixed(1)} ${one.y.toFixed(1)} ${(x - d).toFixed(1)} ${two.y.toFixed(1)} ${x} ${two.y.toFixed(1)}`;
      const p = s("path", { d: path, class: `thread k-${kind}`, "stroke-width": Math.min(4.5, 1.1 + (n - 1) * 0.8) }), hit = s("path", { d: path, class: "t-hit" }), t = s("title", {});
      t.textContent = says; hit.append(t); hit.onclick = go; hit.onpointerenter = () => { this.art.classList.add("lit"); for (const e of this.ends) e.p.classList.toggle("on", e.p === p); this.tie([one.n, two.n]); }; hit.onpointerleave = () => this.mark();
      art.append(p, hit); this.ends.push({ p, a: one.n, b: two.n });
    };
    // Several mentions of one thing from one place make one thicker line.
    const bundles = new Map<string, { from: number; n: number; t: Atlas["threads"][number] }>();
    for (const t of threads) { const k = open < 0 ? `${t.a}|${t.to}` : `${t.a === open ? this.points.rowOf(t.from)?.join(".") ?? t.from : `s${t.a}`}|${t.b === open ? t.to : `s${t.b}`}|${t.kind}`, b = bundles.get(k); if (b) { b.n++; b.from += t.from; } else bundles.set(k, { from: t.from, n: 1, t }); }
    for (const { from, n, t } of bundles.values()) {
      const one = place(t.a, open < 0 ? from / n : t.from), two = place(t.b, t.to), name = t.thing >= 0 ? things[t.thing].name : "it", far = t.a === open && t.b !== open;
      if (Math.abs(one.y - two.y) > 2) arc(one, two, t.kind, n, `${this.cap(t.a)} refers to ${name}${t.a === t.b ? "" : ` in ${this.short(t.b)}`}. Click to go to ${far ? name : "the mention"}`, () => this.visit(far ? t.to : t.from));
    }
    const bib = sheets.findIndex((q) => q.kind === "bib");
    if (bib >= 0 && !this.off.has("Citation")) { const n = new Map<number, number>(); for (const c of cites) if (open < 0 || c.sheet === open) n.set(c.sheet, (n.get(c.sheet) ?? 0) + 1); for (const [k, c] of n) arc({ y: at[k].top + at[k].h / 2, n: this.rows[k] }, { y: at[bib].top + at[bib].h / 2, n: this.rows[bib] }, "Citation", 1 + c / 8, `${this.cap(k)} has ${some(c, "citation")}`, () => this.toggle(k)); }
    sheets.forEach((q, i) => {
      const b = i === open ? box(this.rows[i]) : at[i];
      art.append(s("rect", { x: right, y: b.top + 1, width: STRIP, height: Math.max(4, b.h - 4), rx: 3, class: `strip ${q.kind}${i === open ? " on" : ""}` }));
      if (q.kind === "tex" && (open < 0 || i === open)) doc.regions.forEach((r, n) => { if (n && n !== q.region && q.own.some((o) => o.from <= r.from && r.from < o.to)) art.append(s("path", { d: `M${right} ${place(i, r.from).y.toFixed(1)}h${r.level > 2 ? STRIP / 2 : STRIP}`, class: "notch" })); });
    });
    this.mark();
  }
  private cap(k: number) { const t = this.short(k); return t[0].toUpperCase() + t.slice(1); }
  /** What can be done to a section, in a menu, so that the page itself stays clear. */
  private edits(region: number, i: number, top: boolean): HTMLElement | null {
    const { x } = this, q = this.a.sheets[i], so = x.sections, items: Pick[] = [], title = region ? so.title(region) : "";
    if (!top || this.open_ !== i) items.push(["Open in paper", () => this.leave(() => (top ? x.go(q) : x.goAt(this.inHead(region))))]);
    if (region) {
      items.push(["Rename", () => this.ask({ what: "title", region })], [so.aim(region) ? "Change its aim" : "Write its aim", () => this.ask({ what: "aim", region })]);
      if (so.canHold(region)) items.push(["Add a section inside it", () => this.ask({ what: "inside", region })]);
      if (!top) items.push(["Move up", () => this.still(() => so.shift(region, -1))], ["Move down", () => this.still(() => so.shift(region, 1))]);
      else if (q.block) items.push(["Move up", () => this.shift(i, -1)], ["Move down", () => this.shift(i, 1)]);
    }
    if (top && q.part && x.files === true) items.push(["Move to its own file", () => x.split(i)]);
    if (top && q.block && !q.part) items.push(["Remove from paper", () => x.takeOut(i)]);
    else if (region && so.canDrop(region) && !this.points.left(x.doc.regions.flatMap((r, n) => (r.path.includes(region) ? [n] : []))).made) items.push(["Delete section", () => so.drop(region)]);
    if (!items.length) return null;
    const b = button("act m-edit", () => this.menu.show(b, "Change this section", items), "Edit"); b.setAttribute("aria-haspopup", "menu"); b.setAttribute("aria-label", `Edit ${title || this.short(i)}`); b.dataset.f = `e${region || `s${i}`}`;
    return b;
  }
  /** Just inside a heading's braces. */
  private inHead(region: number) { const at = this.x.doc.regions[region].from; return at + /^\\\w+\*?\{?/.exec(this.x.text.slice(at))![0].length; }
  private row(i: number, open: number): HTMLElement {
    const x = this.x, q = this.a.sheets[i], doc = x.doc, on = i === open, wrong = this.a.issues.filter((w) => w.sheet === i).length, mine = q.kind === "tex" ? this.points.parts.flatMap((p, k) => (this.home(p.region) === i ? [{ p, k }] : [])) : [], l = this.points.left(mine.map(({ p }) => p.region)), aim = q.region ? x.sections.aim(q.region) : "";
    const facts = q.kind === "bib" ? [some(q.works, "work"), `${doc.cited.filter((k) => doc.bib.get(k)?.entry).length} cited`] : q.kind === "tex" ? [some(q.words, "word") || "Nothing written", some(q.figures, "figure"), some(q.tables, "table")] : [];
    const todo = [...(l.toWrite ? [el("span", "to-do", `${l.toWrite} to write`)] : []), ...(l.toMake ? [el("span", "to-do", `${l.toMake} to make`)] : [])], fix = wrong ? [el("span", "wrong", `${wrong} to check`)] : [], state = !q.part && x.edited.has(q.path) ? [el("span", "edited", x.fresh.has(q.path) ? "New" : "Edited")] : [];
    const ties = open >= 0 && !on ? this.a.threads.filter((t) => !this.off.has(t.kind) && ((t.a === i && t.b === open) || (t.b === i && t.a === open))).length : 0;
    // With one open, the others say only their names, and whether they are linked to it.
    const file = el("span", "file", ...(open >= 0 && !on ? (ties ? [el("span", "m-tie", some(ties, "link"))] : []) : [...facts.filter(Boolean).map((f) => el("span", "", f)), ...todo, ...state, ...fix, ...(this.a.sheets.some((y, k) => k && y.kind === "tex" && !y.part) || q.kind !== "tex" ? [el("span", q.part ? "in" : "path", q.part ? `in ${q.path.split("/").pop()}` : q.path)] : [])]));
    const b = button(`leaf ${q.kind}`, () => this.toggle(i), el("span", "n", q.num), el("span", "words", el("span", "ttl", i === 0 ? "Title and abstract" : q.title ? richText(q.title, doc) : q.path.split("/").pop()!), ...(file.childNodes.length ? [file] : []), ...(open < 0 && aim ? [el("span", "sub", richText(aim, doc))] : [])));
    b.setAttribute("aria-expanded", String(on)); b.title = on ? "Close" : q.kind === "tex" ? "Show its paragraphs" : "Show what it is linked to";
    if (this.a.sheets.findLastIndex((s, k) => s.path === x.now && (!k || s.region <= x.region)) === i) b.setAttribute("aria-current", "location");
    if (q.block) b.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    b.dataset.f = `s${i}`;
    const row = el("div", `m-row${on ? " is-open" : ""}${ties ? " is-tied" : ""}`), head = el("div", "m-head pl-sec-h", b); head.dataset.head = String(q.region); row.dataset.i = String(i);
    row.style.paddingLeft = `${q.depth * 28}px`; row.append(head);
    if (q.block) { const g = button("m-grip", () => {}); g.tabIndex = -1; g.title = "Drag to move this section"; g.setAttribute("aria-label", `Move ${this.short(i)}`); g.onpointerdown = (e) => this.drag(e, { kind: "row", i }, this.short(i)); head.append(g); }
    if (q.kind === "missing" && x.files === true && /\.tex$/i.test(q.path)) head.append(el("span", "row-do on", button("act", () => x.supply(q.path), "Create it")));
    else { const e = this.edits(q.region, i, true), out = on && (q.kind === "tex" || q.kind === "bib") ? outTo(() => this.leave(() => x.go(q))) : null; if (e || out) head.append(el("span", `row-do${on ? " on" : ""}`, ...(out ? [out] : []), ...(e ? [e] : []))); }
    if (q.kind === "tex" && i < rowsOf(this.a.sheets)) { const p = button("m-plus", () => this.ask({ what: "new", at: { row: i, side: "after" } }), icon(PLUS)); p.title = "New section here"; p.setAttribute("aria-label", `New section after ${this.short(i)}`); p.tabIndex = -1; row.append(p); }
    if (this.form && this.form.what !== "new" && this.form.region && this.form.region === q.region) row.append(this.formFor(this.form));
    if (!on || q.kind !== "tex") return row;
    const body = el("div", "m-body");
    for (const { p, k } of mine) {
      const own = p.region === q.region || (!i && !p.region), said = el("div", `pl-sec${own ? "" : " inside"}`); said.dataset.i = String(k);
      if (!own) {
        const go = button("pl-go", () => this.choose({ what: "head", at: doc.regions[p.region].from }), el("span", "pl-n", p.mark), el("span", "", richText(p.title, doc))), h3 = el("h3", `pl-h pl-sec-h lv${p.level}`, go), e = this.edits(p.region, i, false);
        go.title = "Show what it is linked to"; go.dataset.f = `r${p.region}`; h3.dataset.head = String(p.region); if (e) h3.append(el("span", "row-do", e)); said.append(h3);
        if (this.form && this.form.what !== "new" && this.form.region === p.region) said.append(this.formFor(this.form));
      } else if (!q.region && p.title && i) said.append(el("h3", "pl-h", p.title));
      if (p.aim) said.append(p.region ? (() => { const a = button("pl-aim", () => this.ask({ what: "aim", region: p.region }), richText(p.aim, doc)); a.title = "Change this aim"; return a; })() : el("p", "pl-aim", richText(p.aim, doc)));
      said.append(...this.points.section(k)); body.append(said);
    }
    row.append(body);
    return row;
  }

  // --- what it is linked to ---
  /** The words that are chosen, or the open section. */
  private span(): Span | null {
    const p = this.pick, d = this.x.doc; if (!p) return null;
    if (p.what === "head") { const n = d.regions.findLastIndex((r) => r.from <= p.at), r = d.regions[n]; return { from: r.from, to: d.regions.find((z, k) => k > n && z.level <= r.level)?.from ?? d.bodyTo }; }
    const t = p.what === "thing" ? this.points.thingOf(p.at) : null; if (t) return this.points.parts[t[0]].rows[t[1]].things[t[2]];
    const r = this.points.rowOf(p.at); return r && this.points.parts[r[0]].rows[r[1]];
  }
  private tie(list: (Element | null)[]) { this.rows.forEach((r) => r.classList.toggle("tied", list.includes(r))); }
  /** The lines of what the pointer is on stand out, or else of what is chosen. */
  private mark(under: Element | null = null) {
    const me = this.chosen(), mine = (n: Element | null) => !!n && this.ends.some((e) => e.a === n || e.b === n), row = me?.closest(".pl-row") ?? me, on = mine(under) && !under!.matches(".is-open") ? under : mine(row) ? row : null;
    this.art.classList.toggle("lit", !!on);
    for (const e of this.ends) e.p.classList.toggle("on", !!on && (e.a === on || e.b === on));
    this.tie(on ? this.ends.filter((e) => e.a === on || e.b === on).map((e) => (e.a === on ? e.b : e.a)) : []);
    this.list.querySelectorAll(".is-on").forEach((n) => n.classList.remove("is-on")); me?.classList.add("is-on");
  }
  /** Something to follow: it opens in the Plan, wherever it is. */
  private jump(pos: number, ...x: (Node | string)[]) { return button("t-row", () => this.visit(pos), ...x); }
  /** The same problem in several places is said once. */
  private problems(list: Atlas["issues"], out: boolean): HTMLElement[] {
    const by = new Map<string, Atlas["issues"]>();
    for (const w of list) by.set(w.text, [...(by.get(w.text) ?? []), w]);
    return [...by].map(([text, all]) => { const what = el("span", "", text, ...(out ? [] : [el("span", "p-hint", ` in ${this.tally(all.map((w) => w.sheet))}`)])); return out && this.pick ? el("p", "t-wrong", what) : this.jump(all[0].at, what); });
  }
  private tally(v: number[]) { const n = new Map<number, number>(); for (const k of v) n.set(k, (n.get(k) ?? 0) + 1); return [...n].sort((a, b) => a[0] - b[0]).map(([k, c]) => `${this.short(k)}${c > 1 ? ` ×${c}` : ""}`).join(", "); }
  /** Fills the side with what is chosen, the open section, or the whole paper. */
  private said() {
    const open = this.open_, p = this.pick, back = this.trail.at(-1), nodes: Node[] = [];
    if (back) { const i = this.index(back.open); nodes.push(button("act t-back", () => this.retrace(), i < 0 ? "Back to all sections" : `Back to ${this.short(i)}`)); }
    if (open < 0) nodes.push(...this.whole());
    else {
      const q = this.a.sheets[open], t = p?.what === "thing" ? this.points.thingOf(p.at) : null, r = p && p.what !== "head" ? t ?? this.points.rowOf(p.at) : null, about = t ? this.points.aboutThing(...t) : r ? this.points.aboutRow(r[0], r[1]) : null;
      if (about) nodes.push(...about.nodes, ...this.links([about.span], open));
      else if (p?.what === "head" && this.span()) { const n = this.x.doc.regions.findLastIndex((z) => z.from <= p.at); nodes.push(el("h2", "t-head", richText(this.x.doc.regions[n].title, this.x.doc)), el("div", "t-do", outTo(() => this.leave(() => this.x.goAt(this.inHead(n))))), ...this.links([this.span()!], open)); }
      else if (q.kind === "missing") nodes.push(el("p", "quiet", `The paper asks for ${q.path}, but it isn’t in the folder.`));
      else if (q.kind === "bib") nodes.push(el("p", "quiet", `Cited ${this.a.cites.length} times: ${this.tally(this.a.cites.map((c) => c.sheet)) || "nowhere"}.`));
      else if (q.kind === "tex") nodes.push(el("p", "quiet t-hint", "Click a paragraph to write its point, or to see what it refers to."), ...this.links(q.own, open));
    }
    this.side.replaceChildren(...nodes);
    // Where there is no room at the side, it opens under what was chosen.
    if (!this.box.classList.contains("wide")) { const n = this.chosen(), at = n?.closest(".pl-row") ?? n; if (at) at.after(this.side); else if (open >= 0) this.rows[open].querySelector(".m-head")!.after(this.side); else this.box.querySelector(".map-body")?.append(this.side); }
  }
  private whole(): Node[] {
    const { issues, threads } = this.a, pull = new Map<number, number>();
    for (const t of threads) if (t.thing >= 0) pull.set(t.thing, (pull.get(t.thing) ?? 0) + 1);
    const most = [...pull].sort((a, b) => b[1] - a[1]).filter(([, n]) => n > 1).slice(0, 3);
    return [
      el("p", "quiet t-hint", "Click a section to see its paragraphs and what they are linked to."),
      ...(issues.length ? [el("h3", "", some(issues.length, "thing to check", "things to check")), el("div", "t-list", ...this.problems(issues, false))] : threads.length ? [el("h3", "", "Nothing to check"), el("p", "quiet", "Every cross-reference has a target, and every figure and table is mentioned.")] : []),
      ...(most.length ? [el("h3", "", "Referred to most"), el("div", "t-list", ...most.map(([k, n]) => this.thing(k, `from ${n} places`)))] : []),
      ...(threads.length ? [] : [el("p", "quiet", "Cross-references between sections appear here as lines. Type /ref in the text to add one.")]),
    ];
  }
  private thing(k: number, note: string): HTMLElement {
    const t = this.a.things[k];
    return this.jump(t.pos, el("span", `dot k-${t.kind}${t.uses.length ? "" : " none"}`), el("span", "", el("b", "", t.name), ...(t.maths || t.kind === "Other" ? [] : [" ", el("span", "t-cap", richText(t.text, this.x.doc))]), el("span", "p-hint t-note", note)));
  }
  /** What some words refer to, and what refers to them. */
  private links(spans: Span[], open: number): Node[] {
    const { things, cites, issues, sheets } = this.a, has = (p: number) => spans.some((o) => o.from <= p && p < o.to), mine = issues.filter((w) => has(w.at));
    const out = things.flatMap((t, k) => { const n = has(t.pos) ? 0 : t.uses.filter(has).length; return n ? [{ k, n }] : []; });
    // One line for each section that mentions one thing here.
    const into = new Map<string, { k: number; sheet: number; at: number; n: number }>();
    things.forEach((t, k) => { if (has(t.pos)) for (const u of t.uses) if (!has(u)) { const sheet = sheets.findIndex((q) => q.own.some((o) => o.from <= u && u < o.to)), id = `${k}|${sheet}`, was = into.get(id); if (was) was.n++; else into.set(id, { k, sheet, at: u, n: 1 }); } });
    const c = cites.filter((z) => has(z.at)).length, times = (n: number) => (n > 1 ? ` ×${n}` : "");
    return [
      ...(out.length ? [el("h3", "", "Refers to"), el("div", "t-list", ...out.map(({ k, n }) => this.thing(k, `${things[k].sheet === open ? "in this section" : `in ${this.short(things[k].sheet)}`}${times(n)}`)))] : []),
      ...(into.size ? [el("h3", "", "Referred to from"), el("div", "t-list", ...[...into.values()].sort((a, b) => a.at - b.at).map((z) => this.jump(z.at, el("span", "", el("b", "", z.sheet === open ? "This section" : this.cap(z.sheet)), el("span", "p-hint t-note", this.pick?.what === "thing" ? this.words(z.at) : `mentions ${things[z.k].name}${times(z.n)}`)))))] : []),
      ...(mine.length ? [el("h3", "", "To check"), el("div", "t-list", ...this.problems(mine, true))] : []),
      ...(!out.length && !into.size && !mine.length ? [el("p", "quiet", "No cross-references here.")] : []), ...(c ? [el("p", "quiet", `${some(c, "citation")}.`)] : []),
    ];
  }

  /** What the paragraph at a place says: its point, or how it begins. */
  private words(at: number) { const r = this.points.rowOf(at), y = r && this.points.parts[r[0]].rows[r[1]]; return y ? y.note?.text || `“${richText(y.said, this.x.doc).textContent!.trim().split(/\s+/).slice(0, 9).join(" ")}…”` : "in its text"; }

  // --- adding and arranging ---
  /** The row a spot comes before, counting from the top. */
  private gapOf({ row, side }: Spot): number { if (side !== "past") return side === "before" ? row : row + 1; let k = row + 1; while (this.a.sheets[k]?.kind === "tex" && this.a.sheets[k].depth > this.a.sheets[row].depth) k++; return k; }
  private last(): Spot { const n = rowsOf(this.a.sheets); let k = n - 1; while (k > 0 && this.a.sheets[k].depth) k--; return { row: k, side: k ? "past" : "after" }; }
  private spotAt(yy: number): Spot | null {
    const n = rowsOf(this.a.sheets);
    for (let i = 0; i < n; i++) { const r = this.rows[i].getBoundingClientRect(); if (yy < r.top && !i) return { row: 0, side: "after" }; if (yy < r.bottom) return i && yy < (r.top + r.bottom) / 2 ? { row: i, side: "before" } : { row: i, side: "after" }; }
    return this.last();
  }
  private point(at: Spot | null) {
    this.line.hidden = !at;
    if (!at) return;
    const g = this.gapOf(at), r = this.rows[g], z = this.rows[g - 1], box = this.list.getBoundingClientRect(), kid = this.a.sheets[at.row + 1]?.depth > this.a.sheets[at.row].depth && at.side === "after" && at.row > 0;
    this.line.style.top = `${(r ? r.getBoundingClientRect().top : z.getBoundingClientRect().bottom) - box.top - 3}px`; this.line.style.left = `${(this.a.sheets[at.row].depth + (kid ? 1 : 0)) * 28}px`;
  }
  private drag(e: PointerEvent, load: Load, label: string) {
    if (e.button) return;
    e.preventDefault();
    // The open section folds while something is carried, so that every place to drop it is near.
    const held = load.kind === "row" ? this.rows[load.i] : null, fold = (on: boolean) => { const at = held?.getBoundingClientRect().top ?? 0; this.box.classList.toggle("folded", on); if (held?.isConnected) this.box.scrollTop += held.getBoundingClientRect().top - at; };
    const ghost = el("div", "carried", label), x0 = e.clientX, y0 = e.clientY;
    let at: Spot | null = null, moved = false, bin = false, y = y0;
    const place = () => { at = bin ? null : this.spotAt(y); this.point(at); };
    // Near an edge, the map scrolls to meet it.
    const roll = setInterval(() => { if (!moved || bin) return; const by = y < 70 ? -14 : y > innerHeight - 120 ? 14 : 0; if (by) { this.box.scrollTop += by; place(); } }, 30);
    const move = (m: PointerEvent) => {
      y = m.clientY;
      if (!moved && Math.hypot(m.clientX - x0, y - y0) < 5) return;
      if (!moved) { moved = true; fold(true); this.tray.classList.toggle("ready", load.kind === "row" && !this.a.sheets[load.i].part && !!this.a.sheets[load.i].block); this.tray.hidden = this.tray.hidden && !this.tray.classList.contains("ready"); this.box.append(ghost); this.box.classList.add("dragging"); if (load.kind === "row") this.rows[load.i].classList.add("held"); }
      ghost.style.transform = `translate(${m.clientX + 12}px, ${y + 10}px)`;
      bin = this.tray.classList.contains("ready") && y > this.tray.getBoundingClientRect().top;
      this.tray.classList.toggle("over", bin);
      place();
    };
    const stop = () => { clearInterval(roll); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", stop); removeEventListener("keydown", esc, true); ghost.remove(); if (moved) fold(false); this.box.classList.remove("dragging"); this.tray.classList.remove("over", "ready"); this.drawTray(); this.point(null); if (load.kind === "row") this.rows[load.i]?.classList.remove("held"); };
    const up = () => {
      stop();
      const spot = at ?? this.last();
      if (load.kind === "row") { if (bin) this.still(() => this.x.takeOut(load.i)); else if (moved && at) { const spot = at, me = this.a.sheets[load.i]; this.still(() => this.x.move(load.i, spot)); this.rows[this.same(me)]?.querySelector(".m-head")!.scrollIntoView({ block: "nearest" }); } }
      else this.x.link(load.path, spot);
    };
    const esc = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); stop(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", stop); addEventListener("keydown", esc, true);
  }
  private ask(f: Form) { if (f.what !== "new") { const i = this.home(f.region); if (this.a.sheets[i].region !== f.region && this.open_ !== i) this.openAt = this.start(i); } this.form = f; this.draw(); }
  private unform() { const f = this.form; this.form = null; this.draw(f && f.what !== "new" ? `e${f.region}` : undefined); }
  private formFor(f: Form): HTMLElement {
    const x = this.x, title = el("input"), bad = el("p", "quiet bad"), so = x.sections;
    title.type = "text"; title.autocomplete = "off";
    let extra: HTMLElement[] = [], done: () => void;
    if (f.what === "new") {
      const file = el("input"), own = el("input"), can = x.files === true;
      title.placeholder = "Name this section"; title.setAttribute("aria-label", "Section title"); file.type = "text"; file.setAttribute("aria-label", "File name"); file.className = "path"; file.spellcheck = false;
      own.type = "checkbox"; own.checked = can && this.a.sheets.some((q, k) => k > 0 && q.kind === "tex" && !q.part); own.disabled = !can;
      let typed = false;
      const sync = () => { if (!typed) file.value = title.value.trim() ? x.suggest(title.value) : ""; file.hidden = !own.checked; };
      title.oninput = sync; file.oninput = () => { typed = true; }; own.onchange = sync; sync();
      extra = [el("div", "n-file", el("label", "", own, "In its own file"), file)];
      done = () => { if (!title.value.trim()) { title.focus(); return; } const no = x.create(title.value.trim(), own.checked ? file.value : null, f.at); if (no) bad.textContent = no; };
    } else {
      const name = so.title(f.region), was = f.what === "title" ? name : f.what === "aim" ? so.aim(f.region) : "";
      title.value = was; title.placeholder = f.what === "aim" ? "For example, show how large the error is" : f.what === "inside" ? "Name this section" : "Section title"; title.setAttribute("aria-label", { title: "Section title", aim: `Aim of ${name}`, inside: `Title of a new section inside ${name}` }[f.what]);
      done = () => { const t = title.value.trim(); if (!t && f.what !== "aim") { title.focus(); return; } this.form = null; if (t === was) { this.unform(); this.draw(`e${f.region}`); return; } if (f.what === "title") so.rename(f.region, t); else if (f.what === "aim") so.setAim(f.region, t); else { so.addInside(f.region, t); return; } this.draw(`e${f.region}`); };
      setTimeout(() => { if (title.isConnected && was) title.select(); });
    }
    const box = el("div", `naming is-${f.what}`, title, ...extra, el("div", "n-do", button("act r-go", done, f.what === "title" ? "Rename" : f.what === "aim" ? "Save aim" : "Add section"), button("act", () => this.unform(), "Cancel"), bad));
    if (f.what === "new") box.style.marginLeft = `${this.a.sheets[f.at.row].depth * 28}px`;
    box.onkeydown = (e) => { if (e.key === "Enter" && (e.target as Element).matches("input:not([type=checkbox])")) { e.preventDefault(); done(); } };
    return box;
  }
  /** After a section is added, puts you on it, or on its first point. */
  added(region: number) {
    this.form = null; this.draw();
    if (region < 1) return;
    this.openAt = this.x.doc.regions[region].from; this.pick = null; this.trail = []; this.draw(); this.points.begin(region);
  }
  private drawTray() {
    const x = this.x, chip = (label: Node[], load: Load, name: string, title: string) => { const b = button("chip", () => {}, ...label); b.title = title; b.onpointerdown = (e) => this.drag(e, load, name); b.onkeydown = (e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (load.kind === "file") x.link(load.path, this.last()); }; return b; };
    const news = el("span", "news", this.news, ...(this.news && this.canUndo ? [" ", button("act", () => this.still(() => x.undo()), "Undo")] : []));
    news.setAttribute("role", "status");
    const fix = x.files !== true && x.files ? [button("act", () => this.close((x.files as { run(): void }).run), x.files.name)] : [];
    const spare = this.box.classList.contains("has-open") ? [] : x.loose;
    this.tray.hidden = !this.news && !spare.length && !fix.length; this.tray.replaceChildren(el("div", "tray-in", ...(spare.length ? [el("span", "lead", "Not in the paper")] : []), ...spare.map((p) => chip([el("span", "path", p)], { kind: "file", path: p }, p, "In the folder, but not in the paper. Drag it to where it goes.")), ...fix, news, el("span", "bin", "Drop here to remove it from the paper. The file stays in the folder.")));
  }
}
