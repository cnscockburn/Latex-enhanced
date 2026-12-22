/** What has changed in the paper, its history, and sharing it: git, shown as prose. */
import { compare, type Passage, type Piece } from "./diff";
import { ago, needsTrust, plainly, type Changed, type Git, type How, type Status, type Version } from "./git";
import type { Doc } from "./parse";
import { el, richText } from "./render";

export interface Desk {
  git: Git; name: string; doc: Doc;
  /** The paper's files as they are on screen, saved or not. */ texts: Map<string, string>;
  /** Files with changes not saved yet. */ unsaved: string[];
  read(path: string): Promise<Uint8Array | null>;
  /** Whether a file belongs to this paper, rather than only sharing its folder. */ ours(path: string): boolean;
  /** Saves the paper. False if it couldn't, or the person thought better of it. */ save(): Promise<boolean>;
  reload(): Promise<void>; bringBack(v: Version): Promise<void>; goTo(path: string, near: string): void;
}
const TEXT = /\.(tex|bib|sty|cls|bst|txt|md|csv)$|(^|\/)\.gitignore$/i, SAID: Record<How, string> = { A: "New", M: "Changed", D: "Removed", U: "Unfinished merge" };
const CODE = /\\(begin|end|usepackage|documentclass|includegraphics|(re)?newcommand|def|bibliography|input|include|label|toprule|midrule|hline|item)\b|(?<!\\)&|^\s*%/m;
const words = (b: Uint8Array | null) => (b ? new TextDecoder().decode(b).replaceAll("\r\n", "\n") : "");
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One changed passage as it reads, with what went struck out and what came underlined. */
export function drawPassage(p: Passage, path: string, text: string, doc: Doc): { code: boolean; nodes: (Node | string)[] } {
  const all = p.pieces.map((x) => x.t).join(""), code = !/\.tex$/i.test(path) || CODE.test(all), nodes: (Node | string)[] = [];
  const draw = (x: Piece, first: boolean, last: boolean): Node | string => {
    // Long stretches that didn't change are cut short, keeping the words beside the change.
    let t = x.t;
    if (!x.s && t.length > 260) { const l = t.slice(0, 110).replace(/\S*$/, ""), r = t.slice(-110).replace(/^\S*/, ""); t = `${first ? "" : l}… ${last ? "" : r}`; if ((t.match(/(?<!\\)\$/g)?.length ?? 0) % 2 || /\\[a-z]*\s*…|\{[^}]*…/.test(t)) t = x.t; }
    const body: Node = code ? document.createTextNode(t) : richText(t, doc), inside = !code && t.trim() && !body.textContent!.trim() ? document.createTextNode(t) : body;
    return x.s ? el(x.s < 0 ? "del" : "ins", "", inside) : el("span", "", inside);
  };
  const near = [...text.slice(0, p.at + 1).matchAll(/^[^%\n]*\\(?:sub)*section\*?\{([^{}]*)\}/gm)].at(-1)?.[1];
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
  private files: Changed[] = [];
  private on = new Set<string>();
  private lit: string | null = null;
  private turn = 0;
  private busy = false;
  private news = el("p", "news");
  private main = el("div", "v-main");
  private side = el("nav", "tell");
  private said = el("textarea");
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "Changes to this paper"); this.side.setAttribute("aria-label", "History"); this.news.setAttribute("role", "status");
    this.said.rows = 1; this.said.placeholder = "What did you change?"; this.said.setAttribute("aria-label", "What did you change?");
    this.said.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void this.commit(); } };
    this.said.oninput = () => this.ready();
    this.box.addEventListener("cancel", (e) => { if (this.busy) e.preventDefault(); else setTimeout(this.back); });
  }
  get open() { return this.box.open; }
  private close() { this.box.close(); this.back(); }
  private tell(t: string, bad = false) { this.news.textContent = t; this.news.classList.toggle("bad", bad); }
  async show(get: () => Desk) {
    if (this.box.open) return;
    this.get = get; this.lit = null; this.tell("");
    this.box.replaceChildren(el("div", "map-in", el("p", "quiet", "Reading the history…"))); this.box.showModal();
    await this.fresh(true);
  }
  /** Reads everything again. `first` ticks the paper's own files. */
  private async fresh(first = false) {
    const n = ++this.turn;
    this.x = this.get!();
    try {
      const st = await this.x.git.status(), log = st ? await this.x.git.log() : [];
      if (n !== this.turn) return;
      const was = new Set(this.files.map((f) => f.path));
      this.st = st; this.log = log;
      const listed = new Set(st?.files.map((f) => f.path));
      this.files = st ? [...st.files, ...this.x.unsaved.filter((p) => !listed.has(p)).map((path): Changed => ({ path, how: "M" }))] : [];
      if (first) this.on.clear();
      for (const f of this.files) if ((first || !was.has(f.path)) && this.x.ours(f.path)) this.on.add(f.path);
    } catch (e) { this.st = null; this.box.replaceChildren(el("div", "map-in", el("header", "", el("h2", "", "Changes"), el("div", "map-do", button("act", () => this.close(), "Close"))), el("p", "bad", plainly(e)), ...(needsTrust(e) ? [el("p", "", button("act r-go", () => void this.x.git.trust().then((yes) => { if (yes) void this.fresh(true); }), "Trust this folder…"))] : []))); return; }
    if (this.lit && !this.log.some((v) => v.id === this.lit)) this.lit = null;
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
        el("div", "v-none", el("p", "", `${this.x.name} has no history yet. Keep one, and you can see what changed, go back to any version, and share the paper through GitHub.`), button("act r-go", () => void this.doing("Setting up…", async () => { await this.x.git.init(); return "Ready. Your first commit keeps the paper as it is now."; }), "Keep a history"))));
      return;
    }
    if (st.upstream) acts.push(button("act", () => void this.pull(), "Pull"));
    if (st.remote && st.branch && !st.first && (st.ahead || !st.upstream)) acts.push(button("act", () => void this.push(), "Push"));
    if (!st.remote && !st.first) { const b = button("act", () => this.share(), "Put it on GitHub"); acts.push(b); }
    const where = !st.remote ? "only on this computer" : !st.upstream ? "not pushed yet" : [st.ahead && `${many(st.ahead, "commit")} to push`, st.behind && `${st.behind} to pull`].filter(Boolean).join(", ") || "all pushed";
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", el("h2", "", "Changes"), el("p", "", `${this.x.name}${st.branch ? `, on ${st.branch}` : ", not on a branch"}: ${where}`)), el("div", "map-do", ...acts, button("act", () => this.close(), "Close"))), this.news, el("div", "lib-body", this.main, this.side)));
    this.history();
    void this.draw();
    if (!this.lit && !this.box.contains(document.activeElement)) (this.files.length ? this.said : this.side.querySelector<HTMLElement>("button"))?.focus();
  }
  private history() {
    const st = this.st!, pick = (id: string | null) => () => { this.lit = id; this.tell(""); for (const b of this.side.querySelectorAll<HTMLElement>("button")) b.setAttribute("aria-current", String((b.dataset.id ?? "") === (id ?? ""))); void this.draw(); this.box.scrollTop = 0; };
    const row = (id: string | null, title: string, sub: string, cls = "") => { const b = button(`v-row ${cls}`, pick(id), el("span", "v-t", title), el("span", "v-s", sub)); if (id) b.dataset.id = id; b.setAttribute("aria-current", String(id === this.lit)); return b; };
    const ours = this.files.filter((f) => this.x.ours(f.path)).length;
    this.side.replaceChildren(row(null, "Now", ours ? `${many(ours, "file")} changed` : "Nothing new to commit", "now"), ...this.log.map((v) => row(v.id, v.title || "No message", [ago(v.when), v.email === st.email ? "" : v.who, v.sent || !st.upstream ? "" : "not pushed"].filter(Boolean).join(", "), v.sent || !st.upstream ? "" : "mine")));
  }
  private async draw() {
    const n = ++this.turn, v = this.log.find((k) => k.id === this.lit), git = this.x.git;
    if (v) {
      const top = el("div", "v-top", el("h3", "", v.title || "No message"), ...(v.more ? [el("p", "v-more", v.more)] : []), el("p", "quiet", `${v.who}, ${ago(v.when)}`), button("act", () => { this.close(); void this.x.bringBack(v); }, "Bring this version back"));
      this.main.replaceChildren(top);
      try {
        const files = await git.version(v.id);
        await this.passages(n, files, (p) => git.blob(`${v.id}^`, p), (p) => git.blob(v.id, p), top, false);
      } catch (e) { if (n === this.turn) this.main.append(el("p", "bad", plainly(e))); }
      return;
    }
    const st = this.st!, ours = this.files.filter((f) => this.x.ours(f.path)), other = this.files.filter((f) => !this.x.ours(f.path)), top = el("div", "v-top");
    if (st.busy) top.append(el("p", "bad", "A merge or rebase begun in another program isn’t finished. Finish it there, then come back."));
    else if (!this.files.length) top.append(el("p", "v-calm", st.first ? "Nothing to commit yet." : "Everything is committed."));
    else {
      const tick = (f: Changed) => { const c = el("input"); c.type = "checkbox"; c.checked = this.on.has(f.path); c.onchange = () => { if (c.checked) this.on.add(f.path); else this.on.delete(f.path); this.ready(); }; return el("label", "v-file", c, el("span", "path", f.path), el("span", "quiet", SAID[f.how])); };
      top.append(el("div", "v-say", this.said, button("act r-go", () => void this.commit(), "Commit")), ...ours.map(tick));
      if (other.length) { const d = el("details", "v-other", el("summary", "", `${many(other.length, "other file")} changed in this folder`), ...other.map(tick)); d.open = !ours.length || other.some((f) => this.on.has(f.path)); top.append(d); }
    }
    this.main.replaceChildren(top); this.ready();
    await this.passages(n, ours, (p) => (st.first ? Promise.resolve(null) : git.blob("HEAD", p)), (p) => { const t = this.x.texts.get(p); return t === undefined ? this.x.read(p) : Promise.resolve(t); }, top, true);
  }
  private ready() { const b = this.main.querySelector<HTMLButtonElement>(".v-say .r-go"); if (b) b.disabled = !this.said.value.trim() || !this.files.some((f) => this.on.has(f.path)); }
  /** Every changed passage, file by file. */
  private async passages(n: number, files: Changed[], old: (p: string) => Promise<Uint8Array | null>, now: (p: string) => Promise<Uint8Array | string | null>, top: Node, live: boolean) {
    const order = [...files].sort((a, b) => Number(/\.tex$/i.test(b.path)) - Number(/\.tex$/i.test(a.path)) || a.path.localeCompare(b.path)), quiet: Changed[] = [];
    for (const f of order) {
      if (!TEXT.test(f.path)) { quiet.push(f); continue; }
      const [a, b] = await Promise.all([f.how === "A" ? null : old(f.path), f.how === "D" ? null : now(f.path)]);
      if (n !== this.turn) return;
      const from = words(a), to = typeof b === "string" ? b : words(b), list = compare(from, to), fold = !from || !to;
      if (!list.length) continue;
      const count = list.length, body = el("div", "v-list", ...list.slice(0, 80).map((p) => this.passage(p, f.path, to, live))), head = [el("span", "path", f.path), el("span", "quiet", fold ? SAID[f.how] : many(count, "change"))];
      if (count > 80) body.append(el("p", "quiet", `And ${count - 80} more.`));
      // A whole new file says little as a change, so it stays folded.
      const d = el("details", "v-of", el("summary", "", ...head), body); d.open = !fold; this.main.append(d);
    }
    if (n !== this.turn) return;
    if (quiet.length && !live) this.main.append(el("div", "v-of", ...quiet.slice(0, 40).map((f) => el("p", "v-file", el("span", "path", f.path), el("span", "quiet", SAID[f.how])))));
    if (this.main.lastChild === top && !live) this.main.append(el("p", "quiet", files.length ? "Only spacing changed." : "Nothing in this folder changed."));
  }
  private passage(p: Passage, path: string, text: string, live: boolean): HTMLElement {
    const { code, nodes } = drawPassage(p, path, text, this.x.doc), box = el(live ? "button" : "div", `v-p${code ? " code" : ""}`);
    box.append(...nodes);
    if (box instanceof HTMLButtonElement) { box.type = "button"; box.title = "Go to it in the paper"; box.onclick = () => { this.close(); this.x.goTo(path, p.pieces.filter((k) => k.s >= 0).map((k) => k.t).join("").trim().slice(0, 60)); }; }
    return box;
  }
  private async commit() {
    const st = this.st, message = this.said.value.trim();
    if (!st || this.busy || !message || !this.files.some((f) => this.on.has(f.path))) return;
    if (!st.name || !st.email) { this.who(); return; }
    await this.doing("Committing…", async () => {
      if (this.x.unsaved.length && !(await this.x.save())) throw new Error("Not committed, because the paper couldn’t be saved.");
      const now = (await this.x.git.status())!.files.map((f) => f.path).filter((p) => this.on.has(p));
      if (!now.length) return "Nothing had changed after all.";
      await this.x.git.commit(now, message);
      this.said.value = ""; this.on.clear(); this.files = [];
      return `Committed ${many(now.length, "file")}`;
    });
  }
  private form(title: string, more: string, fields: [string, string, string][], go: string, run: (v: string[]) => Promise<string>) {
    const ins = fields.map(([, type, now]) => { const i = el("input"); i.type = type; i.value = now; i.required = true; i.autocomplete = "off"; i.spellcheck = false; return i; }), f = el("form", "v-form", el("h3", "", title), el("p", "quiet", more), ...ins.map((i, k) => el("label", "f", el("span", "", fields[k][0]), i))), b = el("button", "act r-go", go);
    b.type = "submit"; f.append(el("div", "ask-do", b, button("act", () => void this.draw(), "Cancel")));
    f.onsubmit = (e) => { e.preventDefault(); void this.doing("One moment…", () => run(ins.map((i) => i.value.trim()))); };
    this.lit = null; ++this.turn; this.main.replaceChildren(f); ins.find((i) => !i.value)?.focus();
  }
  private who() { this.form("Who are you?", "Every commit carries a name and email. Anyone you share the paper with can see them. This is kept for this paper only.", [["Name", "text", this.st?.name ?? ""], ["Email", "email", this.st?.email ?? ""]], "Continue", async ([n, m]) => { await this.x.git.identity(n, m); return "Thank you. Press Commit again."; }); }
  private share() { this.form("Put it on GitHub", "Make an empty repository on GitHub, private if the paper isn’t ready to be seen, and paste its address here.", [["Address", "text", ""]], "Connect", async ([u]) => { await this.x.git.setRemote(u); return "Connected. Push when you’re ready to send the paper there."; }); }
  private async pull() {
    await this.doing("Pulling…", async () => {
      if (this.x.unsaved.length && !(await this.x.save())) throw new Error("Not pulled, because the paper couldn’t be saved.");
      await this.x.git.fetch();
      const n = (await this.x.git.status())!.behind;
      if (!n) return "Nothing new to pull.";
      const both = await this.x.git.merge();
      if (both.length) throw new Error(`You and someone else changed the same lines in ${both.join(", ")}. Nothing was brought in, and your work is as it was. Join the two in a git program, then come back.`);
      await this.x.reload();
      return `Brought in ${many(n, "commit")}.`;
    });
  }
  private async push() { const n = this.st!.ahead; await this.doing("Pushing…", async () => { await this.x.git.push(); return n ? `Pushed ${many(n, "commit")}.` : "Pushed."; }); }
}
