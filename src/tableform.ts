/** The table input. Click a cell to write, drag a handle to move a row or column, click an edge to add one. */
import { decode } from "./bibtext";
import { captionSpan } from "./elements";
import { across, caption, check, icon, row, undoKeys, type Form, type Shop } from "./forms";
import { addCol, addRow, align, clear, colLeft, dropCol, dropRow, fill, moveCol, moveRow, readGrid, rowAbove, setHead, type Grid } from "./grid";
import { aligns, asTabs, readTable } from "./paste";
import { Piece, type Host } from "./piece";
import { el, richText } from "./render";

const ICON = { l: "M3 5h14M3 10h8M3 15h11", c: "M3 5h14M6 10h8M4.5 15h11", r: "M3 5h14M9 10h8M6 15h11" };
interface Cell { r: number; c: number }
interface Pick { kind: "cells" | "row" | "col"; a: Cell; b: Cell }
/** The cell last clicked in the paper, so that clicking a table opens it at that cell. */
let clicked: Cell & { at: number } = { r: 0, c: 0, at: -1e9 };
addEventListener("pointerdown", (e) => {
  const td = (e.target as Element).closest?.<HTMLTableCellElement>(".o-table td, .o-table th"), tr = td?.closest("tr");
  if (td && tr) clicked = { r: [...tr.closest("table")!.rows].indexOf(tr), c: td.cellIndex, at: performance.now() };
}, true);

const corners = ({ a, b }: Pick): [Cell, Cell] => [{ r: Math.min(a.r, b.r), c: Math.min(a.c, b.c) }, { r: Math.max(a.r, b.r), c: Math.max(a.c, b.c) }];
const plain = (s: string) => decode(s, "text").text;

export class TableForm implements Form {
  readonly dom = el("div", "form table-form");
  private caption: Piece | null;
  private table = el("table", "grid");
  private frame = el("div", "frame");
  private tools = el("div", "tools");
  private hint = el("p", "quiet hint");
  private cells: HTMLTableCellElement[][] = [];
  private rowGrips: HTMLElement[] = [];
  private colGrips: HTMLElement[] = [];
  private piece: Piece | null = null;
  private at: Cell = { r: 0, c: 0 };
  private pick: Pick | null = null;
  private shape = "";
  private wide;
  private head = check("First row is a heading", (yes) => this.change((s) => setHead(s, yes)));

