/** Find and replace (Ctrl+F). It hangs in the right column, so the paper stays in view while you look. */
import { isolateHistory, undo } from "@codemirror/commands";
import { StateEffect, StateField, type ChangeDesc } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import { modeOf } from "./mode";
import { exact, model, quietly } from "./editor";
import type { Doc, Obj } from "./parse";
import { balanced } from "./bibtext";
import { edits, search, swap, type Ask, type Hit } from "./search";
import { el, richText } from "./render";
import { seen } from "./seen";

const show = StateEffect.define<{ hits: Hit[]; at: number }>();
/** The words found, tinted in the text. */
export const found = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(old, tr) {
    let now = old.map(tr.changes);
    for (const e of tr.effects) if (e.is(show)) now = Decoration.set(e.value.hits.flatMap((h, i) => h.parts.filter((p) => p.to > p.from).map((p) => Decoration.mark({ class: i === e.value.at ? "hit hit-on" : "hit" }).range(p.from, p.to))), true);
    return now;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/** The thing drawn whole that a place in the source is inside, such as a figure. */
export const holder = (d: Doc, at: number): Obj | undefined => d.objs.find((o) => o.kind !== "preamble" && o.from <= at && at < o.to);
/** Marks words inside something drawn whole, which the editor itself can't reach into. */
export function paintIn(view: EditorView, name: string, wants: { o: Obj; test: (t: string) => { from: number; to: number }[] }[]): Range[] {
  const css = CSS as unknown as { highlights?: Map<string, unknown> }, H = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
  if (!css.highlights || !H) return [];
  const out: Range[] = [];
  for (const { o, test } of wants) {
    const box = [...view.contentDOM.querySelectorAll<HTMLElement>(`.o-${o.kind}`)].find((n) => { const p = view.posAtDOM(n); return o.dFrom <= p && p <= o.dTo; });
    if (!box) continue;
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest("math, svg, button, .code") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)), nodes: { n: Text; at: number }[] = [];
    let t = "", last: Element | null = null;
    while (walk.nextNode()) { const n = walk.currentNode as Text, b = n.parentElement!.closest("td, th, p, figcaption, div, li"); if (last && b !== last) t += "\n"; last = b; nodes.push({ n, at: t.length }); t += n.data; }
    const place = (i: number, end: boolean): [Text, number] => { const k = nodes.findLast((x) => (end ? x.at < i : x.at <= i)) ?? nodes[0]; return [k.n, Math.min(i - k.at, k.n.data.length)]; };
    for (const r of test(t)) { if (!nodes.length) break; const x = document.createRange(); x.setStart(...place(r.from, false)); x.setEnd(...place(r.to, true)); out.push(x); }
  }
  css.highlights.set(name, new H(...out));
  return out;
}

