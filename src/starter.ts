/** Starting a new paper: choose a page you like the look of, and give it a title. */
import { el } from "./render";
import { chooseHome, newHome } from "./file";
import { folderFor, start, templates, type Template } from "./templates";

const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
export class Starter {
  private box = el("dialog", "map lib starter");
  private on: Template = templates[0];
  private title = el("input");
  private author = el("input");
  private example = el("input");
  private side = el("aside", "tell");
  private wall = el("div", "lib-grid");
  private said = el("p", "quiet");
  private busy = false;
  /** The folder new papers go in, once one has been chosen. */ private home: string | null = null;
  private keep = el("div", "s-keep"); private go_ = button("act r-go", () => void this.go());
  /** `make` gives a sentence if it couldn't, or null if the person thought better of it. */
  constructor(private back: () => void, private make: (files: Map<string, string>, folder: string) => Promise<string | true | null>, private folders: () => boolean, private open: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Start a new paper"); this.said.setAttribute("role", "status");
    this.title.type = this.author.type = "text"; this.example.type = "checkbox"; this.example.checked = false;
    for (const i of [this.title, this.author]) { i.autocomplete = "off"; i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); void this.go(); } }; }
    this.title.oninput = () => this.where();
    this.box.addEventListener("cancel", (e) => { if (this.busy) e.preventDefault(); else setTimeout(this.back); });
  }
  show() {
    if (this.box.open) return;
    this.title.value = ""; try { this.author.value = localStorage.getItem("author") ?? ""; } catch { /* private window */ }
    // Without a folder to write to, only papers in one file can be started.
    const list = templates.filter((t) => this.folders() || t.files.length === 1), groups = [...new Set(list.map((t) => t.group))];
    if (!list.includes(this.on)) this.on = list[0];
    this.wall.replaceChildren(...groups.flatMap((g) => [el("h3", "", g), el("div", "shelf", ...list.filter((t) => t.group === g).map((t) => this.page(t)))]));
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Start a new paper"), el("p", "", "The finished pages, shown with example text.")), el("div", "map-do", button("act", () => { this.box.close(); this.open(); }, "Open a Markdown file…"), button("act", () => { this.box.close(); this.back(); }, "Close"))), el("div", "lib-body", this.wall, this.side)));
    this.said.textContent = ""; this.tell(); this.box.showModal(); void newHome().catch(() => null).then((h) => { this.home = h; this.where(); }); this.wall.querySelector<HTMLElement>("[aria-pressed=true]")?.focus();
  }
  private page(t: Template) {
    const i = el("img"); i.src = t.pages[0] ?? ""; i.alt = ""; i.decoding = "async";
    const b = button("shot leaf-of", () => { this.on = t; for (const k of this.wall.querySelectorAll<HTMLElement>(".shot")) k.setAttribute("aria-pressed", String(k === b)); this.tell(); }, el("span", "proof", i), el("span", "s-num", t.name));
    b.setAttribute("aria-pressed", String(t === this.on));
    b.ondblclick = () => this.title.focus();
    return b;
  }
  /** Says where the paper will be, and what the button does about it. */
  private where() {
    if (!this.folders()) { this.keep.replaceChildren(el("p", "quiet", "It isn’t in a file until you save it.")); this.go_.textContent = "Create the paper"; return; }
    const name = folderFor(this.title.value), to = this.home?.includes("\\") ? "\\" : "/";
    this.keep.replaceChildren(...(this.home ? [el("p", "quiet", "It will be saved in ", el("span", "path", `${this.home}${to}${name}`), " "), button("act", () => void this.pick(), "Use another folder…")] : [el("p", "quiet", `First choose a folder to keep your papers in, such as Documents. This paper gets its own folder inside it, called ${name}.`)]));
    this.go_.textContent = this.home ? "Create the paper" : "Choose a folder and create the paper…";
  }
  private tells(t: string, bad = false) { this.said.className = bad ? "bad" : "quiet"; this.said.textContent = t; }
  /** Asks which folder papers go in. False if none was chosen. */
  private async pick(): Promise<boolean> {
    this.tells("");
    try { const h = await chooseHome(); if (h) this.home = h; this.where(); return !!h; } catch (e) { this.tells((e as Error).message, true); return false; }
  }
  private tell() {
    const t = this.on, field = (name: string, i: HTMLInputElement) => el("label", "f lib-name", el("span", "", name), i);
    const pages = el("div", `proofs${t.pages.length > 1 ? " two" : ""}`, ...t.pages.map((p, n) => { const i = el("img"); i.src = p; i.alt = `${t.name}, ${n ? "inside page" : "first page"}`; return i; }));
    this.title.placeholder = `For example, ${t.sample}`;
    this.side.replaceChildren(pages, el("p", "t-head", t.name), el("p", "about", t.about), field(t.title, this.title), field("Your name", this.author), el("label", "check", this.example, "Start with the example text"), this.keep, this.go_, this.said);
    this.where();
  }
  private async go() {
    if (this.busy) return;
    this.busy = true; this.tells("");
    try { localStorage.setItem("author", this.author.value.trim()); } catch { /* private window */ }
    if (this.folders() && !this.home && !(await this.pick())) { this.busy = false; if (!this.said.textContent) this.tells("The paper wasn’t created, because no folder was chosen.", true); return; }
    this.tells("Creating the paper…");
    const r = await this.make(start(this.on, { title: this.title.value, author: this.author.value, example: this.example.checked }), folderFor(this.title.value)).catch((e: Error) => e.message);
    this.busy = false;
    if (r === true) { this.box.close(); this.back(); } else this.tells(r ?? "The paper wasn’t created. The paper that is open still has changes that aren’t saved.", true);
  }
}
