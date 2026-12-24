/** The right column's inputs, one for each kind of element. Each is a view of the element's LaTeX: it reads the source and hands it back changed. */
import { example } from "./editor";
import { encode, decode } from "./bibtext";
import type { Chooser } from "./chooser";
import { targetList } from "./reflist";
import { captionSpan, twoColumns, type Target } from "./elements";
import { closeBrace, type Span } from "./parse";
import { Piece, type Host } from "./piece";
import { isNumber } from "./paste";
import { picture as thumb } from "./images";
import { readPics, setPics, type Pic } from "./pictures";
import { Points } from "./points";
import { addSeries, axisOption, dropSeries, formula, marks, pairsOf, readPlot, seriesOption, setBody, setLegend, setPairs, type Plot, type Side } from "./plot";
import { el, math } from "./render";
import { find, GROUPS, type Symbol } from "./symbols";

export interface Form {
  dom: HTMLElement;
  /** False once the source has become something this form can't show. */
  sync(): boolean;
  /** `fresh`: the element has only just been added. */
  focus(fresh: boolean): void;
  destroy(): void;
}
export interface Shop { text(): string; /** Opens the picture list beside a button; calls back with the one picked. */ picture(from: HTMLElement, now: string, done: (name: string) => void): void; /** Opens the diagrams to choose one, or to change this one. */ diagram(now: string, done: ((name: string) => void) | null): void }