const MOST = 400;
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
export class Find {
  readonly dom = el("div", "find-w");
  private box = el("section", "find");
  private what = el("input"); private to = el("input");
  private news = el("p", "f-news"); private list = el("div", "f-list"); private swaps = el("div", "f-swap");
  private opts = { case: false, whole: false, code: false };
  private hits: Hit[] = []; private off = new Set<number>(); private at = -1; private later = 0; private from = 0;
  /** Where the ones left out are, so they stay left out while the paper changes. */
  private kept = new Set<number>();
  open = false;
  constructor(private view: EditorView, private x: { toggled(open: boolean): void; touch(): void }) {
    this.what.placeholder = "Find in the paper"; this.to.placeholder = "Replace with";
    for (const i of [this.what, this.to]) { i.type = "text"; i.spellcheck = false; i.autocomplete = "off"; i.setAttribute("aria-label", i.placeholder); }
    this.what.oninput = () => { this.look(true); }; this.to.oninput = () => this.draw();
    this.news.setAttribute("role", "status");
    const pick = (k: "case" | "whole" | "code", name: string, title: string) => { const b = button("f-opt", () => { this.opts[k] = !this.opts[k]; b.setAttribute("aria-pressed", String(this.opts[k])); this.look(true); this.what.focus(); }, name); b.title = title; b.setAttribute("aria-pressed", "false"); return b; };
    this.box.setAttribute("role", "search"); this.box.setAttribute("aria-label", "Find and replace");
    this.box.append(
      el("div", "f-top", this.what, button("act", () => this.close(), "Close")), this.to,
      el("div", "f-opts", pick("case", "Match capitals", "Treat “Skill” and “skill” as different words"), pick("whole", "Whole words", "Skip words that only contain it"), pick("code", "Search the code", "Search the LaTeX source instead of the displayed text")),
      el("div", "f-bar", this.news, el("span", "f-step", this.arrow(-1), this.arrow(1))), this.swaps, this.list);
    this.dom.hidden = true; this.dom.append(this.box);
    this.box.onkeydown = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); }
      else if (e.key === "Enter" && e.target === this.what) { e.preventDefault(); this.step(e.shiftKey ? -1 : 1); }
      else if (e.key === "Enter" && e.target === this.to) { e.preventDefault(); if (this.at < 0) this.step(1); else this.one(); }
    };
  }
  private arrow(by: 1 | -1) { const b = button("f-go", () => this.step(by), by > 0 ? "↓" : "↑"); b.title = by > 0 ? "Next (Enter or F3)" : "Previous (Shift+Enter or Shift+F3)"; b.setAttribute("aria-label", by > 0 ? "Next" : "Previous"); return b; }
  private get ask(): Ask { return { find: this.what.value, ...this.opts }; }

  show(replace = false) {
    // Replacing is part of writing, so it is only there in Edit.
    if ((this.to.hidden = this.swaps.hidden = modeOf(this.view.state) !== "edit")) { this.to.value = ""; replace = false; }
    const { state } = this.view, { from, to } = state.selection.main, d = state.field(model).doc, t = state.sliceDoc(from, to);
    if (this.view.hasFocus && t && t.length < 80 && !/[\n\\${}]/.test(t) && !holder(d, from)) { this.what.value = t; }
    if (!this.open) { this.open = true; this.from = from; this.dom.hidden = false; this.x.toggled(true); }
    this.look(true);
    const i = replace && this.what.value ? this.to : this.what;
    i.focus({ preventScroll: true }); i.select();
  }
  close() {
    if (!this.open) return;
    const h = this.hits[this.at], d = this.view.state.field(model).doc;
    this.open = false; this.dom.hidden = true; this.hits = []; this.at = -1; this.off.clear();
    this.view.dispatch({ effects: show.of({ hits: [], at: -1 }) }); paintIn(this.view, "hit-on", []);
    this.x.toggled(false); this.view.focus();
    // Leave the cursor on what was found, ready to write.
    if (h && !holder(d, h.from) && h.from >= d.bodyFrom && h.to <= d.bodyTo) { this.x.touch(); this.view.dispatch({ selection: { anchor: h.from, head: h.to }, effects: quietly.of(null) }); }
  }
  /** The paper changed underneath. */
  changed(by: ChangeDesc) { if (!this.open) return; this.kept = new Set([...this.kept].map((p) => by.mapPos(p, 1))); clearTimeout(this.later); this.later = window.setTimeout(() => { if (this.open) this.look(false); }, 200); }
  /** Another paper is open now. */
  again() { if (this.open) { this.from = 0; this.look(true); } }
  private look(fresh: boolean) {
    clearTimeout(this.later);
    const s = this.view.state.doc.toString(), d = this.view.state.field(model).doc, was = this.hits[this.at]?.from;
    this.hits = search(s, d, this.ask.code || !this.what.value.trim() ? [] : seen(s, d), this.ask);
    // Other people's titles shouldn't change because yours did, so references start left out, unless that is all there is.
    if (fresh) this.off = new Set(this.hits.some((h) => h.where !== "ref") ? this.hits.flatMap((h, i) => (h.where === "ref" ? [i] : [])) : []);
    else this.off = new Set(this.hits.flatMap((h, i) => (this.kept.has(h.from) ? [i] : [])));
    this.keep();
    this.at = fresh || was === undefined ? -1 : this.hits.findIndex((h) => h.from >= was);
    this.draw(); this.tint();
  }
  private keep() { this.kept = new Set([...this.off].map((i) => this.hits[i].from)); }
  private tint() { this.view.dispatch({ effects: show.of({ hits: this.hits, at: this.at }) }); }
  step(by: 1 | -1) {
    if (!this.open) { this.show(); return; }
    const n = this.hits.length;
    if (!n) return;
    // The first step goes to the nearest one after where you were.
    if (this.at < 0) { const k = this.hits.findIndex((h) => h.from >= this.from); this.go(by > 0 ? Math.max(0, k) : (Math.max(0, k) + n - 1) % n); }
    else this.go((this.at + by + n) % n);
  }
  private go(i: number) {
    const h = this.hits[i], d = this.view.state.field(model).doc, o = h && holder(d, h.from);
    if (!h) return;
    this.at = i; this.tint(); this.mark();
    const inBody = h.from >= d.bodyFrom && h.from < d.bodyTo;
    // Titles and references are written elsewhere from where they are shown.
    const shown = h.where === "title" || h.where === "names" ? d.objs.find((x) => x.kind === "title") : h.where === "ref" ? d.objs.find((x) => x.kind === "refs") : o, at = shown ? shown.from : inBody ? h.from : 0;
    this.view.dispatch({ effects: innerWidth <= 1080 ? EditorView.scrollIntoView(at, { y: "start", yMargin: this.low() - 40 }) : EditorView.scrollIntoView(at, { y: "center" }) });
    paintIn(this.view, "hit-on", []);
    if (!shown || h.where === "code") return;
    // Which of the same words in it this is.
    const nth = this.hits.slice(0, i).filter((x) => x.where === h.where && x.from >= (shown === o ? shown.from : 0) && (shown !== o || x.from < shown.to)).length, want = h.found.toLowerCase();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const [r] = paintIn(this.view, "hit-on", [{ o: shown, test: (t) => { const l = t.replace(/\s/g, " ").toLowerCase(), all: number[] = []; for (let k = l.indexOf(want); k >= 0; k = l.indexOf(want, k + 1)) all.push(k); const k = all[Math.min(nth, all.length - 1)]; return k === undefined ? [] : [{ from: k, to: k + want.length }]; } }]);
      const box = r?.getBoundingClientRect();
      const low = this.low();
      if (box && (box.top < low || box.bottom > innerHeight - 60)) scrollBy({ top: box.top - (low + innerHeight) / 2 });
    }));
  }
  /** Where the paper comes into view: below the box, when it lies across the top. */
  private low() { return innerWidth <= 1080 ? this.box.getBoundingClientRect().bottom + 70 : 110; }
  private mark() {
    this.news.textContent = this.says();
    this.list.querySelectorAll<HTMLElement>(".f-hit").forEach((b) => { const on = Number(b.dataset.i) === this.at; b.classList.toggle("on", on); if (on) { b.setAttribute("aria-current", "true"); b.scrollIntoView({ block: "nearest" }); } else b.removeAttribute("aria-current"); });
  }
  private says() { const n = this.hits.length; return !this.what.value.trim() ? "" : !n ? "Nothing found" : this.at >= 0 ? `${this.at + 1} of ${n.toLocaleString("en-GB")}` : `${n.toLocaleString("en-GB")} found`; }
  private place(h: Hit): string { return h.where === "ref" ? "ref" : h.where === "setup" ? "setup" : h.where === "title" || h.where === "names" ? "title" : String(h.region); }
  private heading(key: string): (Node | string)[] {
    const d = this.view.state.field(model).doc, r = d.regions[Number(key)];
    if (key === "ref") return ["References"]; if (key === "setup") return ["Document setup"]; if (key === "title" || !r?.level) return [key === "title" ? "Title page" : "Opening"];
    const up = r.path.map((p) => d.regions[p]).filter((x) => x.level);
    return up.flatMap((x, i) => [...(i ? [el("span", "f-in", "›")] : []), el("span", "", x.mark ? `${x.mark} ` : "", richText(x.title, d))]);
  }
  private chosen() { return this.hits.filter((h, i) => !h.fixed && !this.off.has(i)); }
  private draw() {
    const q = this.ask, to = this.to.value, replacing = !!to, n = this.hits.length;
    this.news.textContent = this.says();
    this.box.classList.toggle("replacing", replacing);
    const groups = new Map<string, number[]>();
    this.hits.slice(0, MOST).forEach((h, i) => { const k = this.place(h); groups.set(k, [...(groups.get(k) ?? []), i]); });
    const KIND: Partial<Record<Hit["where"], string>> = { caption: "Caption", table: "Table", note: "Footnote" };
    this.list.replaceChildren(...[...groups].map(([k, is]) => {
      const total = this.hits.filter((h) => this.place(h) === k).length;
      const all = el("input"), free = this.hits.flatMap((h, i) => (this.place(h) === k && !h.fixed ? [i] : [])), on = free.filter((i) => !this.off.has(i)).length;
      all.type = "checkbox"; all.checked = on > 0; all.indeterminate = on > 0 && on < free.length; all.setAttribute("aria-label", "Replace all in this section");
      all.onchange = () => { for (const i of free) if (on) this.off.add(i); else this.off.delete(i); this.keep(); const y = this.list.scrollTop, g = [...groups.keys()].indexOf(k); this.draw(); this.list.scrollTop = y; this.list.querySelectorAll<HTMLInputElement>("h3 input")[g]?.focus({ preventScroll: true }); };
      return el("div", "f-group", el("h3", "", ...(replacing ? [all] : []), el("span", "f-name", ...this.heading(k)), el("span", "f-n", String(total))), ...is.map((i) => {
        const h = this.hits[i], row = button("f-hit", () => { this.go(i); }, el("span", "", h.before.length > 26 ? "…" : "", this.drawn(h.near?.from, h.from) ?? (h.before.length > 26 ? h.before.slice(-26).replace(/^\S*\s/, "") : h.before)), ...(replacing && !h.fixed && !this.off.has(i) ? [el("del", "", h.found), el("ins", "", swap(h, q, to))] : [el("mark", "", h.found)]), el("span", "", this.drawn(h.to, h.near?.to) ?? (h.after.length > 56 ? h.after.slice(0, 56).replace(/[\s…]*[^\s…]*[\s…]*$/, "") : h.after), h.after.length > 56 ? "…" : ""), ...(KIND[h.where] ? [el("span", "f-kind", KIND[h.where]!)] : []));
        row.dataset.i = String(i);
        if (!replacing) return row;
        const c = el("input"); c.type = "checkbox"; c.checked = !h.fixed && !this.off.has(i); c.disabled = h.fixed; c.setAttribute("aria-label", `Replace ${h.before.slice(-20)}${h.found}${h.after.slice(0, 20)}`); if (h.fixed) c.title = "This is part of a command, so it can’t be replaced here";
        c.onchange = () => { if (c.checked) this.off.delete(i); else this.off.add(i); this.keep(); const y = this.list.scrollTop; this.draw(); this.list.scrollTop = y; this.list.querySelectorAll<HTMLInputElement>(".f-row input")[i]?.focus({ preventScroll: true }); };
        return el("div", "f-row", c, row);
      }));
    }), ...(n > MOST ? [el("p", "quiet f-more", `And ${(n - MOST).toLocaleString("en-GB")} more, which will be replaced too.`)] : []));
    const k = this.chosen().length;
    this.swaps.replaceChildren(...(n && (replacing || document.activeElement === this.to) ? [Object.assign(button("act r-go", () => this.all(), replacing ? `Replace ${k === n && n > 1 ? "all " : ""}${k.toLocaleString("en-GB")}` : `Delete ${k === n && n > 1 ? "all " : ""}${k.toLocaleString("en-GB")}`), { disabled: !k }), button("act", () => this.one(), "Only this one")] : []));
    this.mark();
  }
  /** The words beside a result as they print, formulas and all. Null when they can't be read apart from the rest. */
  private drawn(from: number | undefined, to: number | undefined): Node | null {
    if (from === undefined || to === undefined || this.opts.code) return null;
    const { state } = this.view, d = state.field(model).doc, src = state.sliceDoc(from, to), whole = [...d.wraps, ...d.objs].every((w) => w.to <= from || w.from >= to || (w.from >= from && w.to <= to) || ("open" in w && (w as { open: number; close: number }).open <= from && to <= (w as { open: number; close: number }).close));
    return whole && balanced(src) && !/\n[ \t]*\n|[\ue000-\ue003]/.test(src) ? richText(src, d) : null;
  }
  /** Changes the one you are on, and goes to the next. */
  private one() {
    if (this.at < 0) { this.step(1); return; }
    const h = this.hits[this.at], c = edits(h, this.ask, this.to.value);
    if (!c.length) { this.step(1); return; }
    const next = this.at;
    this.apply(c); this.look(false);
    // If the new words contain the old ones, step past them.
    if (this.hits.length) { const past = h.from + c[0].insert.length, k = this.hits.findIndex((x) => x.from >= past || (x.where !== h.where && x.from > h.from)); this.go(k < 0 ? Math.min(next, this.hits.length - 1) : k); }
  }
  private all() {
    const list = this.chosen(), q = this.ask, c = list.flatMap((h) => edits(h, q, this.to.value));
    if (!c.length) return;
    this.apply(c); this.look(true);
    this.news.textContent = `Replaced ${list.length.toLocaleString("en-GB")} ${list.length === 1 ? "match" : "matches"}`;
    this.swaps.replaceChildren(button("act", () => { this.x.touch(); this.view.focus(); undo(this.view); this.look(true); this.what.focus({ preventScroll: true }); }, "Undo"));
  }
  private apply(changes: { from: number; to: number; insert: string }[]) { this.view.dispatch({ changes, annotations: [exact.of(true), isolateHistory.of("full")], userEvent: "replace" }); }
}
