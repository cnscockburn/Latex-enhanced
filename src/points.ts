/** A graph's points as two short columns of numbers. */
import { readTable } from "./paste";
import { el } from "./render";

/** Kept as written, so 0.50 stays 0.50. */
type Pair = [string, string];
export class Points {
  readonly dom = el("div", "points");
  private heads = [el("span"), el("span")];
  private body = el("div", "p-body");
  private had: Pair[] = [];
  constructor(private put: (w: Pair[]) => void, private columns: (rows: string[][]) => void) {
    this.dom.append(el("div", "p-head", ...this.heads), this.body);
    this.dom.addEventListener("paste", (e) => {
      const rows = readTable(e.clipboardData?.getData("text/html") ?? "", e.clipboardData?.getData("text/plain") ?? "");
      if (!rows || rows[0].length < 2 || rows.length < 2) return;
      e.preventDefault(); this.body.replaceChildren(); this.columns(rows); this.rows()[0]?.[0].focus();
    });
    this.body.addEventListener("focusout", (e) => { if (!this.body.contains(e.relatedTarget as Node | null)) this.draw(this.had); });
  }
  private rows() { return [...this.body.children].map((r) => [...r.querySelectorAll("input")]); }
  private read(): Pair[] { return this.rows().map((r) => r.map((i) => i.value.trim().replace("−", "-").replace(/^(-?\d*),(\d+)$/, "$1.$2")) as Pair).filter((r) => r.every((v) => v && Number.isFinite(Number(v)))); }
  set(w: Pair[], across: string, up: string) {
    this.heads[0].textContent = across; this.heads[1].textContent = up;
    if (JSON.stringify(w) === JSON.stringify(this.had) && this.body.childElementCount) return;
    this.had = w;
    if (JSON.stringify(this.read()) !== JSON.stringify(w) || !this.body.childElementCount) this.draw(w);
  }
  private draw(w: Pair[]) { this.body.replaceChildren(...w.map((p) => this.row(p[0], p[1])), this.row("", "")); }
  private row(x: string, y: string): HTMLElement {
    const box = el("div", "p-line"), both = [x, y].map((v, c) => {
      const i = el("input");
      i.type = "text"; i.inputMode = "decimal"; i.value = v; i.autocomplete = "off"; i.setAttribute("aria-label", c ? "Up" : "Across"); i.placeholder = v ? "" : "·";
      i.onfocus = () => i.select();
      i.oninput = () => {
        // There is always one empty line at the end to write the next point on.
        if (box === this.body.lastElementChild && i.value) this.body.append(this.row("", ""));
        i.classList.toggle("bad", !!i.value.trim() && !/^[-−]?(\d+[.,]?\d*|[.,]\d+)(e[-+]?\d+)?$/i.test(i.value.trim()));
        const w = this.read();
        if (w.length && JSON.stringify(w) !== JSON.stringify(this.had)) { this.had = w; this.put(w); }
      };
      i.onkeydown = (e) => {
        const rows = this.rows(), r = [...this.body.children].indexOf(box), to = e.key === "Enter" && !e.ctrlKey && !e.metaKey ? (c ? [r + 1, 0] : [r, 1]) : e.key === "ArrowDown" ? [r + 1, c] : e.key === "ArrowUp" ? [r - 1, c] : null;
        if (to) { e.preventDefault(); rows[to[0]]?.[to[1]]?.focus(); }
        else if ((e.key === "Backspace" || e.key === "Delete") && rows[r].every((q) => !q.value) && r < rows.length - 1 && rows.length > 2) { e.preventDefault(); box.remove(); const n = this.rows(); n[Math.max(0, r - 1)][c].focus(); }
      };
      return i;
    });
    box.append(...both);
    return box;
  }
}
