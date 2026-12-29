/** Getting the paper out: what to check first, the PDF, Word, Markdown, and the files a journal asks for. */
import { el } from "./render";
import { markdownPage, wordPage, type Paper } from "./exports";
import { tour, touring } from "./tour";
import { checks, type Check, type Facts, type Point, type Rules } from "./ready";

/** What a journal's .zip would hold. */
export interface Parcel { has: string[]; notes: number; send(withNotes: boolean): Promise<string | null> }
export interface ExportDesk {
  name: string; /** Identifies the paper, for remembering its rules. */ id: string; dirty(): boolean;
  /** Whether LaTeX can be used here. */ press: boolean; pages(): number;
  facts(): Promise<Omit<Facts, "rules">>;
  /** Makes the PDF. False if LaTeX couldn't. */ make(): Promise<boolean>;
  /** Asks where, and gives the path it was saved to. */ pdf(): Promise<string | null>; parcel(): Promise<Parcel | null>;
  preview(): void; /** The first page, drawn small, if there is one. */ face(width: number): Promise<HTMLCanvasElement | null>; go(p: Point): void; /** The paper as it stands, for Word and Markdown. */ paper(): Paper; /** Opens a file sent back from Word. */ back(): void; open(path: string, show?: boolean): void;
}
type Kind = "pdf" | "word" | "md" | "zip";
const KINDS: [Kind, string][] = [["pdf", "PDF"], ["word", "Word"], ["md", "Markdown"], ["zip", "Files for a journal"]];
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** What each state is called, and the lines that draw its mark. */
export const MARK: Record<Check["state"], [string, string]> = { ok: ["M4 10.500l4 4 8-9", "Fine"], look: ["M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M10 9.500v4M10 6.700v.01", "Worth a look"], fix: ["M10 3 2.500 16.500h15zM10 8v4M10 14.200v.01", "To fix"], wait: ["M5 10h10", "Not checked"] };
export const mark = (d: string) => { const g = el("span"); g.setAttribute("aria-hidden", "true"); g.innerHTML = `<svg viewBox="0 0 20 20"><path d="${d}"/></svg>`; return g; };

