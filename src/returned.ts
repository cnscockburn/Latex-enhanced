/** What came back from Word, in the right column: each change to accept or reject, and each comment to keep as a task. */
import { isolateHistory, undo } from "@codemirror/commands";
import { ChangeSet, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { exact, model, newWords, quietly } from "./editor";
import type { Match, Returned } from "./docxread";
import { MARK, mark } from "./exporter";
import { addNote } from "./notes";
import { MARKS } from "./project";
import { parse, type Span } from "./parse";
import type { Change } from "./plot";
import { el, richText } from "./render";

interface Shown { list: Returned[]; at: Returned | null }
const show = StateEffect.define<Shown | null>();
/** The changes, drawn on the words they are about. The paper itself is as it was. */
export const fromOthers = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(old, tr) {
    let now = old.map(tr.changes);
    for (const e of tr.effects) if (e.is(show)) {
      const d = tr.state.field(model).doc, out = [];
      for (const i of e.value?.list ?? []) {
        if (i.kind === "comment") { if (i.on && i.on.to > i.on.from) out.push(Decoration.mark({ class: "noted" }).range(i.on.from, i.on.to)); continue; }
        if (i.kind === "lost") continue;
        for (const c of i.changes) {
          if (c.to > c.from) out.push(Decoration.mark({ class: "edit-was" }).range(c.from, c.to));
          if (c.insert.trim()) out.push(Decoration.widget({ widget: newWords(c.insert, d, c.from === c.to), side: 1 }).range(c.to));
        }
      }
      const at = e.value?.at?.at; if (at && at.to > at.from) out.push(Decoration.mark({ class: "about-now" }).range(at.from, at.to));
      now = Decoration.set(out, true);
    }
    return now;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export interface ReturnDesk { toggled(open: boolean): void; touch(): void }
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`, listed = (l: string[]) => l.join(", ").replace(/, ([^,]*)$/, " and $1");
const keyOf = (i: Returned) => [i.kind, i.by, i.kind === "comment" ? i.text : `${i.was}>${i.now}`, i.kind === "edit" ? i.before.slice(-20) : ""].join("|");

export class ReturnBox {
  readonly dom = el("div", "find-w"); open = false;
  private box = el("section", "find tasks back"); private head = el("div", "bk-head"); private news = el("p", "f-news"); private list = el("div", "f-list tk-list"); private foot = el("div", "bk-foot");
  private items: Returned[] = []; private m!: Match; private file = ""; private id = ""; private at: Returned | null = null; private gone = new Set<string>();
  constructor(private view: EditorView, private x: ReturnDesk) {
    this.box.setAttribute("aria-label", "Changes from Word"); this.news.setAttribute("role", "status"); this.dom.hidden = true;
    this.box.append(this.head, this.news, this.list, this.foot); this.dom.append(this.box);
    this.box.onkeydown = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, rows = [...this.list.querySelectorAll<HTMLElement>(".tk-main")], i = rows.indexOf(document.activeElement as HTMLElement);
      if (by && i >= 0) { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, i + by))].focus(); }
    };
  }
  private get text() { return this.view.state.doc.toString(); }
  show(file: string, id: string, m: Match) {
    this.file = file; this.id = id || file; this.m = m; this.at = null; this.gone = new Set();
    try { this.gone = new Set(JSON.parse(localStorage.getItem(`back:${this.id}`) ?? "[]")); } catch { /* start afresh */ }
    // What was turned down the last time this file was open stays turned down.
    this.items = m.items.filter((i) => !this.gone.has(keyOf(i)));
    if (!this.open) { this.open = true; this.dom.hidden = false; this.x.toggled(true); }
    this.news.replaceChildren(); this.draw(); this.box.querySelector<HTMLElement>(".tk-main, .act")?.focus({ preventScroll: true });
    const first = this.items.find((i) => i.kind !== "lost"); if (first) this.see(first, false);
  }
  close() {
    if (!this.open) return;
    this.open = false; this.dom.hidden = true; this.items = []; this.view.dispatch({ effects: show.of(null) }); this.x.toggled(false); this.view.focus();
  }
  changed(u: ViewUpdate) {
    if (!this.open || !u.docChanged) return;
    const move = (s: Span) => ({ from: u.changes.mapPos(s.from, 1), to: Math.max(u.changes.mapPos(s.from, 1), u.changes.mapPos(s.to, -1)) });
    for (const i of this.items) { i.at = move(i.at); if (i.kind === "comment" && i.on) i.on = move(i.on); if (i.kind === "edit") i.changes = i.changes.map((c) => ({ ...c, ...(c.from === c.to ? { from: u.changes.mapPos(c.from, -1), to: u.changes.mapPos(c.from, -1) } : move(c)) })); }
    clearTimeout(this.later); this.later = window.setTimeout(() => { if (this.open) this.draw(); }, 150);
  }
  private later = 0;
  /** Whether the words an edit is about are still as they were. */
  private fits(i: Returned & { kind: "edit" }) { const s = this.text; return i.changes.every((c, k) => s.slice(c.from, c.to) === i.over[k]); }

  // --- changing the paper ---
  private apply(changes: Change[] | ChangeSet, said: string, gone: Returned[], keep = false) {
    const was = [...this.items], turned = new Set(this.gone);
    this.items = this.items.filter((i) => !gone.includes(i)); if (gone.includes(this.at!)) this.at = null;
    if (keep) { for (const i of gone) this.gone.add(keyOf(i)); this.remember(); }
    const wrote = changes instanceof ChangeSet || changes.length;
    if (wrote) this.view.dispatch({ changes: changes instanceof ChangeSet ? changes : [...changes].sort((a, b) => a.from - b.from), annotations: [exact.of(true), isolateHistory.of("full")], userEvent: "note" });
    clearTimeout(this.later); this.draw();
    // Taken back, the list is as it was: its places move back with the paper.
    const after = new Map(this.items.map((i) => [i, i]));
    this.news.replaceChildren(said, " ", button("act", () => { if (wrote) undo(this.view); const back = was.map((i) => after.get(i) ?? i); this.items = back; this.gone = turned; this.remember(); this.places(gone); this.draw(); this.news.replaceChildren("Undone."); }, "Undo"));
    this.next();
  }
  /** Where the items just put back were before the change. */
  private kept = new Map<Returned, string>();
  private places(l: Returned[]) { for (const i of l) { const t = this.kept.get(i); if (t) Object.assign(i, JSON.parse(t)); } }
  private hold(l: Returned[]) { this.kept = new Map(l.map((i) => [i, JSON.stringify(i.kind === "edit" ? { at: i.at, changes: i.changes } : i.kind === "comment" ? { at: i.at, on: i.on } : { at: i.at })])); }
  private remember() { try { localStorage.setItem(`back:${this.id}`, JSON.stringify([...this.gone].slice(-400))); } catch { /* private window */ } }
  private accept(l: (Returned & { kind: "edit" })[]) {
    // Two people may have changed the same words. The first is taken, and the other stays to be looked at.
    const good: typeof l = [], used: Span[] = [];
    for (const i of l) { if (!this.fits(i) || i.changes.some((c) => used.some((u) => c.from < u.to && c.to > u.from || (c.from === u.from && c.to === u.to)))) continue; good.push(i); used.push(...i.changes); }
    this.hold(good);
    this.apply(good.flatMap((i) => i.changes), good.length === 1 ? "Accepted." : `${many(good.length, "edit")} accepted.`, good);
  }
  private task(i: Returned & { kind: "comment" }): Change {
    const s = this.text, text = [i.text, ...i.replies.map((r) => `${r.by || "Reply"}: ${r.text}`)].join(" ");
    return addNote(s, this.view.state.field(model).doc, i.on?.to ?? i.at.from, { kind: "todo", text, by: i.by, on: i.on }).change;
  }
  /** Writes everything left into the paper as suggested edits and tasks, to settle another day. */
  private keepAll() {
    const l = this.items.filter((i) => i.kind !== "lost"); this.hold(l);
    let s = this.text, all = ChangeSet.empty(s.length);
    const move = (p: number, side: -1 | 1) => all.mapPos(p, side);
    for (const i of [...l].sort((a, b) => a.at.from - b.at.from)) {
      const d = parse(s); let c: Change;
      if (i.kind === "comment") { const on = i.on && { from: move(i.on.from, 1), to: move(i.on.to, -1) }; c = addNote(s, d, on?.to ?? move(i.at.from, -1), { kind: "todo", text: [i.text, ...i.replies.map((r) => `${r.by || "Reply"}: ${r.text}`)].join(" "), by: i.by, on }).change; }
      else {
        const bits = i.changes.map((x) => (x.from === x.to ? { ...x, from: move(x.from, -1), to: move(x.from, -1) } : { ...x, from: move(x.from, 1), to: move(x.to, -1) }));
        let from = bits[0].from, to = bits.at(-1)!.to;
        // Words that are only added are written with the word beside them, so that it is clear where they go.
        if (from === to) { const w = /[\p{L}\p{N}'’,;.-]+[ \n]*$/u.exec(s.slice(Math.max(0, from - 60), from)), n = /^[ \n]*[\p{L}\p{N}'’-]+/u.exec(s.slice(to, to + 60)); if (w && !/[\\{]$/.test(s.slice(0, from - w[0].length))) from -= w[0].length; else if (n) to += n[0].length; }
        let now = "", p = from; for (const x of bits) { now += s.slice(p, x.from) + x.insert; p = x.to; } now += s.slice(p, to);
        // A new paragraph can't be shown as a change to words, so it is a task.
        c = addNote(s, d, from, to > from && !now.includes("\n\n") ? { kind: "edit", text: "", by: i.by, on: { from, to }, now } : { kind: "todo", tag: "reword", text: `Add here: ${i.now.trim()}`, by: i.by, on: null }).change;
      }
      if (MARKS.test(s.slice(c.from, c.to))) continue;
      all = all.compose(ChangeSet.of(c, s.length)); s = s.slice(0, c.from) + c.insert + s.slice(c.to);
    }
    this.apply(all, `Kept in the paper. They are in Tasks.`, l, true);
  }

  // --- drawing ---
  private light() { this.view.dispatch({ effects: show.of({ list: this.items, at: this.at }) }); }
  private next() { if (!this.box.contains(document.activeElement)) (this.list.querySelector<HTMLElement>(".tk-row.on .tk-main, .tk-main") ?? this.head.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true }); }
  private see(i: Returned, move = true) {
    this.at = i; if (move) this.x.touch();
    const d = this.view.state.field(model).doc, o = d.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= i.at.from && i.at.from < x.to), at = Math.max(o ? o.from : i.at.from, d.bodyFrom);
    this.draw(); this.view.dispatch({ effects: [quietly.of(null), EditorView.scrollIntoView(Math.min(at, d.bodyTo), innerWidth <= 1080 ? { y: "start", yMargin: this.box.getBoundingClientRect().bottom - 10 } : { y: "center" })] });
  }
  private where(r: number): Node { const d = this.view.state.field(model).doc, x = d.regions[r]; return el("span", "bk-where", ...(x?.level ? [x.mark ? `${x.mark} ` : "", richText(x.title, d)] : ["Opening"])); }
  private row(i: Returned, n: string): HTMLElement {
    const on = this.at === i, by = this.m.people.length > 1 ? i.by || "Not tracked" : i.kind === "edit" && !i.by ? "Not tracked" : "", top = el("span", "bk-top", this.where(i.region), el("span", "", [by, n].filter(Boolean).join(", ")));
    const para = (t: string) => t.replace(/\n\n/g, " ¶ "), tex = (t: string) => richText(para(t), this.view.state.field(model).doc);
    if (i.kind === "comment") return el("div", `tk-row${on ? " on" : ""}`, el("div", "tk-body", button("tk-main", () => this.see(i), top, el("span", "tk-text", ...(i.quote ? [el("span", "bk-on", `On “${i.quote.length > 70 ? `${i.quote.slice(0, 66).replace(/\s\S*$/, "")}…` : i.quote}”: `)] : []), i.text), ...i.replies.map((r) => el("span", "tk-why", `${r.by ? `${r.by}: ` : ""}${r.text}`))),
      el("div", "tk-do tk-quick", button("act", () => { this.hold([i]); this.apply([this.task(i)], "Kept as a task.", [i], true); }, "Keep as a task"), button("act", () => { this.hold([i]); this.apply([], "Comment dismissed.", [i], true); }, "Dismiss"))));
    if (i.kind === "lost") return el("div", "tk-row", el("div", "tk-body", el("p", "bk-top", this.where(i.region), el("span", "", [by, n].filter(Boolean).join(", "))), el("p", "tk-diff", ...(i.was ? [el("del", "", i.was), " "] : []), ...(i.now ? [el("ins", "", para(i.now))] : [])), el("p", "tk-why", i.why),
      el("details", "bk-both", el("summary", "", "See both versions"), el("p", "", el("b", "", "In Word "), para(i.then)), el("p", "", el("b", "", "In the paper now "), i.today || "Nothing matches it.")), el("div", "tk-do tk-quick", button("act", () => { this.hold([i]); this.apply([], "Dismissed.", [i], true); }, "Dismiss"))));
    const ok = this.fits(i);
    return el("div", `tk-row${on ? " on" : ""}`, el("div", "tk-body", button("tk-main", () => this.see(i), top, el("span", "tk-diff", tex(i.before), ...(i.was ? [el("del", "", tex(i.was)), i.now && !/^\s|\s$/.test(i.now) ? " " : ""] : []), ...(i.now ? [/^\s/.test(i.now) ? " " : "", el("ins", "", tex(i.now.trim())), /\s$/.test(i.now) ? " " : ""] : []), tex(i.after)), ...(ok ? [] : [el("span", "tk-why", "You have changed these words since opening the file.")])),
      el("div", "tk-do tk-quick", ...(ok ? [button("act", () => this.accept([i]), "Accept")] : []), button("act", () => { this.hold([i]); this.apply([], ok ? "Rejected." : "Dismissed.", [i], true); }, ok ? "Reject" : "Dismiss"))));
  }
  private draw() {
    const l = this.items, edits = l.filter((i) => i.kind === "edit"), lost = l.filter((i) => i.kind === "lost"), notes = l.filter((i) => i.kind === "comment"), live = l.filter((i) => i.kind !== "lost"), good = edits.filter((i) => this.fits(i)), m = this.m, y = this.list.scrollTop;
    const says = [...(edits.length + lost.length ? [many(edits.length + lost.length, "suggested edit")] : []), ...(notes.length ? [many(notes.length, "comment")] : [])], day = m.when ? `, last marked up on ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(new Date(m.when))}` : "";
    this.head.replaceChildren(el("div", "f-top", el("h2", "", m.people.length ? `From ${m.people.length > 3 ? `${m.people.length} people` : listed(m.people)}` : "Changes from Word"), button("act", () => this.close(), "Close")),
      el("p", "quiet", l.length ? `${listed(says)} in ${this.file}${day}. The paper changes only as you accept them.` : m.items.length ? `Everything in ${this.file} has been dealt with.` : `${this.file} has no changes or comments in it.`),
      ...(m.known || !l.length ? [] : [el("p", "quiet", "The app has no copy of what was sent, so it can show only the changes Word tracked.")]), ...(m.looks && !m.items.length ? [el("p", "quiet", "Changes to fonts and spacing are left out.")] : []));
    const before = document.activeElement instanceof HTMLElement && this.list.contains(document.activeElement);
    let k = 0; this.list.replaceChildren(...live.map((i) => this.row(i, i.kind === "edit" ? `${++k} of ${edits.length + lost.length}` : "Comment")),
      ...(lost.length ? [el("div", "bk-lost", el("span", "tk-mark", mark(MARK.look[0])), el("p", "", el("b", "", `${many(lost.length, "edit")} ${lost.length === 1 ? "has" : "have"} nowhere to go. `), `${lost.length === 1 ? "It is" : "They are"} shown here so you can make ${lost.length === 1 ? "it" : "them"} by hand.`)), ...lost.map((i) => this.row(i, `${++k} of ${edits.length + lost.length}`))] : []));
    this.foot.replaceChildren(...(good.length > 1 ? [button("act r-go second", () => this.accept(good), `Accept ${good.length === edits.length && !lost.length ? `all ${good.length} edits` : `the other ${good.length} edits`}`), el("span", "quiet", "One undo takes them all back.")] : []), ...(live.length ? [button("act", () => this.keepAll(), live.length === 1 ? "Decide later: keep it in Tasks" : "Decide later: keep them in Tasks")] : []));
    this.list.scrollTop = y; if (before) this.next(); this.light();
  }
}
