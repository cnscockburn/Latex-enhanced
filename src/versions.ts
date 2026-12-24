/** What has changed in the paper, its history, and sharing it: git, shown as prose. */
import { compare, type Passage, type Piece } from "./diff";
import { settled, weave, type Part } from "./clash";
import { ago, needsTrust, plainly, since, suggest, under, type Changed, type Choice, type Clash, type Git, type How, type Milestone, type Status, type Version } from "./git";
import type { Doc } from "./parse";
import { Piece as Editor } from "./piece";
import { trace } from "./trace";
import { el, richText } from "./render";

export interface Desk {
  git: Git; name: string; doc: Doc;
  /** The paper's files as they are on screen, saved or not. */ texts: Map<string, string>;
  /** Files with changes not saved yet. */ unsaved: string[];
  read(path: string): Promise<Uint8Array | null>;
  /** Whether a file belongs to this paper, rather than only sharing its folder. */ ours(path: string): boolean;
  /** Saves the paper. False if it couldn't, or the person thought better of it. */ save(): Promise<boolean>;
  reload(): Promise<void>; bringBack(v: Version): Promise<void>; /** Shows a place in the paper: a line of a file, the words to look for near it, and how far past them the change is. */ goTo(path: string, line: number, near: string, past: number): void;
  /** The person has shared this paper from here, so the app may look for news of it by itself. */ shared(): void;
}
/** A passage of the paper, and how to put another wording in its place. */
export interface Told { text: string; path: string; use(was: string): void }
/** What to do about one passage, or one whole file, that both people changed. */
interface Pick { path: string; how: "mine" | "theirs" | "blend" | "own" | null; own: string; held: boolean }
interface Settling { git: Git; clash: Clash; files: { path: string; crlf: boolean; parts: Part[] | null; mine: string; theirs: string; picks: Pick[] }[] }
const TEXT = /\.(tex|bib|sty|cls|bst|txt|md|csv)$|(^|\/)\.gitignore$/i, SAID: Record<How, string> = { A: "New", M: "Changed", D: "Removed", U: "Unfinished merge" };
const CODE = /\\(begin|end|usepackage|documentclass|includegraphics|(re)?newcommand|def|bibliography|input|include|label|toprule|midrule|hline|item)\b|(?<!\\)&|^\s*%/m;
const words = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b).replaceAll("\r\n", "\n") : "");
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** An unchanged heading line, with its label. */
const HEAD = /^\s*\\(?:chapter|(?:sub){0,2}section)\*?\{(?:[^{}\n]|\{[^{}\n]*\})*\}[ \t]*(?:\n?[ \t]*\\label\{[^}\n]*\})?[ \t]*\n/;
/** One changed passage as it reads, with what went struck out and what came underlined. */
export function drawPassage(p: Passage, path: string, text: string, doc: Doc, whole = false): { code: boolean; nodes: (Node | string)[] } {
  // The abstract is prose, so its wrapping isn’t shown unless that is what changed.
  const plain = /\\(begin|end)\{abstract\}/, abstract = /\.tex$/i.test(path) && p.pieces.some((x) => plain.test(x.t)) && p.pieces.every((x) => !x.s || !plain.test(x.t));
  if (abstract) p = { ...p, pieces: p.pieces.map((x) => ({ ...x, t: x.t.replace(/\s*\\(begin|end)\{abstract\}\s*/g, "") })) };
  // A heading straight above a paragraph is named over it, so the paragraph still reads as prose.
  const top = p.pieces[0], head = top && !top.s && /\.tex$/i.test(path) ? HEAD.exec(top.t)?.[0].length ?? 0 : 0;
  if (head) p = { at: p.at + head, pieces: [{ ...top, t: top.t.slice(head) }, ...p.pieces.slice(1)].filter((x) => x.t) };
  const all = p.pieces.map((x) => x.t).join(""), code = !/\.tex$/i.test(path) || CODE.test(all), nodes: (Node | string)[] = [];
  const draw = (x: Piece, first: boolean, last: boolean): Node | string => {
    // Long stretches that didn't change are cut short, keeping the words beside the change.
    let t = x.t;
    if (!whole && !x.s && t.length > 260) { const l = t.slice(0, 110).replace(/\S*$/, ""), r = t.slice(-110).replace(/^\S*/, ""); t = `${first ? "" : l}… ${last ? "" : r}`; if ((t.match(/(?<!\\)\$/g)?.length ?? 0) % 2 || /\\[a-z]*\s*…|\{[^}]*…/.test(t)) t = x.t; }
    const body: Node = code ? document.createTextNode(t) : richText(t, doc), inside = !code && t.trim() && !body.textContent!.trim() ? document.createTextNode(t) : body;
    return x.s ? el(x.s < 0 ? "del" : "ins", "", inside) : el("span", "", inside);
  };
  const near = abstract ? "Abstract" : under(text, p.at);
  if (near && !code) nodes.push(el("span", "v-where", richText(near, doc)));
  nodes.push(...p.pieces.map((x, i) => draw(x, i === 0, i === p.pieces.length - 1)));
  return { code, nodes };
}
export class Versions {
  private box = el("dialog", "map vers");
  private get: (() => Desk) | null = null;
  private x!: Desk;
  private st: Status | null = null;
  private log: Version[] = [];
  private marks: Milestone[] = [];
  /** What the version on show is compared with: "" for the one before it, "now" for the paper, or another version. */
  private with = "";
  private settling: Settling | null = null;
  /** The message offered, until it is changed. */
  private hint = "";
  private told = new Map<string, { path: string; how: How; from: string; to: string }>();
  private files: Changed[] = [];
  private on = new Set<string>();
  private lit: string | null = null;
  private turn = 0;
  private busy = false;
  /** The changes on show, in order, for stepping through them in the paper. */ private trail: { path: string; line: number; near: string; past: number }[] = [];
  /** The change to come back to. */ private resume: number | null = null;
  private tour = el("div", "tour");
  private news = el("p", "news");
  private main = el("div", "v-main");
  private side = el("nav", "tell");
  private said = el("textarea");
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Changes to this paper"); this.side.setAttribute("aria-label", "History"); this.news.setAttribute("role", "status");
    this.tour.hidden = true; this.tour.setAttribute("role", "toolbar"); this.tour.setAttribute("aria-label", "Changes in the paper"); document.body.append(this.tour);
    this.said.rows = 1; this.said.placeholder = "What did you change?"; this.said.setAttribute("aria-label", "What did you change?");
    this.said.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void this.commit(); } };
    this.said.onfocus = () => { if (this.hint && this.said.value === this.hint) this.said.select(); };
    this.said.oninput = () => { this.hint = ""; this.ready(); };
    this.box.addEventListener("cancel", (e) => { if (this.busy) e.preventDefault(); else setTimeout(this.back); });
  }
  get open() { return this.box.open; }
  private close() { this.box.close(); this.back(); }
  private tell(t: string, bad = false) { this.news.textContent = t; this.news.classList.toggle("bad", bad); }
  /** Leaves the paper's own view as it was: another paper is open, or the person is done. */
  leave() { this.tour.hidden = true; this.resume = null; }
  /** Shows one change where it is in the paper, with a way to the next and back to the list. */
  private follow(i: number) {
    const t = this.trail[i], n = this.trail.length;
    if (!t) return;
    if (this.box.open) this.close();
    const step = (by: number, name: string) => { const b = button("act", () => this.follow(i + by), name); b.disabled = !this.trail[i + by]; return b; }, x = button("act", () => { this.leave(); this.back(); }, "Done");
    this.tour.replaceChildren(button("act r-go", () => { this.resume = i; void this.show(this.get!); }, "Back to Changes"), el("span", "", `Change ${i + 1} of ${n}`), step(-1, "Previous"), step(1, "Next"), x);
    this.tour.hidden = false; this.x.goTo(t.path, t.line, t.near, t.past);
  }
  async show(get: () => Desk) {
    if (this.box.open) return;
    this.tour.hidden = true;
    this.get = get; if (this.resume === null) { this.lit = null; this.with = ""; } this.tell("");
    this.box.replaceChildren(el("div", "map-in", el("p", "quiet", "Loading history…"))); this.box.showModal();
    await this.fresh(true);
  }
  /** Reads everything again. `first` ticks the paper's own files. */
  private async fresh(first = false) {
    const n = ++this.turn;
    this.x = this.get!();
    try {
      const st = await this.x.git.status(), [log, marks] = st ? await Promise.all([this.x.git.log(), this.x.git.milestones()]) : [[], []];
      if (n !== this.turn) return;
      const was = new Set(this.files.map((f) => f.path));
      // A milestone can be on a version that left this folder alone. It still belongs in the list.
      this.st = st; this.marks = marks; this.log = [...log, ...marks.filter((m, i) => !log.some((v) => v.id === m.id) && marks.findIndex((k) => k.id === m.id) === i).map((m): Version => ({ id: m.id, who: "", email: st!.email ?? "", when: m.when, title: "", more: "", sent: true, before: [] }))];
      if (this.settling && this.settling.git !== this.x.git) this.settling = null;
      const listed = new Set(st?.files.map((f) => f.path));
      this.files = st ? [...st.files, ...this.x.unsaved.filter((p) => !listed.has(p)).map((path): Changed => ({ path, how: "M" }))] : [];
      if (first) this.on.clear();
      for (const f of this.files) if ((first || !was.has(f.path)) && this.x.ours(f.path)) this.on.add(f.path);
    } catch (e) { this.st = null; this.box.replaceChildren(el("div", "map-in", el("header", "", el("h2", "", "Changes"), el("div", "map-do", button("act", () => this.close(), "Close"))), el("p", "bad", plainly(e)), ...(needsTrust(e) ? [el("p", "", button("act r-go", () => void this.x.git.trust().then((yes) => { if (yes) void this.fresh(true); }), "Trust this folder…"))] : []))); return; }
    if (this.lit && !this.log.some((v) => v.id === this.lit)) { this.lit = null; this.with = ""; }
    this.frame();
  }
  /** Runs one thing at a time, and says plainly what went wrong. */
  private async doing(says: string, f: () => Promise<string>) {
    if (this.busy) return;
    this.busy = true; this.box.classList.add("busy"); this.tell(says);
    let out = "", bad = false;
    try { out = await f(); } catch (e) { out = plainly(e); bad = true; }
    this.busy = false; this.box.classList.remove("busy");
    await this.fresh(); this.tell(out, bad);
  }
  private frame() {
    const st = this.st, acts: Node[] = [];
    if (!st) {
      this.box.replaceChildren(el("div", "map-in", el("header", "", el("h2", "", "Changes"), el("div", "map-do", button("act", () => this.close(), "Close"))), this.news,
        el("div", "v-none", el("p", "", `${this.x.name} has no version history yet. With one, you can save a version whenever you like, see what has changed since, go back to any earlier wording, and work on the paper with other people.`), button("act r-go", () => void this.doing("Setting up…", async () => { await this.x.git.init(); return "Version history started. Save the first version to begin."; }), "Start version history"))));
      return;
    }
    if (this.settling) { this.settle(this.settling); return; }
    const news = this.marks.filter((m) => !m.sent).length;
    if (st.upstream) acts.push(Object.assign(button("act", () => void this.pull(), "Get changes"), { title: "Brings in what other people have sent" }));
    if (st.remote && st.branch && !st.first && (st.ahead || !st.upstream || news)) acts.push(Object.assign(button("act", () => void this.push(), "Send changes"), { title: "Sends your saved versions to the people you share with" }));
    if (!st.remote && !st.first) { const b = button("act", () => this.share(), "Connect to GitHub"); acts.push(b); }
    const where = !st.remote ? "only on this computer" : !st.upstream ? "not sent to anyone yet" : [st.ahead && `${many(st.ahead, "version")} to send`, st.behind && `${st.behind} new from others`, !st.ahead && news && `${many(news, "milestone")} to send`].filter(Boolean).join(", ") || "everything has been sent";
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Changes"), el("p", "", `${this.x.name}${!st.branch ? ", not on a branch" : /^(main|master)$/.test(st.branch) ? "" : `, on the branch ${st.branch}`}: ${where}`)), el("div", "map-do", ...acts, button("act", () => this.close(), "Close"))), this.news, el("div", "lib-body", this.main, this.side)));
    this.history();
    void this.draw();
    const at = document.activeElement;
    if (!this.lit && (at === this.box || !this.box.contains(at))) (this.files.length ? this.said : this.side.querySelector<HTMLElement>("button"))?.focus();
  }
  private history() {
    const st = this.st!, pick = (id: string | null) => () => { this.lit = id; this.with = ""; this.tell(""); for (const b of this.side.querySelectorAll<HTMLElement>("button")) b.setAttribute("aria-current", String((b.dataset.id ?? "") === (id ?? ""))); void this.draw(); this.box.scrollTop = 0; };
    const row = (id: string | null, title: string, sub: string, cls = "") => { const b = button(`v-row ${cls}`, pick(id), el("span", "v-t", title), el("span", "v-s", sub)); if (id) b.dataset.id = id; b.setAttribute("aria-current", String(id === this.lit)); return b; };
    const ours = this.files.filter((f) => this.x.ours(f.path)).length;
    const help = el("details", "v-help", el("summary", "", "How versions work"), ...["A version is a copy of the whole paper as it was at one moment. Save one when you finish something, such as a section.", "Choose a version in this list to see what changed in it, compare it with another, or restore it.", "A milestone is a version with a name, such as “Submitted to journal”.", "Send changes shares your versions with the people you work with. Get changes brings in theirs.", "This is git. There, a version is called a commit, sending is a push and getting is a pull."].map((t) => el("p", "", t)));
    help.open = !this.log.length;
    this.side.replaceChildren(help, row(null, "Now", ours ? `${many(ours, "file")} changed` : "Nothing new to save", "now"), ...this.log.map((v) => {
      const m = this.marksOn(v.id), said = [ago(v.when), v.email === st.email ? "" : v.who, v.sent || !st.upstream ? "" : "not sent"].filter(Boolean).join(", ");
      return row(v.id, m || v.title || "No message", m && v.title ? `${v.title}. ${said}` : said, `${v.sent || !st.upstream ? "" : "mine"}${m ? " mile" : ""}`);
    }));
  }
  private marksOn(id: string) { return this.marks.filter((m) => m.id === id).map((m) => m.name).join(", "); }
  private called(id: string) { const v = this.log.find((k) => k.id === id); return this.marksOn(id) || v?.title || "No message"; }
  /** What to compare a version with. Milestones come first, since they are what you usually mean. */
  private against(v: Version): HTMLElement {
    const s = el("select"), put = (into: HTMLElement, value: string, name: string) => { const o = el("option", "", name); o.value = value; into.append(o); }, group = (name: string, list: Version[], says: (k: Version) => string) => { if (!list.length) return; const g = el("optgroup"); g.label = name; for (const k of list) put(g, k.id, says(k)); s.append(g); };
    const others = this.log.filter((k) => k.id !== v.id), named = others.filter((k) => this.marksOn(k.id));
    if (v.title) put(s, "", "The version before it");
    put(s, "now", "The paper as it is now");
    group("Milestones", named, (k) => `${this.marksOn(k.id)}, ${since(k.when)}`); group("Versions", others.filter((k) => k.title), (k) => `${k.title}, ${since(k.when)}`);
    if (!v.title && !this.with) this.with = "now";
    s.value = this.with; s.onchange = () => { this.with = s.value; void this.draw().then(() => this.main.querySelector<HTMLElement>("select")?.focus()); };
    return el("label", "v-with", el("span", "", "Compared with"), s);
  }
  private naming(v: Version) {
    this.form("Name this version", "A named version is a milestone: easy to find and compare. Others see it once you send your changes.", [["Name", "text", ""]], "Save name", async ([name]) => { await this.x.git.mark(v.id, name); this.lit = v.id; return `Named “${name}”.`; }, "Submitted to journal");
    this.lit = v.id;
  }
  private async draw() {
    const n = ++this.turn, v = this.log.find((k) => k.id === this.lit), git = this.x.git;
    if (v) {
      const m = this.marks.filter((k) => k.id === v.id), mine = m.find((k) => !k.sent), named = this.marksOn(v.id);
      const top = el("div", "v-top", el("h3", "", named || v.title || "No message"), ...(named && v.title ? [el("p", "v-more", v.title)] : []), ...(v.more ? [el("p", "v-more", v.more)] : []), el("p", "quiet", v.who ? `${v.who}, ${since(v.when)}` : ago(v.when)),
        el("div", "v-do", this.against(v), button("act", () => { this.close(); void this.x.bringBack(v); }, "Restore this version"), ...(m.length ? [] : [button("act", () => this.naming(v), "Name this version")]), ...(mine ? [button("act", () => void this.doing("Working…", async () => { await git.unmark(mine.key); return "Name removed. The version is unchanged."; }), "Remove name")] : [])));
      this.main.replaceChildren(top);
      try {
        if (this.with) { await this.compared(n, v, top); return; }
        const files = await git.version(v.id);
        await this.passages(n, files, (p) => git.blob(`${v.id}^`, p), (p) => git.blob(v.id, p), top, false);
      } catch (e) { if (n === this.turn) this.main.append(el("p", "bad", plainly(e))); }
      return;
    }
    this.told.clear();
    const st = this.st!, ours = this.files.filter((f) => this.x.ours(f.path)), other = this.files.filter((f) => !this.x.ours(f.path)), top = el("div", "v-top");
    if (st.busy) top.append(el("p", "bad", "A merge or rebase begun in another program isn’t finished. Finish it there first."));
    else if (!this.files.length) top.append(el("p", "v-calm", st.first ? "Nothing to save yet." : "The paper hasn’t changed since the last version."));
    else {
      const tick = (f: Changed) => { const c = el("input"); c.type = "checkbox"; c.checked = this.on.has(f.path); c.onchange = () => { if (c.checked) this.on.add(f.path); else this.on.delete(f.path); this.propose(); }; return el("label", "v-file", c, el("span", "path", f.path), el("span", "quiet", SAID[f.how])); };
      top.append(el("div", "v-say", this.said, button("act r-go", () => void this.commit(), "Save version")), ...ours.map(tick));
      if (other.length) { const d = el("details", "v-other", el("summary", "", `${many(other.length, "other file")} changed in this folder`), ...other.map(tick)); d.open = !ours.length || other.some((f) => this.on.has(f.path)); top.append(d); }
    }
    if (ours.length) top.append(el("p", "quiet v-tip", st.first ? "" : "Changes since the last version are below. Click one to see it in the paper."));
    this.main.replaceChildren(top); this.ready();
    await this.passages(n, ours, (p) => (st.first ? Promise.resolve(null) : git.blob("HEAD", p)), (p) => { const t = this.x.texts.get(p); return t === undefined ? this.x.read(p) : Promise.resolve(t); }, top, true);
    for (const f of this.files) if (!this.told.has(f.path)) this.told.set(f.path, { path: f.path, how: f.how, from: "", to: "" });
    if (n === this.turn) this.propose();
  }
  /** From the older of two versions to the newer, whichever was picked first. */
  private async compared(n: number, v: Version, top: HTMLElement) {
    const git = this.x.git, live = this.with === "now", w = live ? null : this.log.find((k) => k.id === this.with)!, back = w && w.when > v.when, [a, b] = back ? [v, w] : w ? [w, v] : [v, null];
    top.append(el("p", "v-span", "From ", el("strong", "", this.called(a.id)), " to ", el("strong", "", b ? this.called(b.id) : "the paper as it is now")));
    const files = await git.between(a.id, b?.id ?? "HEAD");
    if (live) for (const f of this.files) if (this.x.ours(f.path) && !files.some((k) => k.path === f.path)) files.push(f);
    await this.passages(n, files, (p) => git.blob(a.id, p), (p) => { if (b) return git.blob(b.id, p); const t = this.x.texts.get(p); return t === undefined ? this.x.read(p) : Promise.resolve(t); }, top, false);
  }
  /** Offers a message for what is ticked, unless you have started your own. */
  private propose() {
    if (!this.said.value.trim() || this.said.value === this.hint) {
      const was = document.activeElement === this.said;
      this.hint = this.said.value = suggest([...this.told.values()].filter((f) => this.on.has(f.path)), this.st?.first);
      if (was) this.said.select();
    }
    this.ready();
  }
  private ready() { const b = this.main.querySelector<HTMLButtonElement>(".v-say .r-go"); if (b) b.disabled = !this.said.value.trim() || !this.files.some((f) => this.on.has(f.path)); }
  /** Every changed passage, file by file. */
  private async passages(n: number, files: Changed[], old: (p: string) => Promise<Uint8Array | null>, now: (p: string) => Promise<Uint8Array | string | null>, top: Node, live: boolean) {
    this.trail = []; const shown = live || this.with === "now";
    const order = [...files].sort((a, b) => Number(/\.tex$/i.test(b.path)) - Number(/\.tex$/i.test(a.path)) || a.path.localeCompare(b.path)), quiet: Changed[] = [];
    for (const f of order) {
      if (!TEXT.test(f.path)) { quiet.push(f); continue; }
      const [a, b] = await Promise.all([f.how === "A" ? null : old(f.path), f.how === "D" ? null : now(f.path)]);
      if (n !== this.turn) return;
      // A file that is there now may not have been in the older version, or the other way round.
      const from = words(a), to = typeof b === "string" ? b : words(b); if (live) this.told.set(f.path, { ...f, from, to });
      const list = compare(from, to), fold = !from || !to;
      if (!list.length) continue;
      const count = list.length, body = el("div", "v-list", ...list.slice(0, 80).map((p) => this.passage(p, f.path, to, shown))), head = [el("span", "path", f.path), el("span", "quiet", fold ? SAID[f.how] : many(count, "change"))];
      if (count > 80) body.append(el("p", "quiet", `And ${count - 80} more.`));
      // A whole new file says little as a change, so it stays folded.
      const d = el("details", "v-of", el("summary", "", ...head), body); d.open = !fold; this.main.append(d);
    }
    if (n !== this.turn) return;
    const back = this.resume === null ? null : this.main.querySelectorAll<HTMLElement>("button.v-p")[this.resume];
    this.resume = null; if (back) { back.closest("details")!.open = true; back.scrollIntoView({ block: "center" }); back.focus({ preventScroll: true }); }
    if (quiet.length && !live) this.main.append(el("div", "v-of", ...quiet.slice(0, 40).map((f) => el("p", "v-file", el("span", "path", f.path), el("span", "quiet", SAID[f.how])))));
    if (this.main.lastChild === top && !live) this.main.append(el("p", "quiet", files.length ? "Only spacing changed." : "Nothing in this folder changed."));
  }
  private passage(p: Passage, path: string, text: string, live: boolean): HTMLElement {
    const { code, nodes } = drawPassage(p, path, text, this.x.doc), box = el(live ? "button" : "div", `v-p${code ? " code" : ""}`);
    box.append(...nodes);
    if (box instanceof HTMLButtonElement) { box.type = "button"; box.title = "Show in the paper"; const now = p.pieces.filter((k) => k.s >= 0).map((k) => k.t).join(""), first = p.pieces.findIndex((k) => k.s !== 0), before = p.pieces.slice(0, Math.max(0, first)).map((k) => k.t).join("").length, i = this.trail.push({ path, line: text.slice(0, p.at).split("\n").length, near: now.trim().slice(0, 60), past: Math.max(0, before - (now.length - now.trimStart().length)) }) - 1; box.onclick = () => this.follow(i); }
    return box;
  }
  private async commit() {
    const st = this.st, message = this.said.value.trim();
    if (!st || this.busy || !message || !this.files.some((f) => this.on.has(f.path))) return;
    if (!st.name || !st.email) { this.who(); return; }
    await this.doing("Saving the version…", async () => {
      if (this.x.unsaved.length && !(await this.x.save())) throw new Error("The version wasn’t saved, because the paper couldn’t be saved.");
      const now = (await this.x.git.status())!.files.map((f) => f.path).filter((p) => this.on.has(p));
      if (!now.length) return "Nothing has changed since the last version.";
      await this.x.git.commit(now, message);
      this.said.value = this.hint = ""; this.on.clear(); this.files = [];
      return `Version saved, with ${many(now.length, "file")} changed.`;
    });
  }
  private form(title: string, more: string, fields: [string, string, string][], go: string, run: (v: string[]) => Promise<string>, ghost = "") {
    const ins = fields.map(([, type, now]) => { const i = el("input"); i.type = type; i.value = now; i.required = true; i.autocomplete = "off"; i.spellcheck = false; i.placeholder = ghost; return i; }), f = el("form", "v-form", el("h3", "", title), el("p", "quiet", more), ...ins.map((i, k) => el("label", "f", el("span", "", fields[k][0]), i))), b = el("button", "act r-go", go);
    b.type = "submit"; f.append(el("div", "ask-do", b, button("act", () => void this.draw(), "Cancel")));
    f.onsubmit = (e) => { e.preventDefault(); void this.doing("Working…", () => run(ins.map((i) => i.value.trim()))); };
    this.lit = null; ++this.turn; this.main.replaceChildren(f); ins.find((i) => !i.value)?.focus();
  }
  private who() { this.form("Your name and email", "These are kept with every version, and anyone you share the paper with can see them. They are saved for this paper only.", [["Name", "text", this.st?.name ?? ""], ["Email", "email", this.st?.email ?? ""]], "Continue", async ([n, m]) => { await this.x.git.identity(n, m); return "Saved. Press Save version again."; }); }
  private share() { this.form("Connect to GitHub", "Create an empty repository on GitHub and paste its address here. Make it private if the paper isn’t public yet.", [["Address", "text", ""]], "Connect", async ([u]) => { await this.x.git.setRemote(u); return "Connected. Send changes to upload the paper."; }); }
  private async pull() {
    let met: Clash | null = null;
    await this.doing("Getting changes…", async () => {
      this.x.shared();
      if (this.x.unsaved.length && !(await this.x.save())) throw new Error("Nothing was brought in, because the paper couldn’t be saved.");
      await this.x.git.fetch();
      const n = (await this.x.git.status())!.behind;
      if (!n) return "There is nothing new from others.";
      met = await this.x.git.merge();
      if (met?.outside.length) { const l = met.outside; met = null; throw new Error(`You and someone else changed the same lines in ${l.join(", ")}, outside this paper’s folder. Nothing was brought in. Merge the two in a git program first.`); }
      if (met) { this.settling = await this.weigh(met); return ""; }
      await this.x.reload();
      return `Brought in ${many(n, "version")} from others.`;
    });
  }
  /** Reads both versions of every file that clashed. */
  private async weigh(clash: Clash): Promise<Settling> {
    const git = this.x.git, files: Settling["files"] = [];
    for (const f of clash.files) {
      const [o, a, b] = await Promise.all([clash.base ? git.blob(clash.base, f.path) : null, f.ours ? git.blob(clash.ours, f.path) : null, f.theirs ? git.blob(clash.theirs, f.path) : null]);
      const whole = !a || !b || !TEXT.test(f.path), parts = whole ? null : weave(words(o), words(a), words(b)), pick = (own: string): Pick => ({ path: f.path, how: null, own, held: false });
      files.push({ path: f.path, crlf: !!a && new TextDecoder().decode(a).includes("\r\n"), parts, mine: words(a), theirs: words(b), picks: parts ? parts.filter((p) => typeof p !== "string").map((p) => pick((p.blend ?? p.mine).trim())) : [pick("")] });
    }
    return { git, clash, files };
  }
  /** Both versions of each passage, side by side, until every one is decided. Nothing has been brought in yet. */
  private settle(s: Settling) {
    const who = s.clash.who || "Someone else", first = who.split(" ")[0], all = s.files.flatMap((f) => f.picks), of = el("p", "quiet"), go = button("act r-go", () => void this.joined(s), "Merge"), list = el("div", "j-list");
    const count = () => { const k = all.filter((p) => p.how && !(p.how === "own" && p.held)).length; of.textContent = all.length ? `${k} of ${all.length} decided` : "Nothing to decide"; go.disabled = k < all.length; };
    let id = 0;
    const one = (p: Pick, path: string, near: string | undefined, sides: { how: Pick["how"]; name: string; show: Node[]; wide?: boolean }[], own: boolean) => {
      const code = !/\.tex$/i.test(path), name = `clash-${id++}`, write = el("div", "j-own"), box = el("fieldset", "j-one", el("legend", "", near ? richText(near, this.x.doc) : path)), row = el("div", "j-sides");
      const pick = (how: Pick["how"], title: string, wide: boolean, ...show: Node[]) => {
        const i = el("input"); i.type = "radio"; i.name = name; i.checked = p.how === how;
        i.onchange = () => { p.how = how; write.hidden = how !== "own"; if (how === "own") begin(true); count(); };
        return el("label", `j-side${wide ? " both" : ""}`, el("span", "j-name", i, title), ...show);
      };
      const begin = (focus = false) => {
        if (!write.childElementCount) {
          const past: string[] = [];
          const piece: Editor = new Editor({ src: () => p.own, put: (t) => { past.push(p.own); p.own = t; }, at: () => 0, doc: () => this.x.doc, undo: () => { const t = past.pop(); if (t !== undefined) p.own = t; }, redo: () => {}, done: () => piece.view.contentDOM.blur() }, { span: (t) => ({ from: 0, to: t.length }), label: "Your own wording", words: !code, change: () => { queueMicrotask(() => { p.held = piece.held; count(); }); } });
          write.append(piece.dom);
        }
        if (focus) write.querySelector<HTMLElement>(".cm-content")?.focus();
      };
      row.append(...sides.map((x) => pick(x.how, x.name, !!x.wide, ...x.show)), ...(own ? [pick("own", "Write my own", true)] : []));
      write.hidden = p.how !== "own"; if (p.how === "own") begin();
      box.append(row, write); return box;
    };
    for (const f of s.files) {
      const gone = el("p", "quiet", "Removed"), whole = (there: boolean, t: string) => [there ? el("p", "quiet", TEXT.test(f.path) ? `${many(t.split(/\s+/).filter(Boolean).length, "word")}` : "The whole file") : gone.cloneNode(true) as Node], c = s.clash.files.find((k) => k.path === f.path)!;
      if (!f.parts) { list.append(one(f.picks[0], f.path, undefined, [{ how: "mine", name: "Yours", show: whole(c.ours, f.mine) }, { how: "theirs", name: `${first}’s`, show: whole(c.theirs, f.theirs) }], false)); continue; }
      let i = 0;
      for (const p of f.parts) {
        if (typeof p === "string") continue;
        const show = (to: string): Node[] => { if (!to.trim()) return [gone.cloneNode(true)]; const l = compare(p.base.trimEnd(), to.trimEnd()); return (l.length ? l : [{ pieces: [{ t: to.trimEnd(), s: 0 as const }], at: 0 }]).map((x) => { const { code, nodes } = drawPassage(x, f.path, "", this.x.doc); return el("div", `v-p${code ? " code" : ""}`, ...nodes); }); };
        const before = f.parts.slice(0, f.parts.indexOf(p)).map((x) => (typeof x === "string" ? x : x.mine)).join("");
        list.append(one(f.picks[i++], f.path, under(`${before}${p.mine || p.theirs}`, before.length + Math.max(0, (p.mine || p.theirs).trimEnd().length - 1)), [{ how: "mine", name: "Yours", show: show(p.mine) }, { how: "theirs", name: `${first}’s`, show: show(p.theirs) }, ...(p.blend ? [{ how: "blend" as const, name: "Both changes", show: show(p.blend), wide: true }] : [])], true));
      }
    }
    count();
    this.box.replaceChildren(el("div", "map-in j-in", el("header", "", el("div", "", el("h2", "", all.length ? `You and ${first} changed the same words` : "Your changes don’t conflict"), el("p", "", `Choose what the paper should say. ${who} saved their version ${since(s.clash.when)}. Nothing changes until you merge.`)), el("div", "map-do", button("act", () => { this.settling = null; this.tell("Nothing was brought in. Get changes again when you’re ready."); this.frame(); }, "Not now"), button("act", () => this.close(), "Close"))), this.news, list, el("div", "j-end", of, go)));
    this.box.scrollTop = 0; this.box.querySelector<HTMLElement>(".j-list input")?.focus({ preventScroll: true });
  }
  private async joined(s: Settling) {
    const choices = s.files.map((f): Choice => {
      if (!f.parts) return { path: f.path, text: null, theirs: f.picks[0].how === "theirs" };
      const both = f.parts.filter((p) => typeof p !== "string"), t = settled(f.parts, f.picks.map((p, i) => (p.how === "own" ? p.own : p.how === "theirs" ? both[i].theirs : p.how === "blend" ? both[i].blend : both[i].mine)));
      return { path: f.path, text: f.crlf ? t.replaceAll("\n", "\r\n") : t, theirs: false };
    });
    await this.doing("Merging…", async () => {
      if (this.x.unsaved.length && !(await this.x.save())) throw new Error("Not merged, because the paper couldn’t be saved.");
      try { await s.git.join(s.clash, choices); } catch (e) { if (/moved on|have changed|after all/.test(String(e))) this.settling = null; throw e; }
      this.settling = null;
      await this.x.reload();
      return "Merged. Send changes to share it.";
    });
  }
  /** How one passage came to say what it says, and any earlier wording back if you want it. */
  async story(get: () => Desk, p: Told) {
    if (this.box.open) return;
    this.get = get; const x = (this.x = get()), n = ++this.turn, list = el("ol", "s-list"), more = el("p", "quiet", "Loading history…");
    more.setAttribute("role", "status");
    this.box.replaceChildren(el("div", "map-in s-in", el("header", "", el("div", "", el("h2", "", "Passage history"), el("p", "", "Newest first. You can restore any earlier wording.")), el("div", "map-do", button("act", () => this.close(), "Close"))), list, more));
    this.box.showModal();
    const text = async (b: Promise<Uint8Array | null>) => { const t = await b; return t && words(t); };
    let k = 0;
    try {
      const st = await x.git.status();
      this.marks = st ? await x.git.milestones() : [];
      if (!st) { more.textContent = "This paper has no version history yet. Start one in Changes to see earlier wordings here."; return; }
      for await (const s of trace(p.text, p.path, { log: (q) => x.git.past(q), version: (id) => x.git.version(id), text: (rev, q) => text(x.git.blob(rev, q)) })) {
        if (n !== this.turn || !this.box.open) return;
        const v = s.v, body = el("div", "s-body"), list2 = s.was === null ? [] : compare(s.was, s.now), named = v && this.marksOn(v.id);
        for (const q of list2.length ? list2 : [{ pieces: [{ t: s.now, s: 0 as const }], at: 0 }]) { const { code, nodes } = drawPassage(q, p.path, "", x.doc, s.was === null); body.append(el("div", `v-p${code ? " code" : ""}`, ...nodes)); }
        list.append(el("li", "", el("div", "s-head", el("h3", "", v ? named || v.title || "No message" : "Not in a saved version yet"), el("p", "quiet", [v && ago(v.when), v && v.email !== st.email ? v.who : "", s.was === null ? "first written" : ""].filter(Boolean).join(", ")), ...(k++ && s.now.trim() !== p.text.trim() ? [button("act", () => { this.close(); p.use(s.now); }, "Restore this wording")] : [])), body));
      }
      if (n === this.turn) more.textContent = k === 1 ? "It hasn’t changed since it was written." : "";
    } catch (e) {
      if (n !== this.turn) return;
      more.textContent = plainly(e); more.className = "bad";
      if (needsTrust(e)) more.after(el("p", "", button("act r-go", () => void x.git.trust().then((yes) => { if (yes) { this.box.close(); void this.story(get, p); } }), "Trust this folder…")));
    }
  }
  private async push() { const n = this.st!.ahead; await this.doing("Sending…", async () => { this.x.shared(); await this.x.git.push(); return n ? `Sent ${many(n, "version")}.` : "Sent."; }); }
}
