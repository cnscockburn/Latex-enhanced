/** The right column's inputs, one for each kind of element. Each is a view of the element's LaTeX: it reads the source and hands it back changed. */
import { encode, decode } from "./bibtext";
import { Chooser, fits } from "./chooser";
import { captionSpan, targets, twoColumns, type Target } from "./elements";
import { addCol, addRow, align, dropCol, dropRow, fill, readGrid, type Grid } from "./grid";
import { closeBrace, type Span } from "./parse";
import { Piece, safe, type Host } from "./piece";
import { addSeries, axisOption, dropSeries, formula, pairsOf, readPairs, readPlot, seriesOption, setBody, setLegend, setPairs, type Plot } from "./plot";
import { el, math, richText } from "./render";
import { find, GROUPS, type Symbol } from "./symbols";

export interface Form {
  dom: HTMLElement;
  /** False once the source has become something this form can't show. */
  sync(): boolean;
  /** `fresh`: the element has only just been added. */
  focus(fresh: boolean): void;
  destroy(): void;
}
export interface Shop { text(): string; /** Opens the picture list beside a button; calls back with the one picked. */ picture(from: HTMLElement, now: string, done: (name: string) => void): void }

const act = (t: string, f: () => void) => { const b = el("button", "act", t); b.type = "button"; b.onclick = f; return b; };
const row = (name: string, ...kids: Node[]) => el("div", "f", el("span", "", name), ...kids);
function check(name: string, on: (yes: boolean) => void) {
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
const undoKeys = (n: HTMLElement, host: Host, after: () => void) => n.addEventListener("keydown", (e) => {
  const z = e.key.toLowerCase(), t = e.target as HTMLElement;
  if (t.closest(".cm-editor") || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (z === "z" || z === "y") { e.preventDefault(); t.blur?.(); if (z === "y" || e.shiftKey) host.redo(); else host.undo(); after(); if (t.isConnected) t.focus({ preventScroll: true }); }
  else if (e.key === "Enter") { e.preventDefault(); host.done(); }
});
const finish = (host: Host) => [{ key: "Enter", run: () => { host.done(); return true; } }];
const caption = (host: Host, ghost: string) => new Piece(host, { span: captionSpan, label: "Caption", words: true, ghost, keys: finish(host) });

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
      span: shell, trim: true, label: display ? "Equation, LaTeX" : "Maths, LaTeX", cls: "formula", change: () => this.suggest(),
      keys: [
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
      this.number.i.checked = /^[a-z]+$/.test(x.env); this.number.i.disabled = used; this.number.dom.title = used ? "The text refers to this equation by its number" : "";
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
    if (list.length) { this.palette.replaceChildren(el("div", "sym-tabs", el("span", "quiet", "Tab puts in the first")), el("div", "chips named", ...list.map(chip))); return; }
    const tabs = GROUPS.map((g, i) => { const b = el("button", "", g.name); b.type = "button"; b.setAttribute("aria-pressed", String(i === this.group)); b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { this.group = i; this.draw(); }; return b; });
    this.palette.replaceChildren(el("div", "sym-tabs", ...tabs), el("div", `chips${this.group ? "" : " tall"}`, ...GROUPS[this.group].list.map(chip)));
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
function across(host: Host, shop: Shop, kind: "figure" | "table") {
  const c = check("Across both columns", (yes) => host.put(host.src().replace(new RegExp(`\\\\(begin|end)\\{${kind}\\*?\\}`, "g"), (_, x) => `\\${x}{${kind}${yes ? "*" : ""}}`), "input"));
  c.dom.hidden = !new RegExp(`^\\\\begin\\{${kind}\\*?\\}`).test(host.src()) || !twoColumns(shop.text(), host.doc());
  return { dom: c.dom, sync: () => { c.i.checked = host.src().startsWith(`\\begin{${kind}*}`); } };
}

// --- tables ---
const ICON = { l: "M3 5h14M3 10h8M3 15h11", c: "M3 5h14M6 10h8M4.5 15h11", r: "M3 5h14M9 10h8M6 15h11" };
const icon = (d: string) => { const t = el("template"); t.innerHTML = `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="${d}"/></svg>`; return t.content.firstChild!; };
export class TableForm implements Form {
  readonly dom = el("div", "form table-form");
  private caption: Piece | null;
  private table = el("table", "grid");
  private tools = el("div", "tools");
  private piece: Piece | null = null;
  private at = { r: 0, c: 0 };
  private shape = "";
  private wide;
  constructor(private host: Host, shop: Shop) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the table shows") : null;
    this.wide = across(host, shop, "table");
    const tool = (name: string, f: () => void, face: Node | string = name) => { const b = el("button", "", face); b.type = "button"; b.setAttribute("aria-label", name); b.title = name; b.onmousedown = (e) => e.preventDefault(); b.onclick = f; return b; };
    this.tools.setAttribute("role", "toolbar"); this.tools.setAttribute("aria-label", "This row and column");
    this.tools.append(
      ...(["l", "c", "r"] as const).map((a) => { const b = tool(`Align the column ${{ l: "left", c: "centre", r: "right" }[a]}`, () => this.change((s) => align(s, this.at.c, a)), icon(ICON[a])); b.dataset.al = a; return b; }),
      el("span", "gapp"), el("span", "quiet", "Row"), tool("Add a row below", () => this.change((s) => addRow(s, this.at.r), 1), "Add"), tool("Delete this row", () => this.change((s) => dropRow(s, this.at.r)), "Delete"),
      el("span", "gapp"), el("span", "quiet", "Column"), tool("Add a column to the right", () => this.change((s) => addCol(s, this.at.c), 0, 1), "Add"), tool("Delete this column", () => this.change((s) => dropCol(s, this.at.c)), "Delete"),
    );
    this.table.setAttribute("role", "grid"); this.table.setAttribute("aria-label", "Cells");
    this.table.addEventListener("focusout", (e) => { if (!this.table.contains(e.relatedTarget as Node | null)) this.leave(); });
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), el("div", "sheet", this.table), this.tools, el("p", "quiet hint", "Tab moves on, and adds a row at the end. You can paste cells from a spreadsheet."), this.wide.dom);
    this.sync();
  }
  sync() {
    const src = this.host.src(), g = readGrid(src);
    if (!g || (this.caption && !this.caption.sync())) return false;
    this.wide.sync();
    const shape = `${g.rows.map((r) => r.cells.length).join()}|${g.cols.map((c) => c.al).join("")}|${g.head}`;
    if (shape !== this.shape) { this.shape = shape; this.build(g); }
    else if (this.piece && !this.piece.sync()) this.leave();
    g.rows.forEach((r, i) => r.cells.forEach((c, j) => { if (!this.piece || this.at.r !== i || this.at.c !== j) this.paint(this.cell(i, j), src.slice(c.from, c.to)); }));
    this.mark(g);
    return true;
  }
  private cell(r: number, c: number) { return this.table.rows[r]?.cells[c]; }
  private paint(td: HTMLElement | undefined, src: string) { if (!td || (td.dataset.src === src && td.childNodes.length)) return; td.dataset.src = src; td.replaceChildren(richText(/^[-+][\d.]+$/.test(src) ? src.replace("-", "−") : src, this.host.doc())); }
  private build(g: Grid) {
    this.drop();
    this.table.replaceChildren(el("tbody", "", ...g.rows.map((r, i) => el("tr", !i && g.head ? "head" : "", ...r.cells.map((_, j) => {
      const td = el("td");
      td.setAttribute("role", "gridcell"); td.tabIndex = i || j ? -1 : 0; td.style.textAlign = ({ r: "right", c: "center", S: "right" } as Record<string, string>)[g.cols[j].al] ?? "left";
      td.onmousedown = (e) => { if (!td.contains(this.piece?.dom ?? null)) { e.preventDefault(); this.edit(i, j); } };
      td.onfocus = () => this.edit(i, j);
      return td;
    })))));
  }
  private mark(g: Grid) {
    this.at.r = Math.min(this.at.r, g.rows.length - 1); this.at.c = Math.min(this.at.c, g.rows[this.at.r].cells.length - 1);
    for (const b of this.tools.querySelectorAll<HTMLButtonElement>("[data-al]")) { b.setAttribute("aria-pressed", String(b.dataset.al === g.cols[this.at.c].al)); b.disabled = !/^[lcr]$/.test(g.cols[this.at.c].al); }
  }
  private drop() { const p = this.piece; this.piece = null; p?.destroy(); }
  /** Puts the cell back to how it prints. */
  private leave() {
    if (!this.piece) return;
    const { r, c } = this.at, td = this.cell(r, c), src = this.host.src(), x = readGrid(src)?.rows[r]?.cells[c];
    this.drop();
    if (td) { td.classList.remove("on"); delete td.dataset.src; this.paint(td, x ? src.slice(x.from, x.to) : ""); }
  }
  private edit(r: number, c: number, all = false) {
    const td = this.cell(r, c);
    if (!td || (this.piece && this.at.r === r && this.at.c === c)) return;
    this.leave();
    this.at = { r, c };
    const go = (dr: number, dc: number, select = false) => () => this.step(dr, dc, select), edge = (end: boolean, f: () => boolean) => () => { const v = this.piece!.view, s = v.state.selection.main; return s.empty && s.head === (end ? v.state.doc.length : 0) ? f() : false; };
    this.piece = new Piece(this.host, {
      span: (s) => { const x = readGrid(s)?.rows[r]?.cells[c]; return x ?? null; }, trim: true, label: `Row ${r + 1}, column ${c + 1}`, words: true,
      keys: [
        { key: "Tab", run: go(0, 1, true) }, { key: "Shift-Tab", run: go(0, -1, true) }, { key: "Enter", run: go(1, 0, true) }, { key: "Shift-Enter", run: go(-1, 0, true) }, { key: "ArrowDown", run: go(1, 0) }, { key: "ArrowUp", run: go(-1, 0) },
        { key: "ArrowRight", run: edge(true, go(0, 1)) }, { key: "ArrowLeft", run: edge(false, go(0, -1)) },
      ],
      paste: (t) => {
        if (!/[\t\n]/.test(t.trimEnd())) return false;
        const data = t.replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map((x) => safe(x.trim())));
        this.leave(); this.host.put(fill(this.host.src(), r, c, data), "input.paste"); this.sync(); this.edit(r, c);
        return true;
      },
    });
    td.classList.add("on"); td.replaceChildren(this.piece.dom);
    this.piece.focus(all);
    td.scrollIntoView({ block: "nearest", inline: "nearest" });
    const g = readGrid(this.host.src()); if (g) this.mark(g);
  }
  private step(dr: number, dc: number, select: boolean): boolean {
    const g = readGrid(this.host.src());
    if (!g) return true;
    let r = this.at.r + dr, c = this.at.c + dc;
    if (c >= g.rows[this.at.r].cells.length) { r++; c = 0; } else if (c < 0) { r--; c = g.cols.length - 1; }
    if (r < 0) { if (dc && select) this.caption?.focus(); return true; }
    if (r >= g.rows.length) { if (!select || g.rows[g.rows.length - 1].cells.every((x) => x.from === x.to)) return true; this.host.put(addRow(this.host.src(), g.rows.length - 1), "input"); this.sync(); }
    this.edit(r, c, select);
    return true;
  }
  private change(f: (s: string) => string, dr = 0, dc = 0) {
    const { r, c } = this.at, s = this.host.src(), next = f(s);
    if (next === s) return;
    this.leave(); this.host.put(next, "input"); this.sync();
    const g = readGrid(next)!, y = Math.min(r + dr, g.rows.length - 1);
    this.edit(y, Math.min(c + dc, g.rows[y].cells.length - 1));
  }
  focus() { this.edit(0, 0); }
  destroy() { this.drop(); this.caption?.destroy(); }
}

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
  private wide;
  constructor(private host: Host, shop: Shop) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the picture shows") : null;
    this.wide = across(host, shop, "figure");
    const change = act("Change", () => shop.picture(change, this.name.textContent ?? "", (n) => { const s = host.src(), p = readPicture(s); if (p) host.put(s.slice(0, p.name.from) + n + s.slice(p.name.to), "input"); this.focus(); }));
    change.setAttribute("aria-label", "Change the picture");
    this.range.type = "range"; this.range.min = "10"; this.range.max = "100"; this.range.step = "5"; this.range.setAttribute("aria-label", "Width");
    this.range.oninput = () => { host.put(setShare(host.src(), Number(this.range.value) / 100), "input.control"); this.sync(); };
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), el("div", "p-row", this.name, change), el("label", "p-row", this.size, this.range), this.wide.dom);
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  sync() {
    const s = this.host.src(), p = readPicture(s);
    if (!p || (this.caption && !this.caption.sync())) return false;
    this.name.textContent = s.slice(p.name.from, p.name.to); this.name.title = this.name.textContent;
    this.range.value = String(Math.round((p.share ?? 1) * 100)); this.size.textContent = p.share === null ? "At its own size" : p.share === 1 ? "Full width" : `${Math.round(p.share * 100)}% of the width`;
    this.wide.sync();
    return true;
  }
  focus() { if (this.caption) this.caption.focus(); else this.range.focus({ preventScroll: true }); }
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
  private range = el("input");
  private far = el("span");
  private grid = check("Grid lines", (yes) => this.put(axisOption(this.host.src(), "grid", yes ? "major" : "none")));
  private axes;
  constructor(private host: Host) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the graph shows") : null;
    const label = (name: string, key: "xlabel" | "ylabel") => field(name, () => words(readPlot(host.src())?.[key] ?? ""), (t) => this.put(axisOption(host.src(), key, t.trim() ? `{${latex(t)}}` : null)), "half");
    this.axes = [label("Across", "xlabel"), label("Up", "ylabel")];
    this.range.type = "range"; this.range.oninput = () => this.put(axisOption(host.src(), "xmax", this.range.value));
    const add = (coords: boolean) => () => { this.put(addSeries(host.src(), coords)); this.sync(); [...this.lines.querySelectorAll<HTMLElement>(".body textarea")].at(-1)?.focus({ preventScroll: true }); };
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), el("div", "pair", ...this.axes.map((a) => a.dom)), this.lines, el("p", "adds", act("Add points", add(true)), act("Add a formula", add(false))), el("label", "p-row", this.far, this.range), this.grid.dom);
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  private put(s: string) { if (s !== this.host.src()) { this.host.put(s, "input.control"); this.sync(); } }
  sync() {
    const s = this.host.src(), p = readPlot(s);
    if (!p || (this.caption && !this.caption.sync())) return false;
    this.axes.forEach((a) => a.sync());
    const step = Number((10 ** Math.floor(Math.log10(((p.dataMax - p.dataMin) || 1) / 10))).toPrecision(3));
    this.range.min = String(Number((p.xmin + step).toPrecision(6))); this.range.max = String(Math.max(p.dataMax, p.xmax)); this.range.step = String(step); this.range.value = String(p.xmax);
    this.far.textContent = `Up to ${Number(p.xmax.toPrecision(6))}`;
    this.range.setAttribute("aria-label", `Right-hand end of the horizontal axis${p.xlabel ? `, ${words(p.xlabel)}` : ""}`);
    this.grid.i.checked = p.grid;
    const shape = p.series.map((q) => (q.coords ? "c" : "f")).join("");
    if (shape !== this.shape) { this.shape = shape; this.syncs = []; this.lines.replaceChildren(...p.series.map((_, k) => this.line(k, p.series.length > 1))); }
    this.syncs.forEach((f) => f(p, s));
    return true;
  }
  private line(k: number, more: boolean): HTMLElement {
    const host = this.host, now = () => readPlot(host.src())?.series[k], coords = !!now()?.coords, key = el("span", `swatch c${Math.min(k, 3)}`), bad = el("p", "p-note");
    const name = field("Name", () => words(now()?.name ?? ""), (t) => this.put(setLegend(host.src(), k, latex(t))), "half");
    const show = check("Show", (yes) => this.put(seriesOption(host.src(), k, "draw", yes ? null : "none"))), join = check("Joined up", (yes) => this.put(seriesOption(host.src(), k, "only marks", yes ? null : "")));
    const body = el("textarea"), hold = (t: string) => { bad.textContent = t; bad.classList.toggle("bad", !!t); };
    body.rows = 1; body.spellcheck = false;
    const box = el("section", "line", el("div", "line-top", key, name.dom, ...(more ? [act("Remove", () => this.put(dropSeries(host.src(), k)))] : [])));
    if (coords) {
      const same = (s: string) => { const q = now(); return !!q && JSON.stringify(readPairs(body.value)) === JSON.stringify(pairsOf(s, q).map((x) => [x.x, x.y])); };
      body.oninput = () => { const w = readPairs(body.value); hold(w.length ? "" : "Write at least one point, such as 2, 5"); if (w.length) this.put(setPairs(host.src(), k, w)); };
      box.append(el("label", "f body", el("span", "", "Points: across, up"), body));
      this.syncs.push((p, s) => { const q = p.series[k]; if (!same(s) && !bad.textContent) body.value = pairsOf(s, q).map((x) => `${x.x}, ${x.y}`).join("\n"); });
    } else {
      const range = field("Drawn from", () => (now()?.domain ?? "").replace(":", " to "), (t) => { const m = /^\s*(-?[\d.]+)\s*(?:to|:|–)\s*(-?[\d.]+)\s*$/.exec(t); if (m && Number(m[1]) < Number(m[2])) this.put(seriesOption(host.src(), k, "domain", `${m[1]}:${m[2]}`)); }, "half");
      body.oninput = () => { const f = formula(body.value); hold(f ? (/sin|cos|tan/.test(body.value) ? "Angles are in degrees." : "") : "Not finished, or not understood. Try x^2 / 10"); bad.classList.toggle("bad", !f); if (f) this.put(setBody(host.src(), k, body.value.trim())); };
      box.append(el("div", "pair", el("label", "f body half", el("span", "", "Formula in x"), body), range.dom));
      this.syncs.push((p, s) => { const q = p.series[k]; if (document.activeElement !== body) { body.value = s.slice(q.body.from, q.body.to).trim(); hold(""); } range.sync(); });
    }
    box.append(bad, el("div", "checks", show.dom, ...(coords ? [join.dom] : [])));
    this.syncs.push((p) => { name.sync(); show.i.checked = !p.series[k].hidden; join.i.checked = !p.series[k].marks; });
    return box;
  }
  focus(fresh: boolean) {
    const b = this.lines.querySelector<HTMLTextAreaElement>(".body textarea");
    if (fresh && b) { b.focus({ preventScroll: true }); b.select(); } else if (this.caption) this.caption.focus(); else b?.focus({ preventScroll: true });
  }
  destroy() { this.caption?.destroy(); }
}

