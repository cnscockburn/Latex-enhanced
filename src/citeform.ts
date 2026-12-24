/** A citation as a form: how it reads in the text, the page it points to, and a reference typed straight into the paper. */
import { decode, encode } from "./bibtext";
import type { Doc, Span } from "./parse";
import { Piece, type Host } from "./piece";
import { citeText, el } from "./render";

export interface Cite { cmd: string; star: string; pre: string; post: string; keys: string }
/** Null for the commands that print only part of a reference, and for anything unusual. */
export function readCite(s: string): Cite | null {
  const m = /^\\((?:[Cc]ite[pt]?|[Pp]arencite|[Tt]extcite|[Aa]utocite))(\*?)((?:\[[^[\]]*\]){0,2})\{([^{}]*)\}$/.exec(s);
  if (!m) return null;
  const o = [...m[3].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1]);
  return { cmd: m[1], star: m[2], pre: o.length > 1 ? o[0] : "", post: o.at(-1) ?? "", keys: m[4] };
}
export const writeCite = (c: Cite) => `\\${c.cmd}${c.star}${c.pre ? `[${c.pre}][${c.post}]` : c.post ? `[${c.post}]` : ""}{${c.keys}}`;
const PAIRS = [["citep", "citet"], ["parencite", "textcite"]];
/** The commands for “(Smith 2020)” and “Smith (2020)”, or null where the paper has only one way to cite. */
export function waysOf(c: Cite, d: Pick<Doc, "numeric" | "textual">): [string, string] | null {
  if (d.numeric) return null;
  const low = c.cmd.toLowerCase(), pair = low === "cite" && d.textual ? PAIRS[0] : PAIRS.find((p) => p.includes(low));
  if (!pair) return null;
  const up = c.cmd[0] !== low[0];
  return pair.map((p) => (up ? p[0].toUpperCase() + p.slice(1) : p)) as [string, string];
}
/** Square brackets would end the setting early, so they are left out. */
const write = (t: string) => encode(t.replace(/[[\]]/g, "").trimStart(), "text", "{"), read = (t: string) => decode(t.replaceAll("~", " "), "text").text;

const input = (name: string, ghost: string, on: (t: string) => void) => {
  const i = el("input"), dom = el("label", "f", el("span", "", name), i);
  i.type = "text"; i.placeholder = ghost; i.spellcheck = false; i.autocomplete = "off"; i.oninput = () => on(i.value);
  return { dom, i, set: (t: string) => { if (i.value !== t && document.activeElement !== i) i.value = t; } };
};
const keysOf = (host: Host, dom: HTMLElement, after: () => void) => dom.addEventListener("keydown", (e) => {
  const z = e.key.toLowerCase(), t = e.target as HTMLElement;
  if (t.closest(".cm-editor")) return;
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (z === "z" || z === "y")) { e.preventDefault(); t.blur(); if (z === "y" || e.shiftKey) host.redo(); else host.undo(); after(); if (t.isConnected) t.focus({ preventScroll: true }); }
  else if (e.key === "Enter" && t.matches("input")) { e.preventDefault(); host.done(); }
});

