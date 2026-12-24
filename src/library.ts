/** Every picture in the paper's folder: where it is used, what isn't, and what is missing. */
import { fits } from "./chooser";
import { picture } from "./images";
import type { Doc } from "./parse";
import { mentions, usesOf } from "./pictures";
import { el, richText } from "./render";
import { captionSpan } from "./elements";

export interface Shelf {
  text: string; doc: Doc; name: string;
  /** Null when only one file is open. */ pictures: { name: string; show: string }[] | null;
  /** Names in the paper with no file. */ missing: string[];
  /** What to do about a missing folder. */ folder(): void;
  canKeep: boolean; canRename: boolean;
  goAt(pos: number): void; put(name: string): void; add(files: File[]): void;
  rename(name: string, to: string): Promise<string | null>; swap(name: string, from: HTMLElement): void; undo(): Promise<void>;
}
interface Item { name: string; show: string; uses: { at: number; label: string; caption: string }[]; missing: boolean }
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };

export class Library {
  private box = el("dialog", "map lib");
  private get: (() => Promise<Shelf>) | null = null;
  private x!: Shelf;
  private items: Item[] = [];
  private lit: string | null = null;
  private q = el("input");
  private grid = el("div", "lib-grid");
  private side = el("aside", "tell");
  private news = el("p", "quiet news");
  private seen: IntersectionObserver;
  private turn = 0;
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "The paper’s pictures"); this.news.setAttribute("role", "status");
    this.q.type = "text"; this.q.placeholder = "Find a picture"; this.q.setAttribute("aria-label", "Find a picture"); this.q.oninput = () => this.draw();
    this.seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { this.seen.unobserve(e.target); const t = e.target as HTMLElement; t.replaceChildren(picture(t.dataset.pic!, null)); } }, { root: this.box, rootMargin: "300px" });
    this.box.addEventListener("cancel", () => setTimeout(this.back));
    this.box.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !(e.target as Element).matches("input")) { e.preventDefault(); void this.x.undo().then(() => this.again()); } });
    this.box.addEventListener("dragover", (e) => { if (this.x?.canKeep) { e.preventDefault(); this.box.classList.add("over"); } });
    this.box.addEventListener("dragleave", (e) => { if (!this.box.contains(e.relatedTarget as Node | null)) this.box.classList.remove("over"); });
    this.box.addEventListener("drop", (e) => { e.preventDefault(); this.box.classList.remove("over"); this.take([...(e.dataTransfer?.files ?? [])]); });
  }
  get open() { return this.box.open; }
  private take(f: File[]) { if (f.length && this.x.canKeep) { this.close(); this.x.add(f); } }
  private close() { this.box.close(); this.back(); }
  async show(get: () => Promise<Shelf>) {
    if (this.box.open) return;
    this.get = get; this.lit = null; this.q.value = ""; this.news.textContent = "";
    await this.load();
    this.frame(); this.box.showModal(); this.draw();
    this.grid.querySelector<HTMLElement>("button")?.focus();
  }
  async again(news = "") { if (!this.box.open) return; this.news.textContent = news; const n = ++this.turn; await this.load(); if (n === this.turn) { this.frame(); this.draw(); } }
  private async load() {
    const x = await this.get!(), dirs = x.doc.graphics;
    const uses = (name: string) => usesOf(x.text, name, dirs).map((m) => { const o = x.doc.objs.find((k) => k.from <= m.from && m.from < k.to), src = o ? x.text.slice(o.from, o.to) : "", c = o && captionSpan(src); return { at: o?.from ?? m.from, label: o?.num ? `Figure ${o.num}` : "The text", caption: c ? src.slice(c.from, c.to).replace(/\\label\{[^}]*\}/g, "").trim() : "" }; });
    const lost = [...new Set(x.missing)];
    this.x = x;
    this.items = [...lost.map((name) => ({ name, show: name, uses: uses(name), missing: true })), ...(x.pictures ?? []).map((p) => ({ ...p, uses: uses(p.name), missing: false }))];
  }
  private frame() {
    const n = (f: (i: Item) => boolean) => this.items.filter(f).length, lost = n((i) => i.missing), used = n((i) => !i.missing && !!i.uses.length), spare = n((i) => !i.uses.length);
    const file = el("input"); file.type = "file"; file.multiple = true; file.accept = ".png,.jpg,.jpeg,.pdf"; file.hidden = true; file.onchange = () => this.take([...(file.files ?? [])]);
    const sub = this.x.pictures ? [lost ? `${lost} missing` : "", used ? `${used} in the paper` : "", spare ? `${spare} not used` : ""].filter(Boolean).join(", ") || "None yet" : `${mentions(this.x.text).length || "none"} in the paper`;
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Pictures"), el("p", "", `${this.x.name}: ${sub}`)), el("div", "map-do", ...(this.x.canKeep ? [file, button("act", () => file.click(), "Add pictures")] : []), button("act", () => this.close(), "Close"))), ...(this.items.length && this.x.pictures ? [el("div", "lib-find", this.q, this.news), el("div", "lib-body", this.grid, this.side)] : [this.news, this.none(() => file.click())])));
  }
  /** What to do when there are no pictures to show. */
  private none(pick: () => void) {
    const x = this.x, n = mentions(x.text).length;
    return x.pictures ? el("div", "v-none", el("p", "", x.canKeep ? "This paper has no pictures yet. Drop PNG, JPEG or PDF files here, or choose them." : "There are no pictures in this folder."), ...(x.canKeep ? [button("act r-go", pick, "Add pictures")] : []))
      : el("div", "v-none", el("p", "", `Only ${x.name} is open. ${n ? "Open the folder it is in to see its pictures, rename them and add more." : "Open the folder it is in to add pictures and see them here."}`), button("act r-go", () => { this.close(); x.folder(); }, "Choose the paper’s folder"));
  }
  private draw() {
    const q = this.q.value, shown = this.items.filter((i) => fits(q, `${i.name} ${i.uses.map((u) => `${u.label} ${u.caption}`).join(" ")}`));
    const first = (i: Item) => Math.min(...i.uses.map((u) => u.at));
    const groups: [string, Item[]][] = [["Missing from the folder", shown.filter((i) => i.missing)], ["In the paper", shown.filter((i) => !i.missing && i.uses.length).sort((a, b) => first(a) - first(b))], ["Not used", shown.filter((i) => !i.uses.length)]];
    if (this.lit && !this.items.some((i) => i.name === this.lit)) this.lit = null;
    const on = (document.activeElement as HTMLElement | null)?.dataset.name;
    this.grid.replaceChildren(...groups.flatMap(([name, list]) => (list.length ? [el("h3", "", name), el("div", "shelf", ...list.map((i) => this.tile(i)))] : [])));
    if (!shown.length && (q || this.x.pictures)) this.grid.append(el("p", "quiet", q ? "Nothing matches" : this.x.canKeep ? "Drop a picture here to add it" : "No pictures in this folder"));
    if (!this.x.pictures) this.grid.prepend(el("p", "", "Only one file is open, so its pictures can’t be shown. ", button("act", () => { this.close(); this.x.folder(); }, "Choose the paper’s folder")));
    if (on) this.grid.querySelector<HTMLElement>(`[data-name="${CSS.escape(on)}"]`)?.focus();
    this.tell();
  }
  private tile(i: Item) {
    const t = el("span", "thumb"), b = button(`shot${i.missing ? " lost" : ""}`, () => { this.lit = i.name; for (const k of this.grid.querySelectorAll<HTMLElement>(".shot")) k.setAttribute("aria-pressed", String(k.dataset.name === i.name)); this.tell(); }, t, el("span", "s-num", i.uses.length ? i.uses[0].label + (i.uses.length > 1 ? ` and ${i.uses.length - 1} more` : "") : ""), el("span", "path", i.name.split("/").pop()!));
    if (i.missing) t.append("?"); else { t.dataset.pic = i.show; this.seen.observe(t); }
    b.dataset.name = i.name; b.title = i.name; b.setAttribute("aria-pressed", String(this.lit === i.name));
    return b;
  }
  private tell() {
    const i = this.items.find((k) => k.name === this.lit), x = this.x;
    if (!i) { this.side.replaceChildren(el("p", "quiet", "Choose a picture to see where it’s used, rename it or swap it.")); return; }
    const kids: Node[] = i.missing ? [el("p", "t-head", i.name), el("p", "bad", "The paper asks for this file, but it isn’t in the folder.")] : [el("div", "lib-big", picture(i.show, null))];
    if (!i.missing) {
      const name = el("input"), base = i.name.split("/").pop()!, stem = base.replace(/\.\w+$/, ""), dir = i.name.slice(0, i.name.length - base.length), go = button("act", () => void save(), "Rename"), said = el("p", "quiet");
      said.setAttribute("role", "status");
      name.type = "text"; name.value = stem; name.spellcheck = false; name.readOnly = !x.canRename;
      const save = async () => { go.disabled = true; const no = await x.rename(i.name, name.value); if (no) { said.className = "bad"; said.textContent = no; go.disabled = false; name.focus(); return; } this.lit = dir + name.value.trim() + base.slice(stem.length); };
      go.hidden = true;
      name.oninput = () => { go.hidden = !name.value.trim() || name.value.trim() === stem; said.className = "quiet"; said.textContent = go.hidden ? "" : i.uses.length ? "Every mention in the paper is updated. If a script makes this picture, change the name there too." : "If a script makes this picture, change the name there too."; };
      name.onkeydown = (e) => { if (e.key === "Enter" && !go.hidden) { e.preventDefault(); void save(); } else if (e.key === "Escape" && !go.hidden) { e.preventDefault(); e.stopPropagation(); name.value = stem; name.dispatchEvent(new Event("input")); } };
      kids.push(el("label", "f lib-name", el("span", "", "Name"), name), el("p", "quiet lib-dir", `${dir ? `In ${dir.replace(/\/$/, "")}, ` : ""}${base.split(".").pop()!.toUpperCase()}`), said, go);
    }
    if (i.uses.length) kids.push(el("h3", "", "Used in"), ...i.uses.map((u) => button("lib-use", () => { this.close(); x.goAt(u.at); }, el("b", "", u.label), " ", richText(u.caption, x.doc))));
    const acts = el("p", "lib-acts");
    if (!i.missing) acts.append(button("act", () => { this.close(); x.put(i.name); }, i.uses.length ? "Insert again" : "Insert in the paper"));
    if (i.uses.length && x.pictures) { const b = button("act", () => x.swap(i.name, b), i.missing ? "Choose another picture" : "Replace with another picture"); acts.append(b); }
    this.side.replaceChildren(...kids, acts);
  }
}