export const act = (t: string, f: () => void) => { const b = el("button", "act", t); b.type = "button"; b.onclick = f; return b; };
export const row = (name: string, ...kids: Node[]) => el("div", "f", el("span", "", name), ...kids);
export function check(name: string, on: (yes: boolean) => void) {
  const i = el("input"), l = el("label", "p-row check", i, el("span", "", name));
  i.type = "checkbox"; i.onchange = () => on(i.checked);
  return { dom: l, i };
}
/** A one-line field that only writes when what it holds has changed. */
function field(name: string, read: () => string, write: (t: string) => void, cls = "") {
  const i = el("textarea"), dom = el("label", `f ${cls}`, el("span", "", name), i);
  i.rows = 1; i.spellcheck = false;
  i.oninput = () => write(i.value);
  return { dom, i, sync: () => { const w = read(); if (i.value !== w && document.activeElement !== i) i.value = w; } };
}
export const undoKeys = (n: HTMLElement, host: Host, after: () => void) => n.addEventListener("keydown", (e) => {
  const z = e.key.toLowerCase(), t = e.target as HTMLElement;
  if (t.closest(".cm-editor") || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (z === "z" || z === "y") { e.preventDefault(); t.blur?.(); if (z === "y" || e.shiftKey) host.redo(); else host.undo(); after(); if (t.isConnected) t.focus({ preventScroll: true }); }
  else if (e.key === "Enter") { e.preventDefault(); host.done(); }
});
const finish = (host: Host) => [{ key: "Enter", run: () => { host.done(); return true; } }];
export const caption = (host: Host, ghost: string) => new Piece(host, { span: captionSpan, label: "Caption", words: true, ghost, keys: finish(host) });

// --- maths ---
interface Shell { env: string; from: number; to: number }
/** The formula itself, inside whatever sets it off. */
export function shell(s: string): Shell | null {
  const m = /^(?:\\begin\{([a-z]+\*?)\}(?:\{\d+\})?(?:[ \t]*\\label\{[^}]*\})?|(\\\[|\$\$|\$|\\\())[ \t]*\n?[ \t]*/.exec(s), e = /[ \t]*\n?[ \t]*(?:\\end\{[a-z]+\*?\}|\\\]|\$\$|\$|\\\))$/.exec(s);
  return m && e ? { env: m[1] ?? m[2], from: m[0].length, to: Math.max(m[0].length, e.index) } : null;
}
const MANY = /^(align|gather|multline|eqnarray|flalign|alignat)/;
export function setShell(s: string, env: string): string {
  const x = shell(s);
  if (!x) return s;
  const body = s.slice(x.from, x.to), label = /^\\begin\{[^}]*\}[ \t]*(\\label\{[^}]*\})/.exec(s)?.[1] ?? "";
  return /^\\begin/.test(s) ? s.replace(/^\\begin\{[^}]*\}/, `\\begin{${env}}`).replace(/\\end\{[^}]*\}$/, `\\end{${env}}`).replace(label && env.endsWith("*") ? label : "\u0000", "") : `\\begin{${env}}\n  ${body.trim()}\n\\end{${env}}`;
}
export class MathForm implements Form {
  readonly dom = el("div", "form math-form");
  private piece: Piece;
  private palette = el("div", "sym");
  private group = 0;
  private word = "";
  private number = check("Numbered", (yes) => { const x = this.now(); if (x) this.host.put(setShell(this.host.src(), `${/^[a-z]/.test(x.env) ? x.env.replace("*", "") : "equation"}${yes ? "" : "*"}`), "input", yes ? [] : ["amsmath"]); });
  private many = check("Several lines, lined up at &", (yes) => { const x = this.now(); if (!x) return; this.host.put(setShell(this.host.src(), `${yes ? "align" : "equation"}${/^[a-z]+$/.test(x.env) ? "" : "*"}`), "input", ["amsmath"]); this.piece.focus(); });
  constructor(private host: Host, private display: boolean) {
    this.piece = new Piece(host, {
      span: shell, trim: true, label: display ? "Equation, LaTeX" : "Maths, LaTeX", cls: "formula", change: (_, typed) => { if (typed) example.on = false; this.suggest(); },
      keys: [
        // A second $ closes what the first one opened, and Backspace on an untouched example says it was money after all.
        { key: "$", run: (v) => { if (display || /\\$/.test(v.state.sliceDoc(0, v.state.selection.main.head))) return false; if (!example.on) host.done(); return true; } },
        { key: "Backspace", run: () => { if (!example.on) return false; example.cancel("\\$"); return true; } },
        { key: "Tab", run: () => this.accept() || this.next() },
        { key: "Enter", run: (v) => { if (!display) { host.done(); return true; } if (!MANY.test(this.now()?.env ?? "")) return false; v.dispatch(v.state.replaceSelection(" \\\\\n  "), { userEvent: "input" }); return true; } },
      ],
    });
    this.dom.append(this.piece.dom, ...(display ? [el("div", "checks", this.number.dom, this.many.dom)] : []), this.palette);
    this.draw(); this.sync();
  }
  private now() { return shell(this.host.src()); }
  sync() {
    const x = this.now();
    if (!x || !this.piece.sync()) return false;
    if (this.display) {
      const src = this.host.src(), body = src.slice(x.from, x.to), used = [...src.matchAll(/\\label\{([^}]*)\}/g)].some((m) => this.host.doc().objs.some((o) => o.kind === "ref" && o.keys?.includes(m[1])));
      this.number.i.checked = /^[a-z]+$/.test(x.env); this.number.i.disabled = used; this.number.dom.title = used ? "Can’t be turned off, because the text refers to this equation by number" : "";
      this.many.i.checked = MANY.test(x.env); this.many.i.disabled = MANY.test(x.env) && (!/^align/.test(x.env) || /\\\\|&/.test(body.replace(/\\begin\{(\w+)\}[\s\S]*?\\end\{\1\}/g, "")));
    }
    return true;
  }
  /** The example a new equation starts with, which the first symbol replaces. */
  private example = "";
  focus(fresh: boolean) { this.piece.focus(fresh); if (fresh) this.example = this.piece.view.state.doc.toString(); }
  destroy() { this.piece.destroy(); }
  /** Moves to the next gap, or out of the brackets. */
  private next(): boolean {
    const v = this.piece.view, s = v.state.doc.toString(), at = v.state.selection.main.head;
    const gap = /(?<=[\w}\])^_])\{\}/g; gap.lastIndex = at;
    const g = gap.exec(s);
    let out = -1, d = 0;
    for (let i = at; i < s.length; i++) { if (s[i] === "\\") i++; else if (s[i] === "{") d++; else if (s[i] === "}" && --d < 0) { out = i + 1; break; } }
    const to = g ? g.index + 1 : out;
    if (to < 0) return false;
    v.dispatch({ selection: { anchor: to } });
    return true;
  }
  private put(x: Symbol) {
    const v = this.piece.view, { from, to } = v.state.selection.main, start = from - this.word.length, chosen = v.state.sliceDoc(from, to), picked = chosen === this.example ? "" : chosen, after = v.state.sliceDoc(to, to + 1);
    let t = x.put; const at = t.indexOf("@"), slot = /[{[( ]$/.test(t.slice(0, at)) && at < t.length - 1;
    if (!slot && t.at(-2) === " " && !/^[a-zA-Z]/.test(after)) t = `${t.slice(0, -2)}${after === "" ? " " : ""}@`;
    const c = t.indexOf("@"), text = t.replace("@", () => (slot ? picked : ""));
    v.dispatch({ changes: { from: start, to, insert: text }, selection: { anchor: start + c + (slot ? picked.length : 0) }, userEvent: "input" });
    if (x.pkg) this.host.put(this.host.src(), "input", [x.pkg]);
    v.contentDOM.focus({ preventScroll: true });
  }
  private accept(): boolean { const x = this.word ? find(this.word.slice(1))[0] : undefined; if (!x) return false; this.put(x); return true; }
  private suggest() {
    const v = this.piece?.view;
    if (!v) return;
    const { head, empty } = v.state.selection.main, m = empty ? /\\([a-zA-Z]+)$/.exec(v.state.sliceDoc(0, head)) : null, word = m && !/^[a-zA-Z]/.test(v.state.sliceDoc(head, head + 1)) ? m[0] : "";
    if (word !== this.word) { this.word = word; this.draw(); }
  }
  private draw() {
    const list = this.word ? find(this.word.slice(1)) : [], chip = (x: Symbol, k: number) => {
      const b = el("button", "chip"), r = math(`$${x.tex}$`, false, { macros: "" });
      b.type = "button"; b.title = x.name && /^\\[a-z]+$/i.test(x.tex) ? `${x.tex}, ${x.name}` : x.name || x.tex; b.setAttribute("aria-label", x.name || x.tex.slice(1));
      if (r.html) b.innerHTML = r.html; else b.textContent = x.tex;
      if (list.length) b.append(el("span", "", /^\\[a-z]+$/i.test(x.tex) ? x.tex : x.name));
      if (list.length && !k) b.classList.add("first");
      b.onpointerdown = (e) => e.preventDefault(); b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => this.put(x);
      return b;
    };
    if (list.length) { this.palette.replaceChildren(el("div", "sym-said", el("span", "quiet", "Press Tab to insert the first")), el("div", "chips named", ...list.map(chip))); return; }
    const tabs = GROUPS.map((g, i) => { const b = el("button", "", g.name); b.type = "button"; b.setAttribute("aria-pressed", String(i === this.group)); b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { this.group = i; this.draw(); }; return b; });
    this.palette.replaceChildren((() => { const t = el("div", "seg sym-tabs", ...tabs); t.setAttribute("role", "group"); t.setAttribute("aria-label", "Kind of symbol"); return t; })(), el("div", `chips${this.group ? "" : " tall"}`, ...GROUPS[this.group].list.map(chip)));
  }
}

// --- words ---
/** The words of a footnote. */
export class NoteForm implements Form {
  readonly dom = el("div", "form note-form");
  private piece: Piece;
  constructor(host: Host) {
    this.piece = new Piece(host, { span: (s) => { const a = s.indexOf("{"), b = closeBrace(s, a); return a > 0 && b > 0 ? { from: a + 1, to: b - 1 } : null; }, label: "Footnote", words: true, ghost: "Write the note", keys: finish(host) });
    this.dom.append(this.piece.dom);
  }
  sync() { return this.piece.sync(); }
  focus() { this.piece.focus(); }
  destroy() { this.piece.destroy(); }
}

/** Whether a figure or table runs across both columns. */
export function across(host: Host, shop: Shop, kind: "figure" | "table") {
  const c = check("Across both columns", (yes) => host.put(host.src().replace(new RegExp(`\\\\(begin|end)\\{${kind}\\*?\\}`, "g"), (_, x) => `\\${x}{${kind}${yes ? "*" : ""}}`), "input"));
  c.dom.hidden = !new RegExp(`^\\\\begin\\{${kind}\\*?\\}`).test(host.src()) || !twoColumns(shop.text(), host.doc());
  return { dom: c.dom, sync: () => { c.i.checked = host.src().startsWith(`\\begin{${kind}*}`); } };
}

export const icon = (d: string) => { const t = el("template"); t.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${d}"/></svg>`; return t.content.firstChild!; };

// --- pictures ---
const PIC = /\\includegraphics\*?(\[[^\]]*\])?\{([^}]*)\}/g;
/** Null unless the figure holds exactly one picture. */
export function readPicture(s: string): { name: Span; share: number | null; width: Span | null; unit: string; opts: Span | null; at: number } | null {
  const all = [...s.matchAll(PIC)], m = all[0];
  if (all.length !== 1 || /\\begin\{(subfigure|minipage)\}|(?<!\\)%.*\\includegraphics/.test(s)) return null;
  const to = m.index + m[0].length - 1, from = to - m[2].length, at = m.index + /^\\includegraphics\*?/.exec(m[0])![0].length;
  const w = /width\s*=\s*([\d.]*)\s*(\\(?:text|column|line)width)/.exec(m[1] ?? "");
  return { name: { from, to }, share: w ? (w[1] ? Number(w[1]) : 1) : null, width: w ? { from: at + w.index + w[0].indexOf("=") + 1, to: at + w.index + w[0].length } : null, unit: w?.[2] ?? "\\linewidth", opts: m[1] ? { from: at + 1, to: at + m[1].length - 1 } : null, at };
}
export function setShare(s: string, share: number): string {
  const p = readPicture(s);
  if (!p) return s;
  const v = `${share === 1 ? "" : share}${p.unit}`;
  if (p.width) return s.slice(0, p.width.from) + v + s.slice(p.width.to);
  return p.opts ? `${s.slice(0, p.opts.from)}width=${v}${p.opts.from < p.opts.to ? ", " : ""}${s.slice(p.opts.from)}` : `${s.slice(0, p.at)}[width=${v}]${s.slice(p.at)}`;
}
export class PictureForm implements Form {
  readonly dom = el("div", "form pic-form");
  private caption: Piece | null;
  private name = el("span", "path");
  private range = el("input");
  private size = el("span");
  private snaps: HTMLElement;
  private wide;
  private beside: HTMLButtonElement;
  private one = el("div", "form");
  private many = el("div", "form");
  private drawn = "";
  private swap: (i: number, from: HTMLElement) => void;
  constructor(private host: Host, shop: Shop) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the picture shows") : null;
    this.wide = across(host, shop, "figure");
    this.beside = act("Add a picture beside it", () => shop.picture(this.beside, "", (n) => { const s = host.src(), p = readPics(s); if (p) host.put(setPics(s, [...p, { name: n, opts: "" }]), "input"); this.sync(); }));
    this.swap = (i, from) => shop.picture(from, readPics(host.src())?.[i].name ?? "", (n) => { const p = readPics(host.src()); if (p) this.lay(p.map((x, k) => (k === i ? { ...x, name: n } : x))); });
    const change = act("Change", () => shop.picture(change, this.name.textContent ?? "", (n) => { const s = host.src(), p = readPicture(s); if (p) host.put(s.slice(0, p.name.from) + n + s.slice(p.name.to), "input"); this.focus(); }));
    change.setAttribute("aria-label", "Change the picture");
    this.range.type = "range"; this.range.min = "10"; this.range.max = "100"; this.range.step = "5"; this.range.setAttribute("aria-label", "Width");
    this.range.oninput = () => { host.put(setShare(host.src(), Number(this.range.value) / 100), "input.control"); this.sync(); };
    const snap = ([["Third", 0.33], ["Half", 0.5], ["Three quarters", 0.75], ["Full", 1]] as const).map(([name, v]) => { const b = act(name, () => { host.put(setShare(host.src(), v), "input.control"); this.sync(); }); b.className = ""; b.dataset.v = String(v); return b; });
    this.snaps = el("div", "seg", ...snap); this.snaps.setAttribute("role", "group"); this.snaps.setAttribute("aria-label", "Width");
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), this.one, this.many, this.beside, this.wide.dom);
    this.one.append(el("div", "p-row", this.name, change), el("div", "width", el("label", "p-row", this.size, this.range), this.snaps));
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  sync() {
    const s = this.host.src(), p = readPicture(s), all = readPics(s);
    if ((!p && !all) || (this.caption && !this.caption.sync())) return false;
    this.beside.hidden = !all || all.length > 5; this.beside.textContent = all && all.length > 1 ? "Add another" : "Add a picture beside it";
    this.one.hidden = !p; this.many.hidden = !!p; this.wide.sync();
    if (!p) { this.row(all!); return true; }
    this.name.textContent = s.slice(p.name.from, p.name.to); this.name.title = this.name.textContent;
    this.range.value = String(Math.round((p.share ?? 1) * 100)); this.size.textContent = p.share === null ? "At its own size" : p.share === 1 ? "Full width" : `${Math.round(p.share * 100)}% of the width`;
    for (const b of this.snaps.children as Iterable<HTMLElement> & HTMLCollection) b.setAttribute("aria-pressed", String(Math.abs(Number(b.dataset.v) - (p.share ?? 0)) < 0.004));
    this.wide.sync();
    return true;
  }
  private lay(want: { name: string; opts: string }[]) { this.host.put(setPics(this.host.src(), want), "input"); this.sync(); }
  /** Several pictures, in the order they are printed. */
  private row(all: Pic[]) {
    const now = all.map((p) => p.name).join("|");
    if (now === this.drawn && this.many.childElementCount) return;
    this.drawn = now;
    const move = (i: number, by: number) => { const a = [...all]; [a[i], a[i + by]] = [a[i + by], a[i]]; this.lay(a); (this.many.querySelectorAll<HTMLElement>(".pc")[i + by]?.querySelector("button") as HTMLElement | null)?.focus({ preventScroll: true }); };
    const small = (t: string, says: string, off: boolean, f: () => void) => { const b = el("button", "", t); b.type = "button"; b.title = says; b.setAttribute("aria-label", says); b.disabled = off; b.onclick = f; return b; };
    this.many.replaceChildren(el("div", "pcs", ...all.map((p, i) => {
      const base = p.name.split("/").pop()!, pic = el("button", "thumb", thumb(p.name, null));
      pic.type = "button"; pic.title = `Change ${p.name}`; pic.setAttribute("aria-label", `Change ${base}`); pic.onclick = () => this.swap(i, pic);
      return el("div", "pc", pic, el("span", "path", base), el("div", "tools", small("←", `Move ${base} earlier`, i === 0, () => move(i, -1)), small("→", `Move ${base} later`, i === all.length - 1, () => move(i, 1)), small("×", `Remove ${base}`, false, () => this.lay(all.filter((_, k) => k !== i)))));
    })));
  }
  focus() { if (this.caption) this.caption.focus(); else if (this.one.hidden) this.many.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }); else this.range.focus({ preventScroll: true }); }
  destroy() { this.caption?.destroy(); }
}

