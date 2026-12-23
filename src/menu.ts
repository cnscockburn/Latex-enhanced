/** What hangs from the top line: the paper's own menu, and how things look. */
import { el } from "./render";
import type { Speech } from "./spell";

const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
export interface Row { name: string; /** What it is like now. A promise fills in when it is ready. */ now?: string | Promise<string>; hint?: string; run(): void }
/** A small sheet under a button. Arrow keys move through it, and a click outside puts it away. */
class Sheet {
  protected box: HTMLDialogElement;
  private from: HTMLElement | null = null;
  constructor(cls: string, label: string, protected back: () => void) {
    this.box = el("dialog", `sheet-pop ${cls}`); this.box.setAttribute("aria-label", label); document.body.append(this.box);
    this.box.onclick = (e) => { if (e.target === this.box) this.shut(); };
    this.box.addEventListener("cancel", () => setTimeout(this.back));
    this.box.addEventListener("close", () => this.from?.setAttribute("aria-expanded", "false"));
    this.box.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp" || (e.target as HTMLElement).matches("input")) return;
      const all = [...this.box.querySelectorAll<HTMLElement>("button")], i = all.indexOf(document.activeElement as HTMLElement);
      e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
    });
  }
  protected shut(then?: () => void) { this.box.close(); this.back(); then?.(); }
  protected hang(from: HTMLElement | null) {
    this.from = from;
    if (from) { const r = from.getBoundingClientRect(); this.box.style.left = `${Math.max(12, r.left - 12)}px`; this.box.style.top = `${r.bottom + 6}px`; from.setAttribute("aria-expanded", "true"); this.box.classList.add("hung"); } else { this.box.removeAttribute("style"); this.box.classList.remove("hung"); }
    this.box.showModal();
    if (from) this.box.style.left = `${Math.max(12, Math.min(from.getBoundingClientRect().left - 12, document.documentElement.clientWidth - this.box.offsetWidth - 12))}px`;
  }
}
export interface About { title: Node; where: string; state: string; groups: Row[][]; foot: Row[] }
export class PaperMenu extends Sheet {
  constructor(back: () => void) { super("paper-menu", "This paper", back); }
  show(from: HTMLElement, x: About, recent: Promise<Row[]>) {
    if (this.box.open) return;
    const row = (r: Row) => {
      const now = el("span", "pm-now"), b = button("pm-row", () => this.shut(r.run), el("span", "", r.name), now, ...(r.hint ? [el("span", "p-hint", r.hint)] : []));
      if (typeof r.now === "string") now.textContent = r.now; else void r.now?.then((t) => { now.textContent = t; }, () => {});
      return b;
    };
    const past = el("div", "pm-past");
    this.box.replaceChildren(el("div", "pm-top", el("p", "pm-title", x.title), el("p", "pm-where", x.where, el("span", "", x.state))), ...x.groups.filter((g) => g.length).map((g) => el("div", "pm-group", ...g.map(row))), past, el("div", "pm-foot", ...x.foot.map((r) => { const b = button("act", () => this.shut(r.run), r.name); if (r.hint) b.title = r.hint; return b; })));
    past.hidden = true;
    void recent.then((list) => { if (!list.length) return; past.hidden = false; past.replaceChildren(el("p", "p-group", "Other papers"), ...list.slice(0, 4).map(row)); });
    this.hang(from);
    this.box.querySelector<HTMLElement>("button")?.focus();
  }
}

export interface Looks { theme: string; size: number; fade: boolean; contrast: boolean; para: boolean; steady: boolean; count: boolean; abstract: boolean; refs: boolean; spell: Speech }
export class LookSheet extends Sheet {
  constructor(back: () => void, private get: () => Looks, private set: (s: Partial<Looks>) => void) { super("look", "Settings", back); }
  show(from: HTMLElement | null) { if (this.box.open) return; this.draw(); this.hang(from); this.box.querySelector<HTMLElement>("[aria-checked=true]")?.focus(); }
  private draw() {
    const s = this.get(), put = (x: Partial<Looks>, name: string) => { this.set(x); this.draw(); this.box.querySelector<HTMLElement>(`[data-k="${CSS.escape(name)}"]`)?.focus(); };
    const one = (label: string, list: [string, Partial<Looks>, boolean][]) => {
      const g = el("div", "seg", ...list.map(([name, x, on]) => { const b = button("", () => put(x, `${label}${name}`), name); b.dataset.k = `${label}${name}`; b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; return b; }));
      // One stop for Tab, and arrow keys between the choices.
      g.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation(); const all = [...g.children] as HTMLElement[]; all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].click(); };
      g.setAttribute("role", "radiogroup"); g.setAttribute("aria-label", label); return el("div", "l-row", el("span", "", label), g);
    };
    const size = el("input"); size.type = "range"; size.min = "15"; size.max = "28"; size.value = String(s.size); size.setAttribute("aria-label", "Text size"); size.oninput = () => this.set({ size: Number(size.value) });
    this.box.replaceChildren(el("h2", "", "Settings"),
      one("Colours", [["Light", { theme: "light" }, s.theme === "light"], ["Dark", { theme: "dark" }, s.theme === "dark"], ["Match system", { theme: "auto" }, s.theme === "auto"]]),
      one("Contrast", [["Standard", { contrast: false }, !s.contrast], ["High", { contrast: true }, s.contrast]]),
      el("div", "l-row", el("span", "", "Text size"), el("div", "l-size", el("span", "l-a", "A"), size, el("span", "l-a big", "A"))),
      one("Focus while you write", [["This paragraph", { fade: true, para: true }, s.fade && s.para], ["This section", { fade: true, para: false }, s.fade && !s.para], ["Off", { fade: false }, !s.fade]]),
      one("Current line", [["Stays at one height", { steady: true }, s.steady], ["Moves down the page", { steady: false }, !s.steady]]),
      one("Word count", [["Shown", { count: true }, s.count], ["Hidden", { count: false }, !s.count]]),
      one("Spelling", [["Match the paper", { spell: "auto" }, s.spell === "auto"], ["British", { spell: "british" }, s.spell === "british"], ["American", { spell: "american" }, s.spell === "american"], ["Off", { spell: "off" }, s.spell === "off"]]),
      el("p", "l-end", button("act", () => this.shut(), "Done")));
  }
}