  constructor(private host: Host, shop: Shop) {
    this.caption = captionSpan(host.src()) ? caption(host, "What the table shows") : null;
    this.wide = across(host, shop, "table");
    this.tools.setAttribute("role", "toolbar"); this.tools.setAttribute("aria-label", "Rows and columns");
    this.table.setAttribute("role", "grid"); this.table.setAttribute("aria-label", "Cells"); this.table.tabIndex = -1;
    const more = (cls: string, name: string, f: () => void) => { const b = el("button", `more ${cls}`, "+"); b.type = "button"; b.title = name; b.setAttribute("aria-label", name); b.onmousedown = (e) => e.preventDefault(); b.onclick = f; return b; };
    this.frame.append(this.table,
      more("more-c", "Add a column", () => { const n = this.grid()!.cols.length; this.change((s) => addCol(s, n - 1), { r: 0, c: n }); }),
      more("more-r", "Add a row", () => { const n = this.grid()!.rows.length; this.change((s) => addRow(s, n - 1), { r: n, c: 0 }); }));
    // Checked a moment later: undo, or a look at another window, only borrows the focus.
    this.table.addEventListener("focusout", () => setTimeout(() => { if (this.dom.isConnected && document.hasFocus() && !this.table.contains(document.activeElement) && !this.tools.contains(document.activeElement)) { this.leave(); this.choose(null); } }));
    this.table.addEventListener("keydown", (e) => this.key(e));
    this.table.addEventListener("copy", (e) => this.copy(e)); this.table.addEventListener("cut", (e) => { if (this.copy(e)) this.empty(); });
    this.table.addEventListener("paste", (e) => { if (this.pick && this.paste(e.clipboardData?.getData("text/plain") ?? "", e.clipboardData?.getData("text/html") ?? "", corners(this.pick)[0])) e.preventDefault(); });
    this.dom.append(...(this.caption ? [row("Caption", this.caption.dom)] : []), el("div", "sheet", this.frame), this.tools, this.hint, el("div", "checks", this.head.dom, this.wide.dom));
    undoKeys(this.dom, host, () => this.sync());
    this.sync();
  }
  private grid() { return readGrid(this.host.src()); }
  sync() {
    const src = this.host.src(), g = readGrid(src);
    if (!g || (this.caption && !this.caption.sync())) return false;
    this.wide.sync(); this.head.i.checked = g.head; this.head.i.disabled = g.rows.length < 2;
    const shape = `${g.rows.map((r) => r.cells.length).join()}|${g.cols.map((c) => c.al).join("")}|${g.head}`;
    if (shape !== this.shape) { this.shape = shape; this.build(g); }
    else if (this.piece && !this.piece.sync()) this.leave();
    g.rows.forEach((r, i) => r.cells.forEach((c, j) => { if (!this.piece || this.at.r !== i || this.at.c !== j) this.paint(this.cells[i]?.[j], src.slice(c.from, c.to)); }));
    this.mark(g);
    return true;
  }
  private paint(td: HTMLElement | undefined, src: string) { if (!td || (td.dataset.src === src && td.childNodes.length)) return; td.dataset.src = src; td.replaceChildren(richText(/^[-+][\d.]+$/.test(src) ? src.replace("-", "−") : src, this.host.doc())); }
  private build(g: Grid) {
    this.drop(); this.pick = null;
    const grip = (kind: "row" | "col", k: number) => {
      const b = el("button", "grip"), th = el("th", `g-${kind}`, b), name = `${kind === "row" ? "Row" : "Column"} ${k + 1}`;
      b.type = "button"; b.tabIndex = -1; b.title = "Drag to move, click to select"; b.setAttribute("aria-label", name);
      b.onpointerdown = (e) => { if (!e.button) this.drag(e, kind, k); };
      return th;
    };
    this.colGrips = g.cols.map((_, c) => grip("col", c)); this.rowGrips = g.rows.map((_, r) => grip("row", r));
    this.cells = g.rows.map((r, i) => r.cells.map((_, j) => {
      const td = el("td");
      td.setAttribute("role", "gridcell"); td.tabIndex = i || j ? -1 : 0; td.style.textAlign = ({ r: "right", c: "center", S: "right" } as Record<string, string>)[g.cols[j].al] ?? "left";
      td.onmousedown = (e) => {
        if (e.button) return;
        if (e.shiftKey) { e.preventDefault(); this.select({ kind: "cells", a: this.pick?.a ?? this.at, b: { r: i, c: j } }); return; }
        if (!td.contains(this.piece?.dom ?? null)) { e.preventDefault(); this.edit(i, j); }
        this.sweep({ r: i, c: j });
      };
      td.onfocus = () => { if (!this.pick) this.edit(i, j); };
      return td;
    }));
    this.table.replaceChildren(el("tbody", "", el("tr", "grips", el("th"), ...this.colGrips), ...this.cells.map((r, i) => el("tr", !i && g.head ? "head" : "", this.rowGrips[i], ...r))));
  }
  /** Drawing over several cells selects them. */
  private sweep(from: Cell) {
    const over = (e: PointerEvent) => {
      const c = this.under(e.clientX, e.clientY);
      if (c && (this.pick || c.r !== from.r || c.c !== from.c)) { e.preventDefault(); getSelection()?.removeAllRanges(); this.select({ kind: "cells", a: from, b: c }); }
    };
    addEventListener("pointermove", over); addEventListener("pointerup", () => removeEventListener("pointermove", over), { once: true });
  }
  private under(x: number, y: number): Cell | null {
    const td = document.elementFromPoint(x, y)?.closest("td");
    for (let r = 0; r < this.cells.length; r++) { const c = this.cells[r].indexOf(td as HTMLTableCellElement); if (c >= 0) return { r, c }; }
    return null;
  }
  private whole(kind: "row" | "col", k: number): Pick { const g = this.grid()!; return kind === "row" ? { kind, a: { r: k, c: 0 }, b: { r: k, c: g.cols.length - 1 } } : { kind, a: { r: 0, c: k }, b: { r: g.rows.length - 1, c: k } }; }
  /** A handle: click it to select its row or column, drag it to move that somewhere else. */
  private drag(e: PointerEvent, kind: "row" | "col", k: number) {
    e.preventDefault();
    this.select(this.whole(kind, k));
    const grips = kind === "row" ? this.rowGrips : this.colGrips, line = el("div", `drop ${kind}`);
    let to = k, moved = false;
    const move = (m: PointerEvent) => {
      const p = kind === "row" ? m.clientY : m.clientX, from = kind === "row" ? e.clientY : e.clientX;
      if (!moved && Math.abs(p - from) < 5) return;
      if (!moved) { moved = true; this.frame.append(line); this.frame.classList.add("moving"); }
      const box = this.frame.getBoundingClientRect(), rects = grips.map((x) => x.getBoundingClientRect());
      const mid = (r: DOMRect) => (kind === "row" ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2), gap = rects.filter((r) => mid(r) < p).length;
      const edge = gap < rects.length ? rects[gap][kind === "row" ? "top" : "left"] : rects.at(-1)![kind === "row" ? "bottom" : "right"];
      line.style[kind === "row" ? "top" : "left"] = `${edge - box[kind === "row" ? "top" : "left"]}px`;
      to = gap > k ? gap - 1 : gap;
    };
    const stop = () => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("keydown", esc, true);
      line.remove(); this.frame.classList.remove("moving");
    };
    const up = () => { stop(); if (moved && to !== k) this.move(kind, k, to); };
    const esc = (x: KeyboardEvent) => { if (x.key === "Escape") { x.preventDefault(); x.stopPropagation(); stop(); } };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("keydown", esc, true);
  }
  private move(kind: "row" | "col", from: number, to: number) {
    this.host.put((kind === "row" ? moveRow : moveCol)(this.host.src(), from, to), "input"); this.sync();
    this.select(this.whole(kind, to));
  }
  private select(p: Pick) { this.leave(); this.at = { ...p.a }; this.choose(p); this.table.focus({ preventScroll: true }); }
  private choose(p: Pick | null) { this.pick = p; const g = this.grid(); if (g) this.mark(g); }
  /** Shows what is selected, and only the actions that go with it. */
  private mark(g: Grid) {
    this.at.r = Math.min(this.at.r, g.rows.length - 1); this.at.c = Math.min(this.at.c, g.rows[this.at.r].cells.length - 1);
    const p = this.pick, [a, b] = p ? corners(p) : [this.at, this.at], live = !!p || !!this.piece, inside = (r: number, c: number) => a.r <= r && r <= b.r && a.c <= c && c <= b.c;
    this.cells.forEach((row, r) => row.forEach((td, c) => { td.classList.toggle("in", !!p && inside(r, c)); if (p) td.setAttribute("aria-selected", String(inside(r, c))); else td.removeAttribute("aria-selected"); }));
    this.rowGrips.forEach((x, r) => { x.classList.toggle("near", live && a.r <= r && r <= b.r); x.classList.toggle("on", p?.kind === "row" && r === a.r); });
    this.colGrips.forEach((x, c) => { x.classList.toggle("near", live && a.c <= c && c <= b.c); x.classList.toggle("on", p?.kind === "col" && c === a.c); });
    const cols = g.cols.slice(a.c, b.c + 1), kind = p?.kind ?? "cell", key = `${kind}|${a.r},${a.c},${b.r},${b.c}|${g.rows.length}x${g.cols.length}|${cols.map((c) => c.al).join("")}`;
    if (this.tools.dataset.key === key) return;
    this.tools.dataset.key = key;
    const tool = (name: string, f: () => void, face?: Node, off = false) => { const x = el("button", "", face ?? name); x.type = "button"; x.disabled = off; if (face) { x.title = name; x.setAttribute("aria-label", name); } x.onmousedown = (e) => e.preventDefault(); x.onclick = f; return x; };
    const lined = (["l", "c", "r"] as const).map((v) => { const x = tool(`Align ${{ l: "left", c: "centre", r: "right" }[v]}`, () => this.change((s) => { for (let c = a.c; c <= b.c; c++) s = align(s, c, v); return s; }, undefined, true), icon(ICON[v]), cols.some((c) => !/^[lcr]$/.test(c.al))); x.setAttribute("aria-pressed", String(cols.every((c) => c.al === v))); return x; });
    const n = (b.r - a.r + 1) * (b.c - a.c + 1), label = kind === "row" ? `Row ${a.r + 1}` : kind === "col" ? `Column ${a.c + 1}` : kind === "cells" && n > 1 ? `${n} cells` : `Column ${a.c + 1}`;
    this.tools.replaceChildren(el("span", "about", label), ...(kind === "row" ? [] : [el("span", "set", ...lined)]),
      ...(kind === "row" ? [tool("Insert above", () => this.change((s) => rowAbove(s, a.r), { r: a.r, c: 0 })), tool("Insert below", () => this.change((s) => addRow(s, a.r), { r: a.r + 1, c: 0 })), tool("Delete", () => this.remove(), undefined, g.rows.length < 2)]
        : kind === "col" ? [tool("Insert left", () => this.change((s) => colLeft(s, a.c), { r: 0, c: a.c })), tool("Insert right", () => this.change((s) => addCol(s, a.c), { r: 0, c: a.c + 1 })), tool("Delete", () => this.remove(), undefined, g.cols.length < 2)]
        : kind === "cells" ? [tool("Clear", () => this.empty())] : []));
    this.hint.textContent = p ? (kind === "cells" ? "Copy, paste or clear these cells together." : "Drag the handle to move it, or press Alt with an arrow key.") : "Paste a table from a spreadsheet, Word or a web page into any cell. Handles beside the cells move rows and columns.";
  }
  private remove() {
    const p = this.pick;
    if (!p) return;
    const [a] = corners(p), g = this.grid()!;
    if (p.kind === "row" && g.rows.length > 1) this.change((s) => dropRow(s, a.r), { r: Math.min(a.r, g.rows.length - 2), c: 0 });
    else if (p.kind === "col" && g.cols.length > 1) this.change((s) => dropCol(s, a.c), { r: 0, c: Math.min(a.c, g.cols.length - 2) });
  }
  private empty() { if (this.pick) { const [a, b] = corners(this.pick), p = this.pick; this.host.put(clear(this.host.src(), a, b), "delete"); this.sync(); this.choose(p); } }
  private key(e: KeyboardEvent) {
    const p = this.pick;
    if (!p || (e.target as Element).closest(".cm-editor")) return;
    const by = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], g = this.grid()!, [a] = corners(p);
    if (by && e.altKey && p.kind !== "cells") { const k = p.kind === "row" ? a.r : a.c, to = k + (p.kind === "row" ? by[0] : by[1]); if (to !== k && to >= 0 && to < (p.kind === "row" ? g.rows : g.cols).length) this.move(p.kind, k, to); }
    else if (by && e.shiftKey) this.select({ kind: "cells", a: p.a, b: { r: Math.max(0, Math.min(g.rows.length - 1, p.b.r + by[0])), c: Math.max(0, Math.min(g.cols.length - 1, p.b.c + by[1])) } });
    else if (by) this.edit(Math.max(0, Math.min(g.rows.length - 1, p.b.r + by[0])), Math.max(0, Math.min(g.cols.length - 1, p.b.c + by[1])));
    else if (e.key === "Delete" || e.key === "Backspace") { if (p.kind === "cells") this.empty(); else this.remove(); }
    else if (e.key === "Escape" || e.key === "Enter" || e.key === "Tab") this.edit(p.a.r, p.a.c);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  private copy(e: ClipboardEvent): boolean {
    if (!this.pick || !e.clipboardData) return false;
    const [a, b] = corners(this.pick), s = this.host.src(), g = readGrid(s)!, data = g.rows.slice(a.r, b.r + 1).map((r) => r.cells.slice(a.c, b.c + 1).map((c) => plain(s.slice(c.from, c.to))));
    const html = el("table", "", ...data.map((r) => el("tr", "", ...r.map((c) => el("td", "", c)))));
    e.clipboardData.setData("text/plain", asTabs(data)); e.clipboardData.setData("text/html", html.outerHTML); e.preventDefault();
    return true;
  }
  private paste(text: string, html: string, at: Cell): boolean {
    const data = readTable(html, text);
    if (!data || (data.length === 1 && data[0].length === 1)) return false;
    let s = this.host.src();
    const g = readGrid(s)!, bare = g.rows.every((r) => r.cells.every((c) => c.from === c.to));
    this.leave();
    // Into an empty table, what is pasted decides its size and how it lines up.
    if (bare) {
      for (let r = g.rows.length; r > Math.max(2, data.length); r--) s = dropRow(s, r - 1);
      for (let c = g.cols.length; c > data[0].length; c--) s = dropCol(s, c - 1);
      s = fill(s, 0, 0, data); aligns(data).forEach((v, c) => { s = align(s, c, v); }); at = { r: 0, c: 0 };
    } else s = fill(s, at.r, at.c, data);
    this.host.put(s, "input.paste"); this.sync();
    this.select({ kind: "cells", a: at, b: { r: at.r + data.length - 1, c: at.c + data[0].length - 1 } });
    return true;
  }
  private drop() { const p = this.piece; this.piece = null; p?.destroy(); }
  /** Puts the cell back to how it prints. */
  private leave() {
    if (!this.piece) return;
    const { r, c } = this.at, td = this.cells[r]?.[c], src = this.host.src(), x = readGrid(src)?.rows[r]?.cells[c];
    this.drop();
    if (td) { td.classList.remove("on"); delete td.dataset.src; this.paint(td, x ? src.slice(x.from, x.to) : ""); }
  }
  private edit(r: number, c: number, all = false) {
    const td = this.cells[r]?.[c];
    if (!td || (this.piece && this.at.r === r && this.at.c === c)) return;
    this.leave();
    this.pick = null; this.at = { r, c };
    const go = (dr: number, dc: number, select = false) => () => this.step(dr, dc, select), edge = (end: boolean, f: () => boolean) => () => { const v = this.piece!.view, s = v.state.selection.main; return s.empty && s.head === (end ? v.state.doc.length : 0) ? f() : false; };
    const extend = (dr: number, dc: number) => () => { const g = this.grid()!, b = { r: Math.max(0, Math.min(g.rows.length - 1, r + dr)), c: Math.max(0, Math.min(g.cols.length - 1, c + dc)) }; this.select({ kind: "cells", a: { r, c }, b }); return true; };
    this.piece = new Piece(this.host, {
      span: (s) => { const x = readGrid(s)?.rows[r]?.cells[c]; return x ?? null; }, trim: true, label: `Row ${r + 1}, column ${c + 1}`, words: true,
      keys: [
        { key: "Tab", run: go(0, 1, true) }, { key: "Shift-Tab", run: go(0, -1, true) }, { key: "Enter", run: go(1, 0, true) }, { key: "Shift-Enter", run: go(-1, 0, true) }, { key: "ArrowDown", run: go(1, 0) }, { key: "ArrowUp", run: go(-1, 0) },
        { key: "ArrowRight", run: edge(true, go(0, 1)) }, { key: "ArrowLeft", run: edge(false, go(0, -1)) },
        { key: "Shift-ArrowDown", run: extend(1, 0) }, { key: "Shift-ArrowUp", run: extend(-1, 0) }, { key: "Shift-ArrowRight", run: edge(true, extend(0, 1)) }, { key: "Shift-ArrowLeft", run: edge(false, extend(0, -1)) },
      ],
      paste: (t, html) => this.paste(t, html, { r, c }),
    });
    td.classList.add("on"); td.replaceChildren(this.piece.dom);
    this.piece.focus(all);
    td.scrollIntoView({ block: "nearest", inline: "nearest" });
    const g = this.grid(); if (g) this.mark(g);
  }
  private step(dr: number, dc: number, select: boolean): boolean {
    const g = this.grid();
    if (!g) return true;
    let r = this.at.r + dr, c = this.at.c + dc;
    if (c >= g.rows[this.at.r].cells.length) { r++; c = 0; } else if (c < 0) { r--; c = g.cols.length - 1; }
    if (r < 0) { if (dc && select) this.caption?.focus(); return true; }
    if (r >= g.rows.length) { if (!select || g.rows[g.rows.length - 1].cells.every((x) => x.from === x.to)) return true; this.host.put(addRow(this.host.src(), g.rows.length - 1), "input"); this.sync(); }
    this.edit(r, c, select);
    return true;
  }
  /** Changes the table's shape, then carries on in cell `to`, or with what was selected if `keep`. */
  private change(f: (s: string) => string, to?: Cell, keep = false) {
    const s = this.host.src(), next = f(s), at = to ?? { ...this.at }, p = this.pick;
    if (next === s) return;
    this.leave(); this.host.put(next, "input"); this.sync();
    if (keep && p) this.select(p); else { const g = this.grid()!, r = Math.min(at.r, g.rows.length - 1); this.edit(r, Math.min(at.c, g.rows[r].cells.length - 1)); }
  }
  focus(fresh: boolean) { const here = performance.now() - clicked.at < 800 && !fresh ? clicked : { r: 0, c: 0 }; this.edit(this.cells[here.r]?.[here.c] ? here.r : 0, this.cells[here.r]?.[here.c] ? here.c : 0); }
  destroy() { this.drop(); this.caption?.destroy(); }
}