// --- diagrams ---
const DIAGRAM = /(?<!\\)%.*|\\diagram[ \t]*\{([^{}\n]*)\}/g;
/** Where the name is, if the figure draws exactly one diagram from the file. */
export function readDiagram(s: string): Span | null {
  const all = [...s.matchAll(DIAGRAM)].filter((m) => m[1] !== undefined);
  if (all.length !== 1 || /\\includegraphics|\\begin\{tikzpicture\}/.test(s)) return null;
  const to = all[0].index + all[0][0].length - 1;
  return { from: to - all[0][1].length, to };
}
export class DiagramForm implements Form {
  readonly dom = el("div", "form pic-form");
  private caption: Piece | null;
  private name = el("span", "path");
  private wide;
  constructor(private host: Host, shop: Shop) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the diagram shows") : null;
    this.wide = across(host, shop, "figure");
    const edit = act("Edit", () => shop.diagram(this.name.textContent!, null)), change = act("Change", () => shop.diagram(this.name.textContent!, (n) => { const s = host.src(), p = readDiagram(s); if (p) host.put(s.slice(0, p.from) + n + s.slice(p.to), "input"); this.sync(); }));
    edit.setAttribute("aria-label", "Edit the diagram"); change.setAttribute("aria-label", "Use another diagram");
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), el("div", "p-row dg-row", this.name, edit, change), this.wide.dom);
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  sync() {
    const s = this.host.src(), p = readDiagram(s);
    if (!p || (this.caption && !this.caption.sync())) return false;
    this.name.textContent = s.slice(p.from, p.to); this.wide.sync();
    return true;
  }
  focus() { if (this.caption) this.caption.focus(); else this.dom.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }); }
  destroy() { this.caption?.destroy(); }
}