// --- cross-references ---
const KINDS = ["Figure", "Table", "Equation", "Section"];
const MANY_NAMES: Record<string, string> = { Figure: "Figures", Table: "Tables", Equation: "Equations", Section: "Sections" };
/** A list of everything that can be pointed at. */
export function targetList(host: Pick<Host, "doc">, text: () => string, now: () => string[], done: (t: Target) => void, foot = ""): Chooser {
  let all: Target[] | null = null;
  return new Chooser({ label: "Find a figure, table, equation or section", foot, items: (q) => {
    all ??= targets(text(), host.doc()).sort((a, b) => (KINDS.indexOf(a.kind) + 9) % 9 - (KINDS.indexOf(b.kind) + 9) % 9 || a.pos - b.pos);
    // “fig 3” means Figure 3, and “eq” the equations; anything else is looked for in the words.
    const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean), said = (t: Target) => !!w.length && w.every((x) => t.kind.toLowerCase().startsWith(x) || t.num.toLowerCase() === x), exact = all.filter(said);
    const hits = exact.length && w.some((x) => all!.some((t) => t.kind.toLowerCase().startsWith(x))) ? exact : all.filter((t) => fits(q, `${t.kind} ${t.num} ${t.text} ${t.label ?? ""}`));
    return hits.slice(0, 200).map((t) => ({
      group: MANY_NAMES[t.kind] ?? "Other", name: `${t.kind} ${t.num}`, on: !!t.label && now().includes(t.label), run: () => done(t),
      nodes: () => { const x = el("span", t.maths ? "c-math" : "c-text"); if (t.maths) { const r = math(t.text.replace(/\\\\[\s\S]*(?=\\end)/, ""), false, host.doc()); if (r.html) x.innerHTML = r.html; else x.textContent = t.label ?? ""; } else x.append(richText(t.text, host.doc())); return [el("span", "c-num", t.num), x]; },
    }));
  } });
}
export class RefForm implements Form {
  readonly dom = el("div", "form ref-form");
  private list: Chooser;
  constructor(private host: Host, shop: Shop, done: (t: Target) => void) {
    this.list = targetList(host, () => shop.text(), () => this.keys(), done, "Pick what this should point at");
    this.dom.append(this.list.dom);
  }
  private keys() { return /\{([^}]*)\}\s*$/.exec(this.host.src())?.[1].split(",").map((k) => k.trim()) ?? []; }
  private had = "";
  sync() { const k = this.keys(); if (k.join() !== this.had) { this.had = k.join(); this.list.fill(undefined, true); } return k.length < 2; }
  focus() { this.list.input.focus({ preventScroll: true }); }
  destroy() {}
}
