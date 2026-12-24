/** A list to search and pick from: references, things to point at, pictures. */
import { el } from "./render";

export interface Choice { group?: string; nodes: () => Node[]; name: string; cls?: string; on?: boolean; run: () => void; /** Picks it alongside others instead of finishing. */ add?: () => void; /** What Enter does, if not the same as a click. */ enter?: () => void }
export interface Asks { label: string; items: (q: string) => Choice[]; foot?: string; tiles?: boolean; /** Laid out in columns under each heading. */ grid?: () => boolean; /** No search box: something else drives the list. */ driven?: boolean; cls?: string; /** Which to start on when nothing has been typed or picked. */ first?: () => number; /** Called with the rows each time they change. */ filled?: (list: HTMLElement, rows: HTMLElement[]) => void; marked?: (k: number) => void }
let n = 0;
export class Chooser {
  readonly dom = el("div", "chooser");
  readonly input = el("input");
  private list = el("div", "c-list");
  private foot = el("p", "c-foot");
  private shown: Choice[] = [];
  private id = `ch${n++}`;
  at = 0;
  constructor(private o: Asks) {
    this.input.type = "text"; this.input.placeholder = o.label;
    for (const [k, v] of Object.entries({ role: "combobox", "aria-expanded": "true", "aria-controls": this.id, "aria-autocomplete": "list", "aria-label": o.label, spellcheck: "false", autocomplete: "off" })) this.input.setAttribute(k, v);
    this.list.id = this.id; this.list.setAttribute("role", "listbox"); this.list.setAttribute("aria-label", o.label);
    if (o.tiles) this.list.classList.add("tiles");
    if (o.cls) this.list.classList.add(o.cls);
    this.foot.textContent = o.foot ?? "";
    this.dom.append(...(o.driven ? [] : [this.input]), this.list, this.foot);
    this.input.oninput = () => this.fill();
    this.input.onkeydown = (e) => { if (this.key(e.key)) { e.preventDefault(); e.stopPropagation(); } };
    this.list.onpointerdown = (e) => e.preventDefault(); // keeps the cursor where it is
    this.list.onmousedown = (e) => e.preventDefault();
    this.fill();
  }
  get count() { return this.shown.length; }
  get current(): Choice | undefined { return this.shown[this.at]; }
  key(k: string): boolean {
    if (this.o.grid?.() && /^Arrow/.test(k)) return this.step(k);
    const m = this.shown.length, across = this.o.tiles ? Math.max(1, getComputedStyle(this.list).gridTemplateColumns.split(" ").length) : 1;
    const by = k === "ArrowDown" ? across : k === "ArrowUp" ? -across : this.o.tiles && !this.input.value && k === "ArrowRight" ? 1 : this.o.tiles && !this.input.value && k === "ArrowLeft" ? -1 : 0;
    if (by) { if (m) this.mark(across > 1 ? Math.max(0, Math.min(m - 1, this.at + by)) : (this.at + by + m) % m); return true; }
    if (k === "Enter") { const c = this.current; (c?.enter ?? c?.run)?.(); return true; }
    if (k === "Tab" && this.current?.add) { this.current.add(); return true; }
    return false;
  }
  /** Moves by what is where on screen, as headings break the columns. */
  private step(k: string): boolean {
    const m = this.shown.length;
    if (!m) return true;
    if (k === "ArrowLeft" || k === "ArrowRight") { this.mark((this.at + (k === "ArrowRight" ? 1 : m - 1)) % m); return true; }
    const at = [...this.list.querySelectorAll<HTMLElement>(".c-row")].map((r) => r.getBoundingClientRect()), me = at[this.at], down = k === "ArrowDown";
    let best = -1, near = Infinity;
    at.forEach((r, i) => { const dy = down ? r.top - me.top : me.top - r.top, far = dy * 1000 + Math.abs(r.left - me.left); if (dy > 4 && far < near) { near = far; best = i; } });
    this.mark(best >= 0 ? best : down ? 0 : m - 1);
    return true;
  }
  fill(q = this.input.value, keep = false) {
    this.shown = this.o.items(q.trim());
    this.list.classList.toggle("cols", !!this.o.grid?.() && !!this.shown.length);
    this.list.replaceChildren();
    let group: string | undefined;
    this.shown.forEach((c, k) => {
      if (c.group && c.group !== group) { const h = el("div", "p-group", c.group); h.setAttribute("role", "presentation"); this.list.append(h); }
      group = c.group;
      const r = el("div", `c-row ${c.cls ?? ""}`, ...c.nodes());
      r.id = `${this.id}-${k}`; r.setAttribute("role", "option"); r.setAttribute("aria-label", c.name);
      if (c.on) r.setAttribute("aria-current", "true");
      r.onclick = (e) => ((e.ctrlKey || e.metaKey) && c.add ? c.add() : c.run());
      r.onpointermove = () => { if (this.at !== k) this.mark(k, false); };
      this.list.append(r);
    });
    if (!this.shown.length && q) this.list.append(el("div", "none", "Nothing matches"));
    this.o.filled?.(this.list, [...this.list.querySelectorAll<HTMLElement>(".c-row")]);
    this.mark(keep ? Math.min(this.at, Math.max(0, this.shown.length - 1)) : Math.max(0, q ? 0 : this.shown.some((c) => c.on) ? this.shown.findIndex((c) => c.on) : (this.o.first?.() ?? 0)));
  }
  mark(k: number, scroll = true) {
    this.at = k;
    const rows = this.list.querySelectorAll<HTMLElement>(".c-row");
    rows.forEach((r, i) => r.setAttribute("aria-selected", String(i === k)));
    this.input.setAttribute("aria-activedescendant", rows.length ? `${this.id}-${k}` : "");
    this.o.marked?.(k);
    const r = rows[k];
    if (!scroll || !r) return;
    // Scrolls the list only, never the page behind it.
    if (k === 0) this.list.scrollTop = 0; else { const a = r.getBoundingClientRect(), b = this.list.getBoundingClientRect(); if (a.top < b.top) this.list.scrollTop -= b.top - a.top + 8; else if (a.bottom > b.bottom) this.list.scrollTop += a.bottom - b.bottom + 8; }
  }
  say(t: string, bad = false) { this.foot.textContent = t; this.foot.classList.toggle("bad", bad); this.foot.setAttribute("role", "status"); }
}
/** Every word typed is somewhere in the text. */
export const fits = (q: string, text: string) => { const t = text.toLowerCase(); return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => t.includes(w)); };
