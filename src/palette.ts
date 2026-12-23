/** One quiet list for everything: commands (Ctrl+K), sections, and the paper's files. */
import { el } from "./render";
export interface Item {
  name: string; hint?: string; group?: string; run: () => void;
  /** Drawn in place of the name, e.g. a title with maths in it. */
  title?: () => Node;
  num?: string; level?: number; current?: boolean;
  /** Only offered once something is typed. */
  deep?: boolean;
}

export class Palette {
  private box = el("dialog", "palette");
  private input = el("input");
  private list = el("ul");
  private items: Item[] = [];
  private shown: Item[] = [];
  private at = 0;
  private anchor: HTMLElement | null = null;
  constructor(private back: () => void) {
    this.input.type = "text";
    for (const [k, v] of Object.entries({ role: "combobox", "aria-expanded": "true", "aria-controls": "pal", "aria-autocomplete": "list", spellcheck: "false", autocomplete: "off" })) this.input.setAttribute(k, v);
    this.list.id = "pal"; this.list.setAttribute("role", "listbox");
    this.box.append(this.input, this.list);
    document.body.append(this.box);
    this.input.oninput = () => { this.fill(); this.mark(0); };
    this.box.onkeydown = (e) => {
      const n = this.shown.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (n) this.mark((this.at + (e.key === "ArrowDown" ? 1 : n - 1)) % n); }
      else if (e.key === "Enter") { e.preventDefault(); this.go(this.shown[this.at]); }
    };
    this.box.onclick = (e) => { if (e.target === this.box) { this.box.close(); this.back(); } };
    this.box.addEventListener("cancel", () => setTimeout(this.back));
    this.box.addEventListener("close", () => this.anchor?.setAttribute("aria-expanded", "false"));
  }
  /** Opens in the middle of the window, or hanging from the button that opened it. */
  show(label: string, items: Item[], anchor: HTMLElement | null = null) {
    if (this.box.open) return;
    this.items = items; this.anchor = anchor;
    this.input.value = ""; this.input.placeholder = label;
    this.input.setAttribute("aria-label", label); this.list.setAttribute("aria-label", label); this.box.setAttribute("aria-label", label);
    this.box.classList.toggle("hung", !!anchor);
    if (anchor) {
      const r = anchor.getBoundingClientRect(), w = Math.min(460, innerWidth - 24);
      this.box.style.left = `${Math.max(12, Math.min(r.left - 16, innerWidth - w - 12))}px`; this.box.style.top = `${r.bottom + 6}px`;
      anchor.setAttribute("aria-expanded", "true");
    } else this.box.removeAttribute("style");
    this.fill();
    this.box.showModal();
    this.input.focus();
    const here = this.shown.findIndex((i) => i.current);
    this.mark(Math.max(0, here), "center");
  }
  private go(i?: Item) { if (!i) return; this.box.close(); this.back(); i.run(); }
  private mark(k: number, block: ScrollLogicalPosition = "nearest") {
    this.at = k;
    const rows = this.list.querySelectorAll("[role=option]");
    rows.forEach((r, i) => r.setAttribute("aria-selected", String(i === k)));
    this.input.setAttribute("aria-activedescendant", rows.length ? `pal-${k}` : "");
    if (k === 0) this.list.scrollTop = 0; else rows[k]?.scrollIntoView({ block });
  }
  private fill() {
    const words = this.input.value.toLowerCase().split(/\s+/).filter(Boolean);
    // The closest match first: the whole phrase, then the start of the name, then the start of any word in it.
    const all = words.join(" "), score = (i: Item) => { const t = `${i.num ?? ""} ${i.name}`.toLowerCase().trim(), n = i.name.toLowerCase(), parts = t.split(/[^\p{L}\p{N}.]+/u); return n === all ? 0 : n.startsWith(all) ? 1 : words.every((w) => parts.some((p) => p.startsWith(w))) ? 2 : 3; };
    this.shown = words.length ? this.items.filter((i) => words.every((w) => `${i.num ?? ""} ${i.name}`.toLowerCase().includes(w))).map((i) => ({ i, s: score(i) })).sort((a, b) => a.s - b.s).map((x) => x.i) : this.items.filter((i) => !i.deep);
    this.list.replaceChildren();
    let group: string | undefined;
    this.shown.forEach((it, k) => {
      if (!words.length && it.group && it.group !== group) { const h = el("li", "p-group", it.group); h.setAttribute("role", "presentation"); this.list.append(h); }
      group = it.group;
      const li = el("li", it.level ? `p-sec lv${it.level}` : "", ...(it.num !== undefined ? [el("span", "n", it.num)] : []), el("span", "p-name", it.title?.() ?? it.name), ...(it.hint || (words.length && it.group) ? [el("span", "p-hint", it.hint ?? it.group!)] : []));
      li.id = `pal-${k}`; li.setAttribute("role", "option");
      if (it.current) li.setAttribute("aria-current", "true");
      li.onclick = () => this.go(it);
      li.onpointermove = () => { if (this.at !== k) { this.at = k; this.list.querySelectorAll("[role=option]").forEach((r, i) => r.setAttribute("aria-selected", String(i === k))); } };
      this.list.append(li);
    });
    if (!this.shown.length) this.list.append(el("li", "none", "Nothing matches"));
  }
}