export interface Parcel { name: string; has: string[]; /** Things to put right first. */ warn: string[]; notes: number; send(withNotes: boolean): Promise<string | null>; show(path: string): void }
/** The files a journal asks for. */
export class SendSheet extends Sheet {
  constructor(back: () => void) { super("ask send", "Send the paper", back); }
  show(p: Parcel) {
    if (this.box.open) return;
    const drop = el("input"), said = el("p", "quiet"); drop.type = "checkbox"; drop.checked = true; said.setAttribute("role", "status");
    const go = button("act r-go", () => void (async () => {
      go.disabled = true; said.textContent = "Packing…"; said.className = "quiet";
      try { const at = await p.send(!drop.checked); said.replaceChildren(...(at ? [`Saved as ${at.split(/[\\/]/).pop()} `, button("act", () => p.show(at), "Show in folder")] : [])); } catch (e) { said.textContent = (e as Error).message; said.className = "bad"; }
      go.disabled = false;
    })(), "Save the files…");
    this.box.replaceChildren(el("h2", "", "Send it to a journal"), el("p", "", "Journals and arXiv ask for the files behind the paper. This packs the files your paper uses into one .zip:"), el("ul", "", ...p.has.map((t) => el("li", "", t))),
      ...(p.warn.length ? [el("p", "s-warn", "Check before you send:"), el("ul", "s-warn", ...p.warn.map((t) => el("li", "", t)))] : []),
      ...(p.notes ? [el("label", "check", drop, `Leave out ${p.notes === 1 ? "the task or note" : `the ${p.notes} tasks and notes`} kept in the paper`)] : []), said, el("div", "ask-do", go, button("act", () => this.shut(), "Close")));
    this.hang(null); go.focus();
  }
}

export interface Tally { /** This section, from the main section down to the smallest. */ sections: { name: string; n: number }[]; body: number; abstract: number; refs: number; total: number; fresh: number }
/** The word count, part by part, with a choice of what the paper's total takes in. */
export class CountSheet extends Sheet {
  constructor(back: () => void, private get: () => Tally, private looks: () => Looks, private set: (s: Partial<Looks>) => void) { super("tally", "Word count", back); }
  show(from: HTMLElement | null) { if (this.box.open) return; this.draw(); this.hang(from?.offsetParent ? from : null); this.box.querySelector<HTMLElement>("input, button")?.focus(); }
  private draw() {
    const t = this.get(), s = this.looks(), num = (n: number) => n.toLocaleString("en-GB"), line = (cls: string, name: Node | string, n: number) => el("div", `w-row ${cls}`, el("span", "", name), el("span", "w-n", num(n)));
    const pick = (key: "abstract" | "refs", name: string, n: number) => {
      const i = el("input"); i.type = "checkbox"; i.checked = s[key]; i.dataset.k = key; i.disabled = !n;
      i.onchange = () => { this.set({ [key]: i.checked }); this.draw(); this.box.querySelector<HTMLElement>(`[data-k="${key}"]`)?.focus(); };
      return el("label", `w-row w-pick${s[key] && n ? "" : " off"}`, i, el("span", "", name), el("span", "w-n", num(n)));
    };
    this.box.replaceChildren(el("h2", "", "Word count"), ...(t.sections.length ? [el("p", "w-lead", "This section"), ...t.sections.map((x) => line("w-here", x.name, x.n))] : []),
      el("p", "w-lead", "Whole paper"), line("", "Main text", t.body), pick("abstract", "Abstract", t.abstract), pick("refs", "References", t.refs), line("w-all", "Total", t.total),
      el("p", "w-end", t.fresh ? `${num(Math.abs(t.fresh))} ${t.fresh > 0 ? "more" : "fewer"} than when you opened the paper. ` : "", "Captions, footnotes and tables count; maths counts as one word each."));
  }
}