// --- graphs ---
const words = (s: string) => decode(s, "text").text, latex = (s: string) => encode(s, "text", "{");
export class GraphForm implements Form {
  readonly dom = el("div", "form graph-form");
  private caption: Piece | null;
  private lines = el("div", "series");
  private syncs: ((p: Plot, s: string) => void)[] = [];
  private shape = "";
  private grid = check("Draw grid lines behind the graph", (yes) => this.put(axisOption(this.host.src(), "grid", yes ? "major" : "none")));
  private axes;
  constructor(private host: Host) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the graph shows") : null;
    this.axes = [this.axis("x", "Horizontal axis"), this.axis("y", "Vertical axis")];
    const add = (coords: boolean) => () => { this.put(addSeries(host.src(), coords)); this.sync(); [...this.lines.querySelectorAll<HTMLElement>(".line")].at(-1)?.querySelector<HTMLElement>(".points input, .body textarea")?.focus({ preventScroll: true }); };
    this.dom.append(el("h3", "g-head", "What is drawn"), this.lines, el("p", "adds", act("Add points", add(true)), act("Add a formula", add(false))), ...(this.caption ? [row("Caption", this.caption.dom)] : []), el("details", "g-more", el("summary", "", "Axes and grid"), ...this.axes.map((a) => a.dom), el("p", "p-note", "Leave a number empty to fit the data."), this.grid.dom));
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  private put(s: string) { if (s !== this.host.src()) { this.host.put(s, "input.control"); this.sync(); } }
  /** Everything about one axis: its name, where it starts and ends, how often it has a number, and its scale. */
  private axis(k: Side, title: string) {
    const host = this.host, now = () => readPlot(host.src()), bad = el("p", "p-note"), num = (t: string) => t.trim().replace("−", "-"), tidy = (v: number) => String(Number(v.toPrecision(4)));
    const label = field("Name", () => words(now()?.[`${k}label`] ?? ""), (t) => this.put(axisOption(host.src(), `${k}label`, t.trim() ? `{${latex(t)}}` : null)));
    const say = (t: string) => { bad.textContent = t; bad.classList.toggle("bad", !!t); };
    const number = (name: string, key: "min" | "max" | "step", option: string) => field(name, () => now()?.set[k][key] ?? "", (raw) => {
      const t = num(raw), v = Number(t), p = now();
      if (!t) { say(""); this.put(axisOption(host.src(), option, null)); return; }
      if (!p || !Number.isFinite(v)) { say(`“${raw.trim()}” isn’t a number.`); return; }
      const lo = key === "min" ? v : p[`${k}min`], hi = key === "max" ? v : p[`${k}max`];
      if (key === "step" ? v <= 0 : lo >= hi) { say(key === "step" ? "The step has to be more than zero." : "The axis has to end at a larger number than it starts."); return; }
      if (key === "min" && v <= 0 && p.set[k].log) { say("A logarithmic axis has to start above zero."); return; }
      say(""); this.put(axisOption(host.src(), option, t));
    });
    const from = number("From", "min", `${k}min`), to = number("To", "max", `${k}max`), step = number("A number every", "step", `${k}tick distance`);
    const kinds = ([["Even", false, "Equal distances are equal amounts"], ["Logarithmic", true, "Each step along the axis is ten times the one before"]] as const).map(([name, log, why]) => { const b = el("button", "", name); b.type = "button"; b.title = why; b.setAttribute("role", "radio"); b.onclick = () => { let s = axisOption(host.src(), `${k}mode`, log ? "log" : null); if (log && Number(now()?.set[k].min || 1) <= 0) s = axisOption(s, `${k}min`, null); if (readPlot(s)) { say(""); this.put(s); } else say("A logarithmic axis needs values above zero."); }; return { b, log }; });
    const seg = el("div", "seg", ...kinds.map((x) => x.b)); seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", `${title}: spacing`);
    seg.onkeydown = (e) => { if (/^Arrow/.test(e.key)) { e.preventDefault(); const o = kinds.find((x) => x.b !== document.activeElement)!.b; o.click(); o.focus(); } };
    const dom = el("fieldset", "axis", el("legend", "", title), label.dom, el("div", "g-nums", from.dom, to.dom, step.dom), el("div", "g-scale", el("span", "", "Spacing"), seg), bad);
    return { dom, sync: () => {
      const p = now(); if (!p) return;
      for (const f of [label, from, to, step]) f.sync();
      from.i.placeholder = tidy(p[`${k}min`]); to.i.placeholder = tidy(p[`${k}max`]);
      const at = marks(p[`${k}min`], p[`${k}max`], p.set[k]); step.i.placeholder = p.set[k].list ? "Listed" : at.length > 1 ? tidy(at[1] - at[0]) : ""; step.dom.hidden = p.set[k].log;
      for (const x of kinds) { x.b.setAttribute("aria-checked", String(x.log === p.set[k].log)); x.b.tabIndex = x.log === p.set[k].log ? 0 : -1; }
    } };
  }
  sync() {
    const s = this.host.src(), p = readPlot(s);
    if (!p || (this.caption && !this.caption.sync())) return false;
    this.axes.forEach((a) => a.sync());
    this.grid.i.checked = p.grid;
    const shape = p.series.map((q) => (q.coords ? "c" : "f")).join("");
    if (shape !== this.shape) { this.shape = shape; this.syncs = []; this.lines.replaceChildren(...p.series.map((_, k) => this.line(k, p.series.length > 1))); }
    this.syncs.forEach((f) => f(p, s));
    return true;
  }
  /** Pasted columns: the first is across, and each one after it is a line of its own. */
  private columns(k: number, rows: string[][]) {
    const head = rows[0].slice(1).some((c) => c && !isNumber(c)), data = head ? rows.slice(1) : rows, num = (c: string) => c.replace("−", "-").replace(/[^\d.eE+-]/g, "");
    let s = this.host.src(), at = k;
    for (let c = 1; c < rows[0].length; c++) {
      const pairs = data.map((r): [string, string] => [num(r[0]), num(r[c])]).filter((x) => x.every((v) => v && Number.isFinite(Number(v))));
      if (!pairs.length) continue;
      if (c > 1) { s = addSeries(s, true); at = (readPlot(s)?.series.length ?? 1) - 1; }
      s = setPairs(s, at, pairs);
      if (head && rows[0][c]) s = setLegend(s, at, rows[0][c]);
    }
    this.put(s);
  }
  private line(k: number, more: boolean): HTMLElement {
    const host = this.host, now = () => readPlot(host.src())?.series[k], coords = !!now()?.coords, key = el("span", `swatch c${Math.min(k, 3)}`), bad = el("p", "p-note");
    const name = field("Name on the graph", () => words(now()?.name ?? ""), (t) => this.put(setLegend(host.src(), k, latex(t))), "half"); name.i.placeholder = "None";
    const show = check("Show it in the graph", (yes) => this.put(seriesOption(host.src(), k, "draw", yes ? null : "none"))), join = check("Join the points with a line", (yes) => this.put(seriesOption(host.src(), k, "only marks", yes ? null : "")));
    const body = el("textarea"), points = new Points((w) => this.put(setPairs(host.src(), k, w)), (rows) => this.columns(k, rows)), hold = (t: string) => { bad.textContent = t; bad.classList.toggle("bad", !!t); };
    body.rows = 1; body.spellcheck = false;
    const box = el("section", "line", el("div", "line-top", key, name.dom, ...(more ? [act("Remove", () => this.put(dropSeries(host.src(), k)))] : [])));
    if (coords) {
      box.append(points.dom);
      this.syncs.push((p, s) => points.set(pairsOf(s, p.series[k]).map((x) => [x.x, x.y]), words(p.xlabel ?? "") || "x", words(p.ylabel ?? "") || "y"));
    } else {
      const range = field("For x from", () => (now()?.domain ?? "").replace(":", " to "), (t) => { const m = /^\s*(-?[\d.]+)\s*(?:to|:|–)\s*(-?[\d.]+)\s*$/.exec(t); if (m && Number(m[1]) < Number(m[2])) this.put(seriesOption(host.src(), k, "domain", `${m[1]}:${m[2]}`)); }, "half");
      body.oninput = () => { const f = formula(body.value); hold(f ? (/sin|cos|tan/.test(body.value) ? "Angles are in degrees." : "") : "Couldn’t read this formula. Try x^2 / 10"); bad.classList.toggle("bad", !f); if (f) this.put(setBody(host.src(), k, body.value.trim())); };
      box.append(el("div", "pair", el("label", "f body half", el("span", "", "Formula, using x"), body), range.dom));
      this.syncs.push((p, s) => { const q = p.series[k]; if (document.activeElement !== body) { body.value = s.slice(q.body.from, q.body.to).trim(); hold(""); } range.sync(); });
    }
    box.append(bad, el("div", "checks", show.dom, ...(coords ? [join.dom] : [])));
    this.syncs.push((p) => { name.sync(); show.i.checked = !p.series[k].hidden; join.i.checked = !p.series[k].marks; });
    return box;
  }
  focus(fresh: boolean) {
    const b = this.lines.querySelector<HTMLInputElement | HTMLTextAreaElement>(".points input, .body textarea");
    if (fresh && b) { b.focus({ preventScroll: true }); b.select(); } else if (this.caption) this.caption.focus(); else b?.focus({ preventScroll: true });
  }
  destroy() { this.caption?.destroy(); }
}

// --- cross-references ---
export class RefForm implements Form {
  readonly dom = el("div", "form ref-form");
  private list: Chooser;
  constructor(private host: Host, shop: Shop, done: (t: Target) => void) {
    this.list = targetList({ doc: () => host.doc(), text: () => shop.text(), here: () => host.at(), now: () => this.keys(), done, foot: "Choose what to refer to" });
    this.dom.append(this.list.dom);
  }
  private keys() { return /\{([^}]*)\}\s*$/.exec(this.host.src())?.[1].split(",").map((k) => k.trim()) ?? []; }
  private had = "";
  sync() { const k = this.keys(); if (k.join() !== this.had) { this.had = k.join(); this.list.fill(undefined, true); } return k.length < 2; }
  focus() { this.list.input.focus({ preventScroll: true }); }
  destroy() {}
}
