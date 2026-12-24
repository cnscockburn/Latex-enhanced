/** The printed pages, as LaTeX makes them, beside the text. They follow your saves and your cursor. */
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { carry } from "./project";
import { el } from "./render";
import { lineAt, placeOf, readLinks, type Links, type Spot } from "./synctex";
import { readLog, type Problem } from "./texlog";

export interface Made { pdf: boolean; log: string; miktex: boolean; seconds: number; passes: number; refs: string | null }
/** LaTeX, as this computer has it. */
export interface Press {
  make(root: string, engine: string, get: boolean): Promise<Made>; stop(): void;
  /** Draws diagrams, one to a page, from a document made for them. */ draw?(root: string, engine: string, source: string, get: boolean): Promise<{ log: string; pdf: Uint8Array<ArrayBuffer> | null }>;
  /** Asks the person, in a window of the app's own, whether this folder may run programs. */ trust(): Promise<boolean>;
  read(root: string, what: "pdf" | "synctex.gz" | "bbl"): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Asks where, and gives the path it was saved to. */ save(root: string, name: string): Promise<string | null>;
  /** Told what LaTeX is doing. */ on(f: (t: string) => void): void;
}
export interface Desk {
  press: Press; root: string; engine: string; texts: Map<string, string>;
  where: { path: string; line: number; along: number } | null;
  /** Names a place in the paper for a person: its section. */ label(path: string, line: number): string;
}
interface Leaf { dom: HTMLElement; page: PDFPageProxy; w: number; h: number; drawn: number; at?: ReturnType<PDFPageProxy["render"]> }
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export class Pages {
  readonly dom = el("section");
  open = false; full = false; busy = false;
  problems: Problem[] = [];
  /** How many problems are listed: the one number shown anywhere. */ trouble = 0;
  count = 0;
  private news = el("p", "pg-news");
  private bar = el("div", "pg-do");
  private list = el("div", "pg-list");
  private stage = el("div", "pg-stage");
  private look = button("pg-look", () => this.unfold(!!this.list.hidden));
  /** The mistakes last shown, so the list only opens by itself for new ones. */ private known = "";
  private roll = el("div", "pg-roll");
  private mark = el("span", "pg-mark");
  private leaves: Leaf[] = [];
  private task: PDFDocumentLoadingTask | null = null;
  private links: Links | null = null;
  /** The text these pages were made from. */ private from = new Map<string, string>();
  private run: Promise<void> = Promise.resolve(); private saving = false; private good = false; private old_ = false; private quiet = 0; private again = false; private stale = false; private turn = 0; private wait = 0; private clock = 0; private miktex = false; 
  private seen = new IntersectionObserver((es) => { for (const e of es) { const l = this.leaves.find((x) => x.dom === e.target); if (l) { if (e.isIntersecting) void this.draw(l); else if (l.drawn && Math.abs(e.boundingClientRect.top) > innerHeight * 6) { l.dom.querySelector("canvas")?.remove(); l.drawn = 0; } } } }, { root: this.roll, rootMargin: "900px 0px" });
  constructor(private x: { desk(): Desk | null; /** Saves first. False if it couldn't. */ save(): Promise<boolean>; go(path: string, line: number, near: string): void; changed(): void; send(): void; narrow(): boolean }) {
    this.dom.id = "pages"; this.dom.setAttribute("aria-label", "PDF preview"); this.dom.hidden = true;
    this.news.setAttribute("role", "status"); this.roll.tabIndex = 0; this.roll.setAttribute("aria-label", "Pages. Click a line to go to it in the text."); this.mark.setAttribute("aria-hidden", "true");
    this.dom.append(el("header", "", el("div", "pg-say", this.news, this.look), this.bar), el("div", "pg-line"), this.stage);
    this.stage.append(this.roll, this.list); this.list.hidden = this.look.hidden = true; this.list.id = "pg-list"; this.look.setAttribute("aria-controls", "pg-list");
    this.roll.addEventListener("pointerdown", () => this.unfold(false));
    this.roll.onclick = (e) => void this.pick(e);
    let w = 0, t = 0;
    new ResizeObserver(() => { const now = this.roll.clientWidth; if (now === w || !now) return; w = now; clearTimeout(t); t = window.setTimeout(() => this.redraw(), 160); }).observe(this.roll);
    this.dom.addEventListener("keydown", (e) => { if (e.key === "Escape" && !this.list.hidden) { e.preventDefault(); this.unfold(false); this.look.focus(); } else if (e.key === "Escape" && this.full) { e.preventDefault(); if (this.x.narrow()) this.close(); else this.size(false); } });
  }
  /** Opens the pages, brings them up to date, or puts them away. */
  toggle(dirty: boolean) { if (!this.open) this.show(); else if (dirty) void this.make(); else this.close(); }
  /** `make` is false when they have only just been made. */
  show(make = true) {
    if (this.open) return;
    this.open = true; this.dom.hidden = false; this.size(this.x.narrow());
    void (async () => { if (!make) { this.redraw(); return; } if (!this.leaves.length) await this.old(); await this.make(); })();
  }
  close() { this.open = this.full = false; this.dom.hidden = true; if (this.busy) this.x.desk()?.press.stop(); this.size(false); }
  size(full: boolean) { this.full = full; this.dom.classList.toggle("full", full); this.tools(); this.x.changed(); if (full) this.roll.focus({ preventScroll: true }); }
  /** Pages that match the text, making them if need be. False if LaTeX couldn't. */
  async ready(): Promise<boolean> {
    for (let i = 0; i < 4 && this.busy; i++) await this.run;
    const t = this.x.desk()?.texts, same = !!t && !this.old_ && this.count > 0 && t.size === this.from.size && [...t].every(([p, x]) => this.from.get(p) === x);
    if (!same) await this.make();
    return !!this.good && this.count > 0;
  }
  /** What LaTeX had to say about the paper as it is now, or null if it hasn't been asked. */
  get verdict(): Problem[] | null { return (this.good || this.problems.length) && !this.stale && !this.old_ && !this.busy ? this.problems : null; }
  /** A picture or something else beside the text has changed. */
  aged() { this.old_ = true; if (this.open) void this.make(); }
  /** Another paper has been opened. */
  fresh() {
    this.turn++; this.leaves = []; this.links = null; this.problems = []; this.trouble = 0; this.count = 0; this.from.clear(); this.stale = false; this.good = false; this.roll.replaceChildren(); this.list.replaceChildren(); this.list.hidden = this.look.hidden = true; this.known = ""; this.news.textContent = "";
    void this.task?.destroy(); this.task = null; this.x.changed();
    if (this.open) void (async () => { await this.old(); await this.make(); })();
  }
  saved() { if (this.open && !this.saving) void this.make(); }
  /** The text has moved on from what these pages show. */
  behind(yes: boolean) { if (yes !== this.stale) { this.stale = yes; if (!this.busy) this.tell(); } }
  /** The pages made last time, while new ones are on their way. */
  private async old() {
    const d = this.x.desk(), n = this.turn;
    this.tools();
    const b = await d?.press.read(d.root, "pdf").catch(() => null);
    if (b && n === this.turn) await this.lay(b).catch(() => {}); else if (n === this.turn) this.roll.replaceChildren(el("div", "leaf-pg blank"));
  }
  make(get = false): Promise<void> { if (this.busy) this.again = true; else this.run = this.work(get); return this.run; }
  private async work(get: boolean) {
    this.busy = true; this.dom.classList.add("busy"); this.news.textContent = "Typesetting"; this.tools();
    const n = this.turn;
    let said = "", d: Desk | null = null;
    this.good = false;
    try {
      this.saving = true;
      const kept = await this.x.save();
      this.saving = false;
      if (!kept) { said = "Save the paper to see its PDF"; return; }
      d = this.x.desk();
      if (!d) { said = "Open a paper to see its PDF"; return; }
      const texts = d.texts, at = performance.now();
      d.press.on((t) => { if (this.busy) this.news.textContent = t; });
      clearInterval(this.clock); this.clock = window.setInterval(() => { const s = performance.now() - at; if (s > 3000) this.dom.classList.add("slow"); if (s > 20000) this.news.textContent = `Still working. The first time is slow${d!.engine === "lualatex" ? ", and MiKTeX may open a window with a question" : ""}`; }, 500);
      const m = await d.press.make(d.root, d.engine, get);
      if (n !== this.turn) return;
      this.miktex = m.miktex; this.problems = readLog(m.log, [...texts.keys()], texts);
      // LaTeX only notices at the very end. Where it began is more use.
      for (const p of this.problems) if (p.begun) for (const [path, text] of texts) if (text.split("\n")[p.begun.line - 1]?.includes(`\\begin{${p.begun.env}}`)) { p.path = path; p.line = p.begun.line; break; }
      if (m.refs === "NEEDS_TRUST") (this.problems = this.problems.filter((p) => p.miss !== "cite")).unshift({ kind: "stop", trust: true, say: "The reference list is made with biber, which can run code from the paper.", raw: "" });
      else if (m.refs && !this.problems.some((p) => p.kind === "stop")) this.problems.unshift({ kind: "stop", say: /isn’t installed/.test(m.refs) ? m.refs : "The reference list couldn’t be made. Look for a missing comma or bracket in your references.", raw: m.refs });
      if (m.pdf) {
        const [pdf, zipped] = await Promise.all([d.press.read(d.root, "pdf"), d.press.read(d.root, "synctex.gz")]);
        if (pdf && n === this.turn) { this.from = texts; this.good = true; this.old_ = false; this.links = zipped ? await this.link(zipped, [...texts.keys()]) : null; await this.lay(pdf); }
      } else if (!this.problems.some((p) => p.kind === "stop" || p.kind === "need")) this.problems.unshift({ kind: "stop", say: m.log ? "LaTeX stopped before it made any pages." : `${{ pdflatex: "LaTeX", xelatex: "XeLaTeX", lualatex: "LuaLaTeX" }[d.engine] ?? "LaTeX"}, which this paper needs, couldn’t start.${m.miktex ? " Open MiKTeX Console and check for updates to finish setting it up." : ""}`, raw: m.log.slice(-600) || "nothing" });
    } catch (e) {
      const t = (e as Error).message;
      if (t === "NO_LATEX") this.none(); else if (t === "NEEDS_TRUST") this.problems = [{ kind: "stop", trust: true, say: "This paper uses LuaLaTeX, which can run code from the paper.", raw: "" }]; else if (t !== "Stopped") this.problems = [{ kind: "stop", say: t, raw: t }]; else said = "Stopped";
    } finally {
      this.saving = false; clearInterval(this.clock); this.busy = false; this.dom.classList.remove("busy", "slow");
      const now = this.x.desk()?.texts;
      this.stale = !!d && !!now && [...now].some(([p, t]) => d!.texts.get(p) !== t);
      if (n === this.turn) { if (said) this.news.textContent = said; else this.tell(); this.show_(); this.follow(true); }
      this.tools(); this.x.changed();
      if (this.again || n !== this.turn) { this.again = false; if (this.open && !said) void this.make(); }
    }
  }
  private async link(gz: Uint8Array<ArrayBuffer>, files: string[]) {
    try {
      const text = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      return readLinks(text, (p) => { const t = p.replaceAll("\\", "/").replaceAll("/./", "/"); return files.filter((f) => t === f || t.endsWith(`/${f}`)).sort((a, b) => b.length - a.length)[0] ?? null; });
    } catch { return null; }
  }
  // --- what is said above the pages ---
  private tell() { if (this.busy || this.dom.classList.contains("none-here")) return; this.news.textContent = !this.count ? (this.problems.length ? "No PDF yet" : "") : !this.good ? `${many(this.count, "page")}, from the last successful run` : this.stale ? `${many(this.count, "page")}. Save to update` : many(this.count, "page"); }
  private tools() {
    this.bar.replaceChildren(...(this.busy ? [button("act pg-stop", () => this.x.desk()?.press.stop(), "Stop")] : []),
      ...(this.count ? [button("act", () => this.x.send(), "Export")] : []),
      ...(this.x.narrow() ? [] : [button("act", () => this.size(!this.full), this.full ? "Beside the text" : "Full size")]), button("act", () => this.close(), "Close"));
  }
  private none() {
    this.dom.classList.add("none-here"); this.news.textContent = ""; this.problems = []; this.count = 0; this.leaves = [];
    const link = (t: string, to: string) => { const a = el("a", "act", t); a.href = to; a.target = "_blank"; a.rel = "noreferrer"; return a; };
    this.roll.replaceChildren(el("div", "pg-none", el("h2", "", "LaTeX isn’t on this computer yet"), el("p", "", "It is the free program that turns your paper into a PDF. Install it once, then come back here."), el("p", "", link("Get MiKTeX", "https://miktex.org/download"), " A small download that installs packages as papers need them."), el("p", "", link("Get TeX Live", "https://tug.org/texlive/windows.html"), " A large download that includes every package."), button("act r-go", () => { this.dom.classList.remove("none-here"); this.roll.replaceChildren(el("div", "leaf-pg blank")); void this.make(); }, "Check again")));
  }
  /** Shows the list of problems, if there are any. */
  list_() { if (this.trouble) this.unfold(true); }
  private unfold(open: boolean) { this.list.hidden = !open; this.look.setAttribute("aria-expanded", String(open)); }
  /** The problems, worst first, in a sheet that hangs over the pages. Each missing label or reference is listed once, with every place that asks for it. */
  private show_() {
    const d = this.x.desk(), of = (f: (p: Problem) => boolean) => this.problems.filter(f), need = of((p) => p.kind === "need"), stop = of((p) => p.kind === "stop"), look = of((p) => p.kind === "look");
    const name = (p: Problem) => (p.path && p.line && d ? d.label(p.path, p.line) : "");
    const go = (p: Problem) => { if (!p.path || !p.line) return; if (this.full) { if (this.x.narrow()) this.close(); else this.size(false); } this.x.go(p.path, this.now(p.path, p.line), p.key ?? ""); };
    const row = (cls: string, what: Node | string, at: Problem[]) => {
      // Several in one section share its name, and each click goes to the next.
      const by = new Map<string, Problem[]>();
      for (const p of at) { const n = name(p); if (n) by.set(n, [...(by.get(n) ?? []), p]); }
      const places = [...by].map(([n, ps]) => { let i = 0; const b = button("pg-at", () => go(ps[i++ % ps.length]), n, ...(ps.length > 1 ? [el("span", "pg-n", `${ps.length} times`)] : [])); b.title = "Show in the paper"; return b; });
      const r = el("div", `pg-row ${cls}`, el("div", "pg-what", what), el("div", "pg-places", ...places)); if (at[0]?.raw) r.title = `LaTeX says: ${at[0].raw.slice(0, 300)}`; return r;
    };
    const part = (title: string, rows: HTMLElement[]) => (rows.length ? [el("section", "", el("h3", "", title), ...rows)] : []);
    const missing = (kind: Problem["miss"]) => { const by = new Map<string, Problem[]>(); for (const p of of((x) => x.miss === kind)) by.set(p.key!, [...(by.get(p.key!) ?? []), p]); return [...by].map(([k, ps]) => row("gap", el("code", "", k), ps)); };
    const gaps = [part("Missing labels", missing("label")), part("Missing references", missing("cite")), part("Duplicate labels", missing("twice"))];
    const get = need.some((p) => p.pack) ? [el("p", "pg-get", ...(this.miktex ? [button("act r-go", () => void this.make(true), need.length > 1 ? "Install them" : "Install it"), el("span", "quiet", "MiKTeX downloads it, and anything else the paper needs.")] : [el("span", "quiet", "In a terminal, run "), el("code", "", `tlmgr install ${[...new Set(need.flatMap((p) => p.pack ?? []))].join(" ")}`)]))] : [];
    const ask = stop.filter((p) => p.trust), trusting = ask.length ? [el("p", "pg-get", button("act r-go", () => void d?.press.trust().then((yes) => { if (yes) void this.make(); }), "Trust this folder…"), el("span", "quiet", "Only do this if you made the paper or know who did."))] : [];
    this.list.replaceChildren(...part("Needs permission", [...ask.map((p) => row("stop", p.say, [])), ...trusting]), ...part("Not installed", [...need.map((p) => row("need", p.say, [])), ...get]), ...part("Errors", stop.filter((p) => !p.trust).map((p) => row("stop", p.say, [p]))), ...gaps.flat(), ...part("Lines that run into the margin", look.map((p) => row("look", `By ${p.over} mm`, [p]))));
    const n = this.list.querySelectorAll(".pg-row").length, hard = [...need, ...stop].map((p) => `${p.say}${p.path}`).join("|");
    this.trouble = n; this.look.hidden = !n; this.look.textContent = [...(ask.length ? ["Needs permission"] : []), ...(n > ask.length ? [many(n - ask.length, "problem")] : [])].join(", "); this.look.classList.toggle("bad", !!hard);
    // It opens by itself only when there are no pages to look at.
    this.unfold(!!n && ((!!hard && hard !== this.known && !this.good) || !this.list.hidden)); this.known = hard;
  }
  // --- the pages themselves ---
  private async lay(bytes: Uint8Array<ArrayBuffer>) {
    const pdf = await import("pdfjs-dist"), n = this.turn;
    pdf.GlobalWorkerOptions.workerSrc = workerUrl;
    const task = pdf.getDocument({ data: bytes }), doc: PDFDocumentProxy = await task.promise, pages = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
    if (n !== this.turn) { void task.destroy(); return; }
    const top = this.roll.scrollTop, was = this.leaves, next = pages.map((page, i): Leaf => { const v = page.getViewport({ scale: 1 }), dom = el("div", "leaf-pg"); dom.style.aspectRatio = `${v.width} / ${v.height}`; dom.dataset.n = String(i + 1); dom.setAttribute("role", "img"); dom.setAttribute("aria-label", `Page ${i + 1} of ${pages.length}`); return { dom, page, w: v.width, h: v.height, drawn: 0 }; });
    // Draws what you are looking at before swapping, so the pages never blink.
    const view = this.roll.getBoundingClientRect(), look = was.flatMap((l, i) => { const r = l.dom.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom ? [i] : []; });
    if (this.open) await Promise.all((look.length ? look : [0]).filter((i) => next[i]).map((i) => this.draw(next[i])));
    if (n !== this.turn) { void task.destroy(); return; }
    this.seen.disconnect(); this.leaves = next; this.count = next.length; this.dom.classList.remove("none-here");
    this.roll.replaceChildren(...next.map((l) => l.dom)); this.roll.scrollTop = top;
    for (const l of next) this.seen.observe(l.dom);
    const old = this.task; this.task = task; void old?.destroy();
  }
  private async draw(l: Leaf) {
    const width = Math.round((this.roll.clientWidth - (this.full ? 0 : 2)) || 600), wide = Math.min(width, this.full ? 900 : width), px = Math.min(2600, Math.round(wide * Math.max(1.5, devicePixelRatio)));
    if (l.drawn === px) return;
    l.drawn = px;
    const canvas = el("canvas"), viewport = l.page.getViewport({ scale: px / l.w });
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    l.at?.cancel();
    try { l.at = l.page.render({ canvas, viewport }); await l.at.promise; l.dom.querySelector("canvas")?.remove(); l.dom.prepend(canvas); } catch { if (l.drawn === px) l.drawn = 0; }
  }
  /** The first page, drawn small. */
  async face(width: number): Promise<HTMLCanvasElement | null> {
    const l = this.leaves[0];
    if (!l) return null;
    const canvas = el("canvas"), viewport = l.page.getViewport({ scale: (width * Math.max(2, devicePixelRatio)) / l.w });
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height); canvas.style.width = `${width}px`;
    await l.page.render({ canvas, viewport }).promise;
    return canvas;
  }
  private redraw() { const v = this.roll.getBoundingClientRect(); for (const l of this.leaves) { const r = l.dom.getBoundingClientRect(); if (r.bottom > v.top - 900 && r.top < v.bottom + 900) void this.draw(l); } this.follow(true); }
  /** A line of the text these pages were made from, as it is numbered now. */
  private now(path: string, line: number) { const a = this.from.get(path), b = this.x.desk()?.texts.get(path); return a !== undefined && b !== undefined ? carry(a, b, line) : line; }
  private async pick(e: MouseEvent) {
    const l = this.leaves.find((x) => x.dom.contains(e.target as Node));
    if (!l || !this.links) return;
    const r = l.dom.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * l.w, y = ((e.clientY - r.top) / r.height) * l.h, to = lineAt(this.links, this.leaves.indexOf(l) + 1, x, y);
    if (!to) return;
    const near = await this.words(l, x, y);
    if (this.full) { if (this.x.narrow()) this.close(); else this.size(false); }
    this.point({ ...(placeOf(this.links, to.path, to.line) ?? { x }), page: this.leaves.indexOf(l) + 1, y: y + 3, h: 11 }, false); this.quiet = performance.now() + 700;
    this.x.go(to.path, this.now(to.path, to.line), near);
  }
  /** The words printed around a point, to find the place within a long paragraph. */
  private async words(l: Leaf, x: number, y: number) {
    try {
      const { items } = await l.page.getTextContent();
      const hit = items.flatMap((i) => ("str" in i && i.str.trim() && Math.abs(l.h - i.transform[5] - 3 - y) < 8 && x >= i.transform[4] - 2 && x <= i.transform[4] + i.width + 2 ? [i] : []))[0];
      if (!hit) return "";
      const at = Math.round(((x - hit.transform[4]) / Math.max(1, hit.width)) * hit.str.length), a = hit.str.lastIndexOf(" ", at - 1) + 1, z = hit.str.indexOf(" ", at);
      const word = hit.str.slice(a, z < 0 ? undefined : z), then = hit.str.slice(a).split(" ").slice(0, 3).join(" ");
      return then.length > word.length ? `${then}\n${word}` : word;
    } catch { return ""; }
  }
  /** Shows where you are writing, on the page. */
  follow(at_once = false) {
    clearTimeout(this.wait);
    if (!this.open || this.full || !this.links) return;
    this.wait = window.setTimeout(() => {
      const w = this.x.desk()?.where, was = w && this.from.get(w.path), text = w && this.x.desk()!.texts.get(w.path);
      if (!w || was === undefined || text === undefined || !this.links) return;
      const line = carry(text!, was!, w.line), spot = placeOf(this.links, w.path, line, w.along);
      if (spot && performance.now() > this.quiet) this.point(spot, true);
    }, at_once ? 0 : 260);
  }
  private point(s: Spot, scroll: boolean) {
    const l = this.leaves[s.page - 1];
    if (!l) return;
    this.mark.style.top = `${((s.y - s.h) / l.h) * 100}%`; this.mark.style.height = `${((s.h + 4) / l.h) * 100}%`; this.mark.style.left = s.w ? `${((s.x - 9) / l.w) * 100}%` : "0"; this.mark.style.width = s.w ? `${((s.w + 15) / l.w) * 100}%` : "100%"; l.dom.append(this.mark);
    if (!scroll) return;
    const view = this.roll.getBoundingClientRect(), y = l.dom.getBoundingClientRect().top + (s.y / l.h) * l.dom.offsetHeight;
    if (y < view.top + 60 || y > view.bottom - 90) this.roll.scrollTo({ top: this.roll.scrollTop + y - view.top - view.height * 0.38, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
}