export class Exporter {
  private box = el("dialog", "map export");
  private x!: ExportDesk;
  private rules: Rules = { limit: 0, blind: false };
  private list = el("div", "x-list"); private side = el("aside", "tell");
  private kind: Kind = "pdf"; private tabs = el("div", "seg x-kinds"); private body = el("div", "lib-body");
  private turn = 0; private making = false; private keepNotes = false; private all = false; private more = new Set<string>(); private shown: Check[] = []; private said = new Map<string, Node[]>();
  /** Where you were when a click took you to the paper. */ private left: { id: string; top: number; key: string } | null = null;
  constructor(private back: () => void) {
    document.body.append(this.box); this.box.setAttribute("aria-label", "Export"); this.tabs.setAttribute("role", "tablist"); this.tabs.setAttribute("aria-label", "What to save");
    this.tabs.onkeydown = (e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? 3 : 0; if (!by) return; e.preventDefault(); this.turnTo(KINDS[(KINDS.findIndex(([k]) => k === this.kind) + by) % 4][0]); this.tabs.querySelector<HTMLElement>("[aria-selected=true]")!.focus(); };
    this.box.addEventListener("cancel", () => setTimeout(this.back));
  }
  get open() { return this.box.open; }
  private close() { this.box.close(); this.back(); }
  show(x: ExportDesk, kind = this.kind) {
    if (this.box.open) return;
    if (touring("Export")) tour(null);
    if (this.left && (this.left.id !== x.id || kind !== this.kind)) this.left = null;
    this.x = x; if (!this.left) { this.said.clear(); this.all = false; this.more.clear(); } this.rules = { limit: 0, blind: false };
    try { this.rules = { ...this.rules, ...JSON.parse(localStorage.getItem(`rules:${x.id}`) ?? "{}") }; } catch { /* start afresh */ }
    this.list.replaceChildren(el("p", "quiet", "Checking the paper…")); this.side.replaceChildren();
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Export"), el("p", "", x.name)), el("div", "map-do", button("act", () => this.close(), "Close"))), this.tabs, this.body));
    this.box.showModal(); this.turnTo(kind); this.tabs.querySelector<HTMLElement>("[aria-selected=true]")!.focus({ preventScroll: true });
  }
  private turnTo(k: Kind) {
    this.kind = k; this.turn++;
    this.tabs.replaceChildren(...KINDS.map(([id, name]) => { const b = button("", () => { this.turnTo(id); this.tabs.querySelector<HTMLElement>("[aria-selected=true]")!.focus({ preventScroll: true }); }, name); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(id === k)); b.tabIndex = id === k ? 0 : -1; return b; }));
    this.body.className = `lib-body is-${k}`;
    if (k === "word" || k === "md") {
      const n = this.turn, desk = { paper: this.x.paper(), open: this.x.open, back: () => { this.box.close(); this.x.back(); }, live: () => this.box.open && n === this.turn }, { page, side } = (k === "word" ? wordPage : markdownPage)(desk);
      this.body.replaceChildren(page, side); return;
    }
    this.body.replaceChildren(el("div", "", this.rule(), this.list), this.side);
    void this.draw().then(() => { if (this.kind === "pdf" && this.x.press && !this.x.dirty() && !this.x.pages()) void this.make(); });
  }
  private keep() { try { localStorage.setItem(`rules:${this.x.id}`, JSON.stringify(this.rules)); } catch { /* private window */ } void this.draw(); }
  private rule() {
    const limit = el("input"), blind = el("input");
    limit.type = "number"; limit.min = "0"; limit.step = "100"; limit.value = this.rules.limit ? String(this.rules.limit) : ""; limit.placeholder = "None"; limit.onchange = () => { this.rules.limit = Math.max(0, Math.round(Number(limit.value) || 0)); this.keep(); };
    blind.type = "checkbox"; blind.checked = this.rules.blind; blind.onchange = () => { this.rules.blind = blind.checked; this.keep(); };
    return el("div", "tk-rules", el("h3", "", "Checks"), el("label", "", "Word limit ", limit), el("label", "", blind, "Blind review: look for anything that names you"));
  }
  private async make() {
    if (this.making) return;
    this.making = true; this.tell("pdf", "Making the PDF…"); void this.draw();
    const good = await this.x.make().catch(() => false);
    this.making = false; this.tell("pdf", ...(good ? [] : ["LaTeX couldn’t make the PDF. The preview lists the problems. ", button("act", () => this.go({ say: "", go: "pdf" }), "See the problems")]));
    if (this.box.open) void this.draw();
  }
  /** Checks with nothing to do, on one line that opens. */
  private fine(list: Check[], row: (c: Check) => (p: Point) => Node): Node[] {
    if (!list.length) return [];
    const names = list.map((c, i) => (i ? c.name.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase()) : c.name)), d = el("details", "x-ok", el("summary", "", el("span", "tk-mark", mark(MARK.ok[0])), el("span", "", el("b", "", "Nothing to do: "), names.join(", "))), ...list.map((c) => el("div", "x-one", el("p", "", el("b", "", c.name), ` ${c.say}`), ...c.points.map(row(c)))));
    d.open = this.all; d.ontoggle = () => { this.all = d.open; };
    return [d];
  }
  /** Leaves for the paper, or for another part of the app, with a way back to this place. */
  private away(key: string, run: () => void, along: { i: number; list: Point[]; what: string } | null = null) {
    const x = this.x; if (this.box.open) { this.left = { id: x.id, top: this.box.scrollTop, key }; this.box.close(); this.back(); }
    run();
    tour({ page: "Export", back: () => this.show(x), ...(along ? { what: along.what, i: along.i, n: along.list.length, step: (by) => { const i = along.i + by; if (this.left) this.left.key = along.list[i].say; this.away("", () => x.go(along.list[i]), { ...along, i }); } } : {}), done: () => { this.left = null; } });
  }
  private go(p: Point, c?: Check) { const list = c?.points.filter((q) => q.at !== undefined) ?? [], i = list.indexOf(p); this.away(p.say, () => this.x.go(p), i >= 0 ? { i, list, what: "Place" } : null); }
  /** The paper has changed, so the places still to visit have moved. */
  moved(map: (at: number) => number) { if (touring("Export")) for (const c of this.shown) for (const p of c.points) if (p.at !== undefined) p.at = map(p.at); }
  /** Another paper is open. */
  leave() { if (touring("Export")) tour(null); this.left = null; }
  private tell(where: string, ...what: (Node | string)[]) { this.said.set(where, what.map((w) => (typeof w === "string" ? document.createTextNode(w) : w))); const n = this.side.querySelector(`[data-said="${where}"]`); n?.replaceChildren(...this.said.get(where)!); }
  private line(where: string) { const p = el("p", "quiet x-said", ...(this.said.get(where) ?? [])); p.dataset.said = where; p.setAttribute("role", "status"); return p; }
  private async draw() {
    if (this.kind !== "pdf" && this.kind !== "zip") return;
    const n = ++this.turn, x = this.x, [facts, parcel] = await Promise.all([x.facts(), x.parcel().catch(() => null)]);
    if (n !== this.turn || !this.box.open) return;
    const list = (this.shown = checks({ ...facts, rules: this.rules })), fix = list.filter((c) => c.state === "fix").length, look = list.filter((c) => c.state === "look").length;
    const row = (c: Check) => (p: Point) => { if (!p.go && p.at === undefined) return el("p", "", p.say); const b = button("tk-main", () => { if (p.go === "pdf" && !facts.problems) void this.make(); else this.go(p, c); }, p.say); b.dataset.say = p.say; return b; };
    this.list.replaceChildren(el("p", "tk-sum", fix ? `${fix === 1 ? "1 check needs" : `${fix} checks need`} fixing${look ? `, and ${look} ${look === 1 ? "is" : "are"} worth a look` : ""}. You can still export.` : look ? `Nothing has to be fixed. ${look === 1 ? "1 check is" : `${look} checks are`} worth a look.` : list.some((c) => c.state === "wait") ? "No problems found so far." : "No problems found."),
      ...list.filter((c) => c.state !== "ok").map((c) => {
        const loud = c.name === "PDF" && this.making ? [] : c.points.filter((p) => !p.quiet), quiet = c.points.filter((p) => p.quiet), rest = [...loud.slice(4), ...quiet], first = loud.slice(0, 4);
        const more = rest.length ? el("details", "", el("summary", "", first.length ? `${rest.length} more` : "Show them"), ...rest.map(row(c))) : null; if (more) { more.open = this.more.has(c.name); more.ontoggle = () => { if (more.open) this.more.add(c.name); else this.more.delete(c.name); }; }
        return el("div", `tk-check is-${c.state}`, el("span", "tk-mark", mark(MARK[c.state][0])), el("div", "", el("p", "", el("b", "", c.name), el("span", "sr-only", `. ${MARK[c.state][1]}.`), ` ${c.name === "PDF" && this.making ? "Being made now" : c.say}`), ...first.map(row(c)), ...(more ? [more] : [])));
      }), ...this.fine(list.filter((c) => c.state === "ok"), row));
    const busy = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.k : undefined, pages = x.pages(), drop = el("input");
    const act = (k: string, name: string, run: () => Promise<string | null>, doing: string, show: boolean) => {
      const b = button("act r-go", () => void (async () => {
        b.disabled = true; this.tell(k, doing);
        try { const at = await run(); this.tell(k, ...(at ? [`Saved as ${at.split(/[\\/]/).pop()} `, button("act", () => x.open(at, show), show ? "Show in folder" : "Open")] : ["Not saved, because no file was chosen."])); } catch (e) { this.tell(k, (e as Error).message); }
        b.disabled = false; void this.draw();
      })(), name); b.dataset.k = k; b.disabled = !x.press; return b;
    };
    drop.type = "checkbox"; drop.checked = !this.keepNotes; drop.onchange = () => { this.keepNotes = !drop.checked; };
    const face = el("div", "x-face"); face.hidden = true;
    if (pages) void x.face(132).then((c) => { if (!c) return; const b = button("x-page", () => this.away("", () => x.preview()), c); b.setAttribute("aria-label", "Open the PDF preview"); face.replaceChildren(b); face.hidden = false; }).catch(() => {});
    this.side.replaceChildren(
      this.kind === "pdf" ? el("section", "", face, el("h3", "", "PDF"), el("p", "", x.press ? (pages ? many(pages, "page") + "." : "To read, print or share.") : "This needs the Windows app, which uses the LaTeX on your computer."), act("pdf", "Save the PDF…", () => x.pdf(), "Making the PDF…", false), ...(x.press ? [button("act", () => this.away("", () => x.preview()), "Open the preview")] : []), this.line("pdf"))
        : el("section", "", el("h3", "", "Files for a journal"), el("p", "", "Journals and arXiv ask for the files behind the PDF. This puts the ones your paper uses in a .zip." + (x.press ? "" : " It needs the Windows app too.")), ...(parcel ? [el("ul", "", ...parcel.has.map((t) => el("li", "", t))), ...(parcel.notes ? [el("label", "check", drop, `Leave out ${parcel.notes === 1 ? "the task or note" : `the ${parcel.notes} tasks and notes`} kept in the paper`)] : [])] : []), act("zip", "Save the files…", async () => (parcel ? parcel.send(this.keepNotes) : null), "Making the PDF and packing the files…", true), this.line("zip")));
    if (this.left) { const l = this.left; this.left = null; this.box.scrollTop = l.top; const b = [...this.list.querySelectorAll<HTMLElement>("[data-say]")].find((n) => n.dataset.say === l.key); if (b) { b.focus({ preventScroll: true }); b.scrollIntoView({ block: "nearest" }); } }
    if (busy) this.side.querySelector<HTMLElement>(`[data-k="${busy}"]`)?.focus({ preventScroll: true });
  }
}