/** The citation where it stands in the text. */
export class CiteForm {
  readonly dom = el("div", "cite-form");
  private ways = el("div", "seg ways");
  private pre; private post;
  constructor(private host: Host) {
    this.ways.setAttribute("role", "radiogroup"); this.ways.setAttribute("aria-label", "How it reads in the text");
    this.ways.onkeydown = (e) => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); const o = [...this.ways.children].find((b) => b !== document.activeElement) as HTMLElement | undefined; o?.click(); (this.ways.querySelector("[aria-checked=true]") as HTMLElement | null)?.focus({ preventScroll: true }); };
    this.post = input("Page", "For example, p. 12", (t) => this.put({ post: write(t) })); this.pre = input("Words before it", "For example, see", (t) => this.put({ pre: write(t) }));
    this.dom.append(this.ways, el("div", "cite-more", this.post.dom, this.pre.dom));
    keysOf(host, this.dom, () => this.sync());
    this.sync();
  }
  private put(to: Partial<Cite>) { const c = readCite(this.host.src()); if (c) { this.host.put(writeCite({ ...c, ...to }), "input.type"); this.sync(); } }
  sync(): boolean {
    const c = readCite(this.host.src()), d = this.host.doc();
    if (!c) return false;
    const ways = waysOf(c, d), first = c.keys.split(",")[0].trim(), on = !ways ? -1 : c.cmd.toLowerCase() === "cite" ? 1 : ways.indexOf(c.cmd);
    this.ways.hidden = !ways;
    const says = (ways ?? []).map((cmd) => { const t = citeText([first], `\\${cmd}{${first}}`, d); return t.before + t.text + t.after; });
    if ([...this.ways.children].map((b) => b.textContent).join("|") !== says.join("|")) this.ways.replaceChildren(...says.map((t, i) => { const b = el("button", "", t); b.type = "button"; b.setAttribute("role", "radio"); b.onclick = () => { const now = readCite(this.host.src()), w = now && waysOf(now, this.host.doc()); if (w) this.put({ cmd: w[i] }); }; return b; }));
    [...this.ways.children].forEach((b, i) => { b.setAttribute("aria-checked", String(i === on)); (b as HTMLElement).tabIndex = i === on ? 0 : -1; });
    this.pre.dom.hidden = !c.pre && (!ways || on === 1);
    this.pre.set(read(c.pre)); this.post.set(read(c.post));
    return true;
  }
  focus() { this.post.i.focus({ preventScroll: true }); }
}

const ITEM = /^\\bibitem(?:\[((?:[^\]{}]|\{[^{}]*\})*)\])?\{[^{}]*\}[ \t]*\n?[ \t]*/;
export function itemSpan(s: string): Span | null { const m = ITEM.exec(s); return m ? { from: m[0].length, to: Math.max(m[0].length, s.trimEnd().length) } : null; }
/** The name and year a citation shows, when the reference gives them. */
export function itemLabel(s: string): { who: Span; year: Span } | null {
  const l = ITEM.exec(s)?.[1], m = l === undefined ? null : /^([^()]*)\(([^()]*)\)/.exec(l), at = "\\bibitem[".length;
  return m ? { who: { from: at, to: at + m[1].length }, year: { from: at + m[1].length + 1, to: at + m[1].length + 1 + m[2].length } } : null;
}
/** A reference written in the paper itself, without a .bib file. */
export class ItemForm {
  readonly dom = el("div", "item-form");
  private piece: Piece; private who; private year; private pair: HTMLElement;
  constructor(private host: Host) {
    this.piece = new Piece(host, { span: itemSpan, label: "Reference", words: true, names: true, ghost: "Author, title, where it was published, year" });
    const put = (k: "who" | "year") => (t: string) => { const s = host.src(), l = itemLabel(s), v = encode(t.replace(/[[\]()]/g, ""), "text", "{"); if (l && v.trim()) host.put(s.slice(0, l[k].from) + v + s.slice(l[k].to), "input.type"); };
    this.who = input("Name shown in the text", "", put("who")); this.year = input("Year", "", put("year"));
    this.pair = el("div", "cite-more", this.who.dom, this.year.dom);
    this.dom.append(this.piece.dom, this.pair);
    keysOf(host, this.dom, () => this.sync());
    this.sync();
  }
  sync(): boolean {
    const s = this.host.src(), l = itemLabel(s);
    if (!this.piece.sync()) return false;
    this.pair.hidden = !l;
    if (l) { this.who.set(read(s.slice(l.who.from, l.who.to))); this.year.set(read(s.slice(l.year.from, l.year.to))); }
    return true;
  }
  focus() { this.piece.focus(); }
  destroy() { this.piece.destroy(); }
}
