/**
 * The paper, drawn as the parts it is made of.
 *
 * The strip is the whole paper to scale, cut where each part begins. The lines
 * beside it join a cross-reference to the thing it points at. Parts can be
 * dragged into another order, and new or unused files dragged in.
 */
import { rowsOf, type Spot } from "./arrange";
import type { Doc } from "./parse";
import { el, richText } from "./render";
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
}
type Load = { kind: "row"; i: number } | { kind: "new" } | { kind: "file"; path: string };

export class PaperMap {
  private box = el("dialog", "map");
  private get: (() => Scene) | null = null;
  private x!: Scene;
  private a!: Atlas;
  /** Kinds of link not drawn. Citations are many, so they wait to be asked for. */
  private off = new Set<string>(["Citation"]);
  private lit: number | null = null;
  /** Where a new section is being named. */
  private naming: Spot | null = null;
  private news = "";
  private canUndo = false;
  private rows: HTMLElement[] = [];
  private list = el("div", "leaves");
  private art!: SVGSVGElement;
  private side = el("aside", "tell");
  private line = el("div", "m-drop");
  private tray = el("div", "tray");

  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Structure of this paper"); this.side.setAttribute("aria-live", "polite");
    this.box.addEventListener("cancel", (e) => { if (this.naming) { e.preventDefault(); this.naming = null; this.draw(); } else setTimeout(this.back); });
    this.box.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !(e.target as Element).matches("input")) { e.preventDefault(); this.x.undo(); return; }
      const i = this.rows.findIndex((r) => r.querySelector(".leaf") === e.target), by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (i < 0 || !by) return;
      e.preventDefault();
      if (!e.altKey) { this.leaf(i + by)?.focus(); return; }
      const me = this.a.sheets[i];
      let k = i + by;
      while (this.a.sheets[k]?.kind === "tex" && this.a.sheets[k].depth > me.depth) k += by;
      if (me.block && k > 0 && this.a.sheets[k]?.kind === "tex" && this.a.sheets[k].depth === me.depth) { this.x.move(i, { row: k, side: by > 0 ? "past" : "before" }); this.follow(me); }
    });
    // Files dragged in from the desktop.
    this.box.addEventListener("dragover", (e) => { e.preventDefault(); this.point(this.spotAt(e.clientY)); });
    this.box.addEventListener("dragleave", (e) => { if (!this.box.contains(e.relatedTarget as Node | null)) this.point(null); });
    this.box.addEventListener("drop", (e) => { e.preventDefault(); const at = this.spotAt(e.clientY), f = [...(e.dataTransfer?.files ?? [])]; this.point(null); if (f.length && at) this.x.drop(f, at); });
    let last = innerWidth + innerHeight;
    addEventListener("resize", () => { if (this.box.open && last !== innerWidth + innerHeight) { last = innerWidth + innerHeight; this.draw(); } });
  }
  get open() { return this.box.open; }
  show(get: () => Scene) {
    if (this.box.open) return;
    this.get = get; this.lit = null; this.naming = null; this.news = "";
    this.box.showModal();
    this.draw();
    const i = Math.max(0, this.rows.findIndex((r) => r.querySelector("[aria-current]")));
    this.leaf(i)?.focus({ preventScroll: true }); this.rows[i]?.scrollIntoView({ block: "nearest" });
  }
  /** Draws it again after a change, with a word about what happened. */
  again(news = "", undo = false) { if (this.box.open) { this.news = news; this.canUndo = undo; this.lit = null; this.draw(); } }
  private leaf(i: number) { return this.rows[i]?.querySelector<HTMLElement>(".leaf"); }
  private follow(me: Sheet) { const i = this.a.sheets.findIndex((y) => y.path === me.path && y.title === me.title && y.part === me.part); this.leaf(i)?.focus(); }
  private close(then?: () => void) { this.box.close(); this.back(); then?.(); }
  private short(k: number) { const y = this.a.sheets[k]; return !k ? "the opening" : y?.title.replace(/\\[a-z]+|[\\{}$]/g, "").split(":")[0].trim() || y?.path || "elsewhere"; }

  // --- drawing ---
  private draw() {
    const x = (this.x = this.get!()), a = (this.a = survey(x.text, x.doc, x.root, x.missing)), { sheets, threads, cites } = a, doc = x.doc;
    const body = sheets.filter((y) => y.kind === "tex"), wide = innerWidth >= 1000, narrow = innerWidth < 760, W = narrow ? 74 : Math.min(230, innerWidth * 0.18), STRIP = narrow ? 10 : 16, least = 56, GAP = 3;
    const len = (y: Sheet) => y.own.reduce((n, o) => n + o.to - o.from, 0), total = body.reduce((n, y) => n + len(y), 0) || 1;
    // To scale, but never too thin to read, and in one window when it fits.
    const room = Math.max(420, innerHeight - 300 - (sheets.length - body.length) * least), free = Math.max(120, room - body.length * least);
    const tall = sheets.map((y) => (y.kind === "tex" ? least + (free * len(y)) / total : least)), top: number[] = [], slot = this.naming ? this.gapOf(this.naming) : -1, FORM = 154;
    let H = 0;
    sheets.forEach((_, i) => { if (i === slot) H += FORM; top[i] = H; H += tall[i]; });
    if (slot === sheets.length) H += FORM;
    const y = (sheet: number, at: number) => { const q = sheets[sheet]; let n = 0; for (const o of q.own) { if (at < o.to) { n += Math.max(0, at - o.from); break; } n += o.to - o.from; } return top[sheet] + 5 + Math.min(1, n / (len(q) || 1)) * (tall[sheet] - GAP - 10); };
    const right = W + 6, art = (this.art = s("svg", { width: W + 30, height: H, viewBox: `0 0 ${W + 30} ${H}`, "aria-hidden": "true" }));
    const arc = (y1: number, y2: number, kind: string, n: number, from: number, to: number) => { const d = Math.min(W - 6, 14 + Math.abs(y2 - y1) * 0.42) * 1.3; art.append(s("path", { d: `M${right - 6} ${y1.toFixed(1)}C${(right - 6 - d).toFixed(1)} ${y1.toFixed(1)} ${(right - 6 - d).toFixed(1)} ${y2.toFixed(1)} ${right - 6} ${y2.toFixed(1)}`, class: `thread k-${kind}`, "stroke-width": Math.min(4.5, 1.1 + (n - 1) * 0.8), "data-a": from, "data-b": to })); };
    // Several mentions of one thing from one part make one thicker line.
    const bundles = new Map<string, { from: number; n: number; t: Atlas["threads"][number] }>();
    for (const t of threads) { const k = `${t.a}|${t.to}`, b = bundles.get(k); if (b) { b.n++; b.from += t.from; } else bundles.set(k, { from: t.from, n: 1, t }); }
    for (const { from, n, t } of bundles.values()) if (!this.off.has(t.kind)) arc(y(t.a, from / n), y(t.b, t.to), t.kind, n, t.a, t.b);
    const bib = sheets.findIndex((q) => q.kind === "bib");
    if (bib >= 0 && !this.off.has("Citation")) { const n = new Map<number, number>(); for (const c of cites) n.set(c.sheet, (n.get(c.sheet) ?? 0) + 1); for (const [k, c] of n) arc(top[k] + tall[k] / 2, top[bib] + tall[bib] / 2, "Citation", 1 + c / 8, k, bib); }
    sheets.forEach((q, i) => {
      art.append(s("rect", { x: right, y: top[i], width: STRIP, height: Math.max(4, tall[i] - GAP), rx: 3, class: `strip ${q.kind}`, "data-i": i }));
      if (q.kind === "tex") doc.regions.forEach((r, n) => { if (n && n !== q.region && q.own.some((o) => o.from <= r.from && r.from < o.to)) art.append(s("path", { d: `M${right} ${y(i, r.from).toFixed(1)}h${r.level > 2 ? STRIP / 2 : STRIP}`, class: "notch" })); });
    });
    // Filled if the paper mentions it, hollow if it never does.
    for (const t of a.things) if (t.sheet >= 0 && (t.kind === "Figure" || t.kind === "Table")) art.append(s("rect", { x: right + STRIP / 2 - (t.kind === "Figure" ? 3.5 : 5), y: (y(t.sheet, t.pos) - (t.kind === "Figure" ? 3.5 : 2)).toFixed(1), width: t.kind === "Figure" ? 7 : 10, height: t.kind === "Figure" ? 7 : 4, rx: 1, class: `pip k-${t.kind}${t.uses.length ? "" : " none"}` }));

    this.rows = sheets.map((_, i) => this.row(i, tall[i]));
    const kids: HTMLElement[] = [...this.rows];
    if (this.naming) kids.splice(slot, 0, this.form(this.naming, FORM));
    this.list.replaceChildren(...kids, this.line); this.line.hidden = true;
    const esc = button("act", () => this.close(), "Close");
    esc.title = "Esc";
    const run = x.actions.map((q) => { const b = button("act", () => (q.stay ? q.run() : this.close(q.run)), q.name); if (q.hint) b.title = q.hint; return b; });
    const sum = [some(x.words, "word"), some(new Set(sheets.filter((q) => q.kind !== "missing").map((q) => q.path)).size, "file")].filter(Boolean).join(" in ");
    const count = (k: string) => (k === "Citation" ? (bib >= 0 ? cites.length : 0) : threads.filter((t) => t.kind === k).length);
    const key = el("div", "m-key", ...KINDS.filter(([k]) => count(k)).map(([k, many]) => { const n = count(k), b = button("", () => { if (!this.off.delete(k)) this.off.add(k); this.draw(); this.box.querySelector<HTMLElement>(`.m-key [data-k="${k}"]`)?.focus(); }, (() => { const g = s("svg", { width: 22, height: 10, "aria-hidden": "true" }); g.append(s("path", { d: "M1 5h20", class: `thread k-${k}`, "stroke-width": 2 })); return g; })(), many, el("span", "p-hint", this.off.has(k) ? `${n}, hidden` : String(n))); b.dataset.k = k; b.setAttribute("aria-pressed", String(!this.off.has(k))); b.title = `${n} cross-reference${n === 1 ? "" : "s"} from one part of the paper to ${k === "Citation" ? "the reference list" : `${many.toLowerCase()} in another`}`; return b; }));
    key.setAttribute("role", "group"); key.setAttribute("aria-label", "Links shown");
    const inner = el("div", "map-body", art, this.list, this.side);
    inner.onpointerleave = (e) => { if (e.pointerType === "mouse") this.light(null); };
    this.drawTray();
    const keep = this.box.scrollTop;
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Structure"), el("p", "", `${x.name}, ${sum}`)), el("div", "map-do", ...run, esc)), key, inner), this.tray);
    this.box.classList.toggle("wide", wide); this.box.style.setProperty("--art", `${W + 30}px`); this.box.scrollTop = keep;
    this.light(this.lit);
    if (this.naming) this.list.querySelector<HTMLElement>(".naming input")?.focus();
  }
  private row(i: number, h: number): HTMLElement {
    const x = this.x, q = this.a.sheets[i], doc = x.doc, wrong = this.a.issues.filter((w) => w.sheet === i).length;
    const facts = q.kind === "bib" ? [some(q.works, "work"), `${doc.cited.filter((k) => doc.bib.get(k)?.entry).length} cited`] : q.kind === "tex" ? [some(q.words, "word"), some(q.figures, "figure"), some(q.tables, "table")] : [];
    const file = el("span", "file", el("span", q.part ? "in" : "path", q.part ? `in ${q.path.split("/").pop()}` : q.path), ...facts.filter(Boolean).map((f) => el("span", "", f)), ...(!q.part && x.edited.has(q.path) ? [el("span", "edited", x.fresh.has(q.path) ? "New" : "Edited")] : []), ...(wrong ? [el("span", "wrong", `${wrong} to check`)] : []));
    const lines = Math.floor((h - 57) / 23), sub = el("span", "sub");
    if (lines > 0 && q.inside.length) { sub.append(...q.inside.flatMap((z, k) => [...(k ? [el("i", "", " · ")] : []), richText(z.title, doc)])); sub.style.setProperty("-webkit-line-clamp", String(lines)); }
    const b = button(`leaf ${q.kind}`, () => { if (q.kind !== "missing") this.close(() => x.go(q)); }, el("span", "n", q.num), el("span", "words", el("span", "ttl", i === 0 ? "Title and abstract" : q.title ? richText(q.title, doc) : q.path.split("/").pop()!), file, ...(sub.childNodes.length ? [sub] : [])));
    if (q.kind === "missing") b.setAttribute("aria-disabled", "true");
    if (this.a.sheets.findLastIndex((s, k) => s.path === x.now && (!k || s.region <= x.region)) === i) b.setAttribute("aria-current", "location");
    if (q.block) b.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
    b.onfocus = () => { if (b.matches(":focus-visible")) this.light(i); };
    const row = el("div", "m-row");
    row.style.height = `${h}px`; row.style.paddingLeft = `${q.depth * 28}px`;
    row.onpointerenter = (e) => { if (e.pointerType === "mouse" && !this.box.classList.contains("dragging")) this.light(i); };
    if (q.block) { const g = button("m-grip", () => {}); g.tabIndex = -1; g.title = "Drag to move this part"; g.setAttribute("aria-label", `Move ${this.short(i)}`); g.onpointerdown = (e) => this.drag(e, { kind: "row", i }, this.short(i)); row.append(g); }
    row.append(b);
    const acts: HTMLElement[] = [];
    if (q.part && x.files === true) acts.push(button("act", () => x.split(i), "Move to its own file"));
    if (q.block && !q.part) acts.push(button("act", () => x.takeOut(i), "Remove from paper"));
    if (q.kind === "missing" && x.files === true && /\.tex$/i.test(q.path)) acts.push(button("act", () => x.supply(q.path), "Create it"));
    if (acts.length) row.append(el("span", `row-do${q.kind === "missing" ? " on" : ""}`, ...acts));
    if (q.kind === "tex" && i < rowsOf(this.a.sheets)) { const p = button("m-plus", () => this.name({ row: i, side: "after" }), icon(PLUS)); p.title = "New section here"; p.setAttribute("aria-label", `New section after ${this.short(i)}`); p.tabIndex = -1; row.append(p); }
    return row;
  }

  // --- what the links say ---
  private light(i: number | null) {
    this.lit = i;
    this.art.classList.toggle("lit", i !== null);
    this.art.querySelectorAll<SVGElement>(".thread").forEach((p) => p.classList.toggle("on", Number(p.dataset.a) === i || Number(p.dataset.b) === i));
    this.art.querySelectorAll<SVGElement>(".strip").forEach((p) => p.classList.toggle("on", Number(p.dataset.i) === i));
    const tied = (k: number) => i !== null && k !== i && this.a.threads.some((t) => !this.off.has(t.kind) && ((t.a === i && t.b === k) || (t.b === i && t.a === k)));
    this.rows.forEach((r, k) => { r.classList.toggle("tied", tied(k)); r.classList.toggle("lit", k === i); });
    this.side.replaceChildren(...(i === null ? this.whole() : this.about(i)));
  }
  private jump(pos: number, ...x: (Node | string)[]) { return button("t-row", () => this.close(() => this.x.goAt(pos)), ...x); }
  /** The same problem in several places is said once. */
  private problems(list: Atlas["issues"], where: boolean): HTMLElement[] {
    const by = new Map<string, Atlas["issues"]>();
    for (const w of list) by.set(w.text, [...(by.get(w.text) ?? []), w]);
    return [...by].map(([text, all]) => this.jump(all[0].at, el("span", "", text, ...(where ? [el("span", "p-hint", ` in ${this.tally(all.map((w) => w.sheet))}`)] : all.length > 1 ? [el("span", "p-hint", ` ×${all.length}`)] : []))));
  }
  private tally(v: number[]) { const n = new Map<number, number>(); for (const k of v) n.set(k, (n.get(k) ?? 0) + 1); return [...n].sort((a, b) => a[0] - b[0]).map(([k, c]) => `${this.short(k)}${c > 1 ? ` ×${c}` : ""}`).join(", "); }
  private whole(): Node[] {
    const { issues, threads, sheets } = this.a, body = rowsOf(sheets), alone = sheets.slice(1, body).map((q, k) => ({ q, k: k + 1 })).filter(({ q, k }) => q.title && !q.depth && !threads.some((t) => t.a === k || t.b === k));
    const pull = new Map<number, number>();
    for (const t of threads) if (t.thing >= 0) pull.set(t.thing, (pull.get(t.thing) ?? 0) + 1);
    const most = [...pull].sort((a, b) => b[1] - a[1]).filter(([, n]) => n > 1).slice(0, 3);
    return [
      ...(issues.length ? [el("h3", "", some(issues.length, "thing to check", "things to check")), el("div", "t-list", ...this.problems(issues, true))] : threads.length ? [el("h3", "", "Nothing to check"), el("p", "quiet", "Every cross-reference has a target, and every figure and table is mentioned.")] : []),
      ...(most.length ? [el("h3", "", "Referred to most"), el("div", "t-list", ...most.map(([k, n]) => this.thing(k, `from ${n} places`)))] : []),
      ...(alone.length && threads.length ? [el("h3", "", "No cross-references"), el("div", "t-list", ...alone.map(({ q, k }) => button("t-row", () => this.close(() => this.x.go(q)), this.short(k))))] : []),
      el("p", "quiet", threads.length ? "Point at a part to see what it refers to, and what refers to it." : "Cross-references between parts appear here as lines. Type /ref in the text to add one."),
    ];
  }
  private thing(k: number, note: string): HTMLElement {
    const t = this.a.things[k];
    return this.jump(t.pos, el("span", `dot k-${t.kind}${t.uses.length ? "" : " none"}`), el("span", "", el("b", "", t.name), ...(t.maths || t.kind === "Other" ? [] : [" ", el("span", "t-cap", richText(t.text, this.x.doc))]), el("span", "p-hint t-note", note)));
  }
  private about(i: number): Node[] {
    const { sheets, threads, things, cites, issues } = this.a, q = sheets[i], mine = issues.filter((w) => w.sheet === i);
    const tally = (v: number[]) => this.tally(v);
    const head = el("h2", "t-head", i ? (q.title ? richText(q.title, this.x.doc) : q.path) : "Title and abstract");
    if (q.kind === "missing") return [head, el("p", "quiet", `The paper asks for ${q.path}, but it isn’t in the folder.`)];
    if (q.kind === "bib") return [head, el("p", "quiet", `Cited ${cites.length} times: ${tally(cites.map((c) => c.sheet)) || "nowhere"}.`)];
    const out = new Map<number, number>();
    for (const t of threads) if (t.a === i && t.thing >= 0) out.set(t.thing, (out.get(t.thing) ?? 0) + 1);
    const into = threads.filter((t) => t.b === i), own = things.map((t, k) => ({ t, k })).filter(({ t }) => t.sheet === i && (t.uses.length || t.kind === "Figure" || t.kind === "Table"));
    const c = cites.filter((z) => z.sheet === i).length;
    return [
      head, ...(mine.length ? [el("div", "t-list warn", ...this.problems(mine, false))] : []),
      ...(out.size ? [el("h3", "", "Refers to"), el("div", "t-list", ...[...out].sort((a, b) => a[0] - b[0]).map(([k, n]) => this.thing(k, `in ${this.short(things[k].sheet)}${n > 1 ? ` ×${n}` : ""}`)))] : []),
      ...(own.length ? [el("h3", "", into.length ? "Referred to from elsewhere" : "Figures, tables and equations here"), el("div", "t-list", ...own.map(({ t, k }) => { const far = into.filter((z) => z.thing === k).map((z) => z.a); return this.thing(k, far.length ? `from ${tally(far)}` : t.uses.length ? "mentioned only here" : t.typed ? "mentioned by a typed number" : "never mentioned"); }))] : []),
      el("p", "quiet", [!out.size && !into.length ? "No cross-references to or from the rest of the paper." : "", c ? `${some(c, "citation")}.` : i && q.words > 150 ? "No citations." : ""].filter(Boolean).join(" ")),
    ];
  }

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
    const ghost = el("div", "carried", label), x0 = e.clientX, y0 = e.clientY;
    let at: Spot | null = null, moved = false, bin = false, y = y0;
    const place = () => { at = bin ? null : this.spotAt(y); this.point(at); };
    // Near an edge, the map scrolls to meet it.
    const roll = setInterval(() => { if (!moved || bin) return; const by = y < 70 ? -14 : y > innerHeight - 120 ? 14 : 0; if (by) { this.box.scrollTop += by; place(); } }, 30);
    const move = (m: PointerEvent) => {
      y = m.clientY;
      if (!moved && Math.hypot(m.clientX - x0, y - y0) < 5) return;
      if (!moved) { moved = true; this.box.append(ghost); this.box.classList.add("dragging"); if (load.kind === "row") this.rows[load.i].classList.add("held"); }
      ghost.style.transform = `translate(${m.clientX + 12}px, ${y + 10}px)`;
      bin = load.kind === "row" && !this.a.sheets[load.i].part && y > this.tray.getBoundingClientRect().top;
      this.tray.classList.toggle("over", bin);
      place();
    };
    const stop = () => { clearInterval(roll); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", stop); removeEventListener("keydown", esc, true); ghost.remove(); this.box.classList.remove("dragging"); this.tray.classList.remove("over"); this.point(null); if (load.kind === "row") this.rows[load.i]?.classList.remove("held"); };
    const up = () => {
      stop();
      const spot = at ?? this.last();
      if (load.kind === "row") { if (bin) this.x.takeOut(load.i); else if (moved && at) this.x.move(load.i, at); }
      else if (load.kind === "new") this.name(spot);
      else this.x.link(load.path, spot);
    };
    const esc = (k: KeyboardEvent) => { if (k.key === "Escape") { k.preventDefault(); k.stopPropagation(); stop(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", stop); addEventListener("keydown", esc, true);
  }
  private name(at: Spot) { this.naming = at; this.draw(); }
  private form(at: Spot, h: number): HTMLElement {
    const x = this.x, title = el("input"), file = el("input"), own = el("input"), bad = el("p", "quiet bad"), can = x.files === true;
    title.type = file.type = "text"; title.placeholder = "Name this section"; title.setAttribute("aria-label", "Section title"); file.setAttribute("aria-label", "File name"); file.className = "path"; file.spellcheck = false;
    own.type = "checkbox"; own.checked = can && this.a.sheets.some((q, k) => k > 0 && q.kind === "tex" && !q.part); own.disabled = !can;
    let typed = false;
    const sync = () => { if (!typed) file.value = title.value.trim() ? x.suggest(title.value) : ""; file.hidden = !own.checked; };
    title.oninput = sync; file.oninput = () => { typed = true; }; own.onchange = sync; sync();
    const done = () => { if (!title.value.trim()) { title.focus(); return; } const no = x.create(title.value.trim(), own.checked ? file.value : null, at); if (no) bad.textContent = no; };
    const cancel = () => { this.naming = null; this.draw(); };
    const box = el("div", "naming", title, el("div", "n-file", el("label", "", own, "In its own file"), file), el("div", "n-do", button("go", done, "Add section"), button("act", cancel, "Cancel"), bad));
    box.style.height = `${h - 10}px`; box.style.marginLeft = `${this.a.sheets[at.row].depth * 28}px`;
    box.onkeydown = (e) => { if (e.key === "Enter" && (e.target as Element).matches("input:not([type=checkbox])")) { e.preventDefault(); done(); } };
    return box;
  }
  /** After a section is added, puts you on it. */
  added(path: string, title: string) { this.naming = null; this.draw(); const i = this.a.sheets.findIndex((q) => q.path === path && q.title === title); this.leaf(i)?.focus(); this.rows[i]?.scrollIntoView({ block: "nearest" }); }
  private drawTray() {
    const x = this.x, chip = (label: Node[], load: Load, name: string, title: string) => { const b = button("chip", () => {}, ...label); b.title = title; b.onpointerdown = (e) => this.drag(e, load, name); b.onkeydown = (e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (load.kind === "new") this.name(this.last()); else if (load.kind === "file") x.link(load.path, this.last()); }; return b; };
    const news = el("span", "news", this.news, ...(this.news && this.canUndo ? [" ", button("act", () => x.undo(), "Undo")] : []));
    news.setAttribute("role", "status");
    const fix = x.files !== true && x.files ? [button("act", () => this.close((x.files as { run(): void }).run), x.files.name)] : [];
    this.tray.replaceChildren(el("div", "tray-in", el("span", "lead", "Add"), chip([icon(PLUS), document.createTextNode("New section")], { kind: "new" }, "New section", "Drag it to where it goes, or click to add it at the end"), ...x.loose.map((p) => chip([el("span", "path", p)], { kind: "file", path: p }, p, "In the folder, but not in the paper. Drag it to where it goes.")), ...fix, news, el("span", "bin", "Drop here to remove it from the paper. The file stays in the folder.")));
  }
}
