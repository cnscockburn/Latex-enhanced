/** Opening a Markdown file as a paper: how it will read, what carried over and what didn't, before anything is made. */
import { readBib, shortNames, yearOf, type Entry } from "./bib";
import { blocks } from "./blocks";
import { Chooser, fits } from "./chooser";
import { drawBlocks } from "./drawn";
import { MARK, mark } from "./exporter";
import { askFile, chooseHome, newHome, type Place } from "./file";
import { readMarkdown, type Read } from "./mdread";
import { parse } from "./parse";
import { assemble, join } from "./project";
import { el, richText, tightenRoots } from "./render";
import { fill, fillable, folderFor } from "./templates";

type Bytes = Uint8Array<ArrayBuffer>;
export interface Source { name: string; text: string; /** The folder it is in, if that can be read, and where in it the file is. */ place: Place | null; path: string }
export interface ImportDesk {
  back(): void; /** Whether a folder can be made for the paper. */ folders(): boolean;
  /** Gives a sentence if it couldn't, or null if the person thought better of it. */ make(files: Map<string, Bytes>, folder: string): Promise<string | true | null>;
  /** Asks for the folder the file is in. */ folder(): Promise<Place | null>;
}
interface Lib { name: string; text: string; list: Entry[] }
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const some = (n: number, one: string, more = `${one}s`) => (n === 1 ? `${/^[aeiou]/.test(one) ? "an" : "a"} ${one}` : `${n} ${more}`), listed = (l: string[]) => l.join(", ").replace(/, ([^,]*)$/, " and $1"), last = (p: string) => p.split("/").pop()!;
const typeOf = (n: string) => ({ png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", svg: "image/svg+xml", gif: "image/gif", webp: "image/webp", bmp: "image/bmp" })[n.split(".").pop()!.toLowerCase()] ?? "";

export class Importer {
  private box = el("dialog", "map lib import");
  private f!: Source; private t = fillable.find((t) => t.id === "classic")!; private keepNotes = true; private busy = false;
  private libs: Lib[] = []; private swap = new Map<string, string>(); /** What was found for each picture, by its name in the Markdown. */ private pics = new Map<string, { bytes: Bytes; url: string } | null>();
  private home: string | null = null; private turn = 0; private choosing = "";
  private sheet = el("div", "im-sheet"); private side = el("aside", "tell"); private said = el("p", "quiet");
  private out: { r: Read; files: Map<string, string>; title: string } | null = null;
  constructor(private x: ImportDesk) {
    document.body.append(this.box); this.said.setAttribute("role", "status");
    this.box.addEventListener("cancel", (e) => { if (this.busy || this.choosing) { e.preventDefault(); if (this.choosing) { this.choosing = ""; void this.draw(); } } else setTimeout(() => this.done()); });
  }
  get open() { return this.box.open; }
  private done() { this.box.close(); for (const p of this.pics.values()) if (p) URL.revokeObjectURL(p.url); this.pics.clear(); this.x.back(); }
  async show(f: Source) {
    if (this.box.open) return;
    this.f = f; this.swap.clear(); this.pics.clear(); this.libs = []; this.keepNotes = true; this.choosing = ""; this.tell("");
    this.box.setAttribute("aria-label", `Open ${f.name} as a paper`);
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", `Open ${f.name} as a paper`), el("p", "", "Nothing is saved until you make the paper. Your Markdown file stays as it is.")), el("div", "map-do", button("act", () => this.done(), "Close"))), el("div", "lib-body", this.sheet, this.side)));
    this.sheet.replaceChildren(el("p", "quiet", "Reading the file…")); this.side.replaceChildren(); this.box.showModal();
    this.home = await newHome().catch(() => null);
    await this.find(); await this.draw();
    this.side.querySelector<HTMLElement>(".r-go")?.focus({ preventScroll: true });
  }
  /** Reads the references and pictures beside the file. */
  private async find() {
    const { place, path } = this.f, base = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "", first = this.read();
    if (!place) return;
    if (!this.libs.length) {
      const named = first.bib.map((b) => join(base, b)), all = named.length ? named : ((await place.bibs?.().catch(() => [])) ?? []).filter((p) => p.slice(0, Math.max(0, p.lastIndexOf("/"))) === base);
      for (const p of all) { const b = await place.read(p).catch(() => null); if (b) this.addLib(last(p), new TextDecoder().decode(b)); }
    }
    // Obsidian names a picture without saying which folder it is in.
    const every = first.pictures.length ? (await place.pictures().catch(() => [])) : [];
    for (const { name } of first.pictures) if (!this.pics.get(name)) {
      const at = join(base, name), near = every.filter((p) => last(p).toLowerCase() === last(name).toLowerCase());
      const b = (await place.read(at).catch(() => null)) ?? (near.length === 1 ? await place.read(near[0]).catch(() => null) : null);
      await this.keep(name, b as Bytes | null, last(name));
    }
  }
  private addLib(name: string, text: string) { this.libs.push({ name, text, list: readBib(text) }); }
  /** Keeps a picture as LaTeX can use it. */
  private async keep(name: string, bytes: Bytes | null, file: string) {
    if (!bytes) { this.pics.set(name, null); return; }
    const kind = file.split(".").pop()!.toLowerCase();
    if (!/^(png|jpe?g|pdf)$/.test(kind)) {
      const u = URL.createObjectURL(new Blob([bytes], { type: typeOf(file) })), i = new Image();
      try { i.src = u; await i.decode(); const c = el("canvas"), k = kind === "svg" ? Math.max(1, 1600 / (i.naturalWidth || 800)) : 1; c.width = Math.round((i.naturalWidth || 800) * k); c.height = Math.round((i.naturalHeight || 600) * k); c.getContext("2d")!.drawImage(i, 0, 0, c.width, c.height); const b = await new Promise<Blob | null>((r) => c.toBlob(r)); if (!b) throw new Error(); bytes = new Uint8Array(await b.arrayBuffer()); }
      catch { this.pics.set(name, null); return; } finally { URL.revokeObjectURL(u); }
      this.swap.set(`!${name}`, "png");
    } else this.swap.set(`!${name}`, kind);
    this.pics.set(name, { bytes, url: URL.createObjectURL(new Blob([bytes], { type: kind === "pdf" ? "application/pdf" : kind.startsWith("jp") ? "image/jpeg" : "image/png" })) });
  }
  private get entries() { return new Map(this.libs.flatMap((l) => l.list.map((e) => [e.key, { e, l }] as const)).reverse()); }
  private read(): Read {
    const main = this.t.files.find(([p]) => p === "main.tex")![1];
    return readMarkdown(this.f.text, { notes: this.keepNotes, cite: this.t.id === "ieee" ? "cite" : "natbib", top: /^\\(chapter|input)\b/m.test(main) ? "chapter" : "section", name: this.f.name.replace(/\.\w+$/, "").replace(/[-_]+/g, " "), keys: new Set(this.entries.keys()), swap: this.swap });
  }
  private tell(t: string, bad = false) { this.said.className = bad ? "bad" : "quiet"; this.said.textContent = t; }

  private async draw() {
    const n = ++this.turn, r = this.read(), all = this.entries, used = [...new Set(r.cites.map((k) => this.swap.get(k) ?? k))], have = used.flatMap((k) => all.get(k) ?? []);
    // Entries can lean on short names given at the top of their file, and on other entries.
    const more = have.flatMap(({ e }) => all.get(e.fields.crossref ?? "") ?? []), strings = [...new Set([...have, ...more].map((x) => x.l))].flatMap((l) => l.text.match(/^\s*@string\s*[{(].*$/gim) ?? []), bib = [...strings, ...new Set([...have, ...more])].map((x) => (typeof x === "string" ? x.trim() : x.l.text.slice(x.e.from, x.e.to).trim()));
    const p = fill(this.t, { title: r.title, authors: r.authors, places: r.places, whose: r.whose, date: r.date, abstract: r.abstract, keywords: r.keywords, body: r.body, packages: r.packages, cites: r.cites.length > 0, bib: bib.join("\n\n") });
    const enc = new TextEncoder(), a = await assemble("main.tex", enc.encode(p.files.get("main.tex")!), { read: async (q) => { const t = p.files.get(q); return t === undefined ? null : enc.encode(t); } });
    if (n !== this.turn || !this.box.open) return;
    this.out = { r, files: p.files, title: r.title };
    const d = parse(a.doc), byAs = new Map(r.pictures.map((x) => [x.as, x.name]));
    const drawn = drawBlocks(blocks(a.doc, d), d, { picture: (as) => {
      const name = byAs.get(as) ?? as, got = this.pics.get(name);
      if (!got) return el("p", "im-gone", (() => { const g = el("span"); g.setAttribute("aria-hidden", "true"); g.innerHTML = '<svg viewBox="0 0 20 20"><path d="M3 4h14v12H3zM3 13.500l4-4 3.500 3.500 2.500-2.500 4 4M12.500 7.500v.01"/></svg>'; return g; })(), this.f.place ? `${name} isn’t beside ${this.f.name}` : `${name} hasn’t been found yet`);
      if (as.endsWith(".pdf")) return el("p", "d-by", `${name} will be drawn here`);
      const i = el("img"); i.src = got.url; i.alt = ""; return i;
    } });
    // Each part of the Markdown sits beside what it becomes.
    const src = this.f.text.replace(/^\ufeff/, "").replaceAll("\r\n", "\n"), rows = r.pieces.map((q, i) => ({ md: src.slice(i ? q.from : 0, r.pieces[i + 1]?.from ?? src.length), at: p.at + q.at, end: p.at + q.end, kids: [] as HTMLElement[] }));
    // The title, and anything else from the top of the file, goes beside the first part that isn't written in the text.
    if (!rows.length || rows[0].end > rows[0].at) { const to = r.pieces[0]?.from ?? src.length; if (rows.length) rows[0].md = src.slice(to, r.pieces[1]?.from ?? src.length); rows.unshift({ md: src.slice(0, to), at: -1, end: -1, kids: [] }); }
    for (const { b, n: k } of drawn) {
      let i = b.k === "refs" ? rows.length - 1 : b.from < p.at ? 0 : rows.findIndex((w) => w.at <= b.from && b.from < w.end);
      if (i < 0) i = rows.reduce((m, w, j) => (w.at <= b.from && w.end > w.at ? j : m), 0);
      rows[i].kids.push(k);
    }
    const top = this.box.scrollTop;
    this.sheet.replaceChildren(el("div", "im-row im-head", el("p", "", this.f.name), el("p", "", "As it will read")), ...rows.filter((w) => w.md.trim() || w.kids.length).map((w) => el("div", "im-row", el("pre", "", w.md.replace(/^\n+|\s+$/g, "")), el("div", "d-page", ...w.kids))));
    this.report(r, used, all, [...p.lost, ...r.lost]);
    this.box.scrollTop = top; tightenRoots(this.sheet); void document.fonts.ready.then(() => tightenRoots(this.sheet));
  }
  private line(state: "ok" | "look", name: string, say: string, ...more: Node[]) { return el("div", `tk-check is-${state}`, el("span", "tk-mark", mark(MARK[state][0])), el("div", "", el("p", "", el("b", "", name), " ", say), ...more)); }
  private report(r: Read, used: string[], all: Map<string, { e: Entry; l: Lib }>, lost: { what: string; say: string }[]) {
    const h = r.has, over = [...(r.title || r.authors.length ? [`the ${listed([...(r.title ? ["title"] : []), ...(r.authors.length ? [r.authors.length > 1 ? "authors" : "author"] : [])])}`] : []), ...(r.abstract ? ["the abstract"] : []), ...([["headings", "heading"], ["lists", "list"], ["tables", "table"], ["formulas", "formula"], ["footnotes", "footnote"], ["quotes", "quotation"], ["listings", "code listing"]] as const).flatMap(([k, one]) => (h[k] ? [some(h[k], one)] : []))];
    const missing = r.cites.filter((k) => !all.has(this.swap.get(k) ?? k)), gone = r.pictures.filter((p) => !this.pics.get(p.name)), out: HTMLElement[] = [], bibs = listed(this.libs.map((l) => l.name));
    const pick = el("select", "tk-kind"); pick.append(...fillable.map((t) => { const o = el("option", "", t.name); o.value = t.id; o.selected = t === this.t; return o; })); pick.onchange = () => { this.t = fillable.find((t) => t.id === pick.value)!; void this.draw().then(() => this.side.querySelector("select")?.focus()); };
    out.push(el("label", "im-format", el("span", "", "Format"), pick));
    if (over.length) out.push(this.line("ok", "Carried over", `${listed(over)}`));
    if (r.cites.length) {
      const row = this.line(missing.length ? "look" : "ok", "Citations", missing.length ? (this.libs.length ? `${used.length - missing.length} of ${used.length} found in ${bibs}` : `${this.f.place ? "There is no .bib file beside this one" : "The .bib file hasn’t been found yet"}`) : `${used.length === 1 ? "The one reference it cites is" : `All ${used.length} references it cites are`} in ${bibs}`), body = row.lastElementChild!;
      if (missing.length && !this.libs.length) body.append(button("act", () => void this.library(), "Choose the .bib file…"));
      else for (const k of missing.slice(0, 6)) { body.append(el("p", "", `Nothing matches @${k}. `, button("act", () => { this.choosing = this.choosing === k ? "" : k; void this.draw().then(() => this.side.querySelector<HTMLElement>(".chooser input")?.focus()); }, "Choose a reference"))); if (this.choosing === k) body.append(this.chooser(k)); }
      if (this.libs.length && missing.length) body.append(...(missing.length > 6 ? [el("p", "", `${missing.length - 6} more are missing.`)] : []), button("act", () => void this.library(), "Add another .bib file…"));
      out.push(row);
    }
    if (r.pictures.length) {
      const row = this.line(gone.length ? "look" : "ok", "Pictures", gone.length ? `${r.pictures.length - gone.length} of ${r.pictures.length} found` : r.pictures.length === 1 ? "The one it uses was found" : `All ${r.pictures.length} were found`);
      if (gone.length && !this.f.place) row.lastElementChild!.append(button("act", () => void this.folder(), "Choose the file’s folder…"));
      row.lastElementChild!.append(...gone.slice(0, 6).map((p) => el("p", "", `${p.name} is missing. `, button("act", () => void this.supply(p.name), "Find it"))), ...(gone.length > 6 ? [el("p", "", `${gone.length - 6} more are missing.`)] : []));
      out.push(row);
    } else if (r.cites.length && !this.libs.length && !this.f.place) out.at(-1)!.lastElementChild!.append(" ", button("act", () => void this.folder(), "Choose the file’s folder…"));
    for (const l of lost) out.push(this.line("look", l.what, l.say));
    if (h.comments) { const c = el("input"); c.type = "checkbox"; c.checked = this.keepNotes; c.onchange = () => { this.keepNotes = c.checked; void this.draw().then(() => this.side.querySelector<HTMLElement>("input[type=checkbox]")?.focus()); }; out.push(el("label", "check im-notes", c, h.comments === 1 ? "Keep the Markdown comment as a note" : `Keep the ${h.comments} Markdown comments as notes`)); }
    const name = folderFor(r.title || this.f.name.replace(/\.\w+$/, "")), to = this.home?.includes("\\") ? "\\" : "/", can = this.x.folders();
    const go = button("act r-go", () => void this.go(), !can ? "Download the paper" : this.home ? "Make the paper" : "Choose a folder and make the paper…");
    out.push(el("div", "s-keep", ...(!can ? [el("p", "quiet", "This browser can’t make folders, so the paper is downloaded as a .zip. Unpack it, then open its folder here.")] : this.home ? [el("p", "quiet", "It will be saved in ", el("span", "path", `${this.home}${to}${name}`), " "), button("act", () => void this.pick(), "Use another folder…")] : [el("p", "quiet", `First choose a folder to keep your papers in, such as Documents. This paper gets its own folder inside it, called ${name}.`)])),
      el("div", "im-do", go, button("act", () => this.done(), "Cancel")), this.said);
    this.side.replaceChildren(...out);
  }
  private chooser(key: string): HTMLElement {
    const all = [...this.entries.values()], d = parse("\\begin{document}\\end{document}");
    const c = new Chooser({ label: "Search by author, title or year", foot: "", items: (q) => all.filter(({ e }) => fits(q, `${e.key} ${shortNames(e)} ${yearOf(e)} ${e.fields.title ?? ""}`)).slice(0, 40).map(({ e }) => ({ name: `${shortNames(e)} ${yearOf(e)}, ${e.fields.title ?? ""}`, nodes: () => [el("div", "c-two", el("span", "c-who", richText(`${shortNames(e)} ${yearOf(e)}`, d)), el("span", "c-title", richText(e.fields.title ?? e.key, d)))], run: () => { this.swap.set(key, e.key); this.choosing = ""; void this.draw(); } })) });
    return c.dom;
  }
  private async library() { const f = await askFile(".bib"); if (!f) return; this.addLib(f.name, await f.text()); this.tell(""); await this.draw(); }
  private async supply(name: string) { const f = await askFile(".png,.jpg,.jpeg,.pdf,.svg,.gif,.webp"); if (!f) return; await this.keep(name, new Uint8Array(await f.arrayBuffer()), f.name); if (!this.pics.get(name)) this.tell(`${f.name} couldn’t be read as a picture. Choose another.`, true); await this.draw(); }
  private async folder() {
    try {
      const p = await this.x.folder(); if (!p) return;
      const at = (await p.read(this.f.name).catch(() => null)) ? this.f.name : "";
      this.f = { ...this.f, place: p, path: at || this.f.name }; await this.find(); await this.draw();
    } catch (e) { this.tell((e as Error).message, true); }
  }
  private async pick(): Promise<boolean> { try { const h = await chooseHome(); if (h) { this.home = h; await this.draw(); } return !!h; } catch (e) { this.tell((e as Error).message, true); return false; } }
  private async go() {
    if (this.busy || !this.out) return;
    this.busy = true; this.tell("");
    try {
      if (this.x.folders() && !this.home && !(await this.pick())) { this.tell("The paper wasn’t made, because no folder was chosen.", true); return; }
      this.tell("Making the paper…");
      const enc = new TextEncoder(), { r, files, title } = this.out!, all = new Map<string, Bytes>([...files].map(([p, t]) => [p, enc.encode(t)]));
      for (const p of r.pictures) { const b = this.pics.get(p.name); if (b) all.set(p.as, b.bytes); }
      const ok = await this.x.make(all, folderFor(title || this.f.name.replace(/\.\w+$/, "")));
      if (ok === true) this.done(); else this.tell(ok ?? "The paper wasn’t made. The paper that is open still has changes that aren’t saved.", true);
    } catch (e) { this.tell((e as Error).message, true); } finally { this.busy = false; }
  }
}
