/** The list of what is left to do: your tasks and suggested edits, editing flags, and the checks before submitting. It hangs in the right column. */
import { isolateHistory, undo } from "@codemirror/commands";
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { compare } from "./diff";
import { exact, model, notesIn, quietly } from "./editor";
import { flagKey, flagsIn, RULES, type Flag, type Rule } from "./flags";
import { acceptEdit, addNote, changeNote, quieten, rejectEdit, removeNote, tagName, TAGS, wordsAt, type Note } from "./notes";
import type { Span } from "./parse";
import { Piece } from "./piece";
import type { Change } from "./plot";
import { checks, type Check, type Facts, type Point, type Rules } from "./ready";
import { el, objName, richText } from "./render";
import { seen } from "./seen";

type Tab = "tasks" | "flags" | "ready";
export interface TaskDesk {
  toggled(open: boolean): void; /** The cursor has been put somewhere. */ touch(): void;
  /** What the submission checks need to know from the rest of the app. */ facts(): Promise<Omit<Facts, "rules" | "flags">>;
  go(where: Exclude<NonNullable<Point["go"]>, "flags">): void; send(): void;
}

const show = StateEffect.define<Span | null>();
/** The words the chosen item is about. */
export const lit = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(old, tr) {
    let now = old.map(tr.changes);
    for (const e of tr.effects) if (e.is(show)) now = e.value && e.value.to > e.value.from ? Decoration.set([Decoration.mark({ class: "about-now" }).range(e.value.from, e.value.to)]) : Decoration.none;
    return now;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n).replace(/\s+\S*$/, "")}…` : t), many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const field = (label: string) => { const a = el("textarea", "tk-area"); a.rows = 1; a.setAttribute("aria-label", label); a.placeholder = label; return a; };

export class Tasks {
  readonly dom = el("div", "find-w");
  open = false;
  private box = el("section", "find tasks"); private tabs = el("div", "tk-tabs"); private make = el("div", "tk-make"); private chips = el("div", "f-opts");
  private news = el("p", "f-news"); private list = el("div", "f-list tk-list");
  private tab: Tab = "tasks"; private want = "open"; private byKind = false; private at: number | null = null; private later = 0; private turn = 0;
  /** Where a new task will go, and the words it will be about. */ private spot: { at: number; on: Span | null } = { at: 0, on: null };
  private piece: Piece | null = null; private drafting = false;
  private id = ""; private gone = new Set<string>(); private rules: Rules = { limit: 0, blind: false };
  private flags: Flag[] = [];

  constructor(private view: EditorView, private x: TaskDesk) {
    this.box.setAttribute("aria-label", "Tasks"); this.news.setAttribute("role", "status"); this.dom.hidden = true;
    this.tabs.setAttribute("role", "tablist"); this.list.setAttribute("role", "tabpanel"); this.list.id = "tk-panel";
    this.box.append(el("div", "f-top", this.tabs, button("act", () => this.close(), "Close")), this.make, this.chips, this.news, this.list); this.dom.append(this.box);
    this.box.onkeydown = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (this.drafting) { this.compose(); this.make.querySelector("input")?.focus(); } else this.close(); return; }
      const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, rows = [...this.list.querySelectorAll<HTMLElement>(".tk-main")], i = rows.indexOf(document.activeElement as HTMLElement);
      if (by && i >= 0) { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, i + by))].focus(); }
    };
    this.tabs.onkeydown = (e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!by) return; e.preventDefault(); const all = [...this.tabs.children] as HTMLElement[]; all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].click(); (this.tabs.querySelector("[aria-selected=true]") as HTMLElement).focus(); };
  }
  private get text() { return this.view.state.doc.toString(); }
  private get doc() { return this.view.state.field(model).doc; }
  private get notes() { return notesIn(this.view.state); }
  /** Tasks and edits still to deal with. */
  left() { return this.notes.filter((n) => (n.kind === "todo" && !n.done) || n.kind === "edit").length; }

  show(tab: Tab = "tasks") {
    if (!this.open) { this.open = true; this.dom.hidden = false; this.x.toggled(true); }
    this.tab = tab; this.at = null; this.here(); this.compose(); this.draw();
    if (tab === "tasks") this.make.querySelector<HTMLElement>("input")?.focus({ preventScroll: true }); else this.tabs.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
  }
  /** Opens at one note. */
  showNote(from: number) {
    const n = this.notes.find((k) => k.from === from);
    if (!n) return;
    if (!this.open) { this.open = true; this.dom.hidden = false; this.x.toggled(true); }
    this.tab = "tasks"; if (!this.fits(n)) this.want = n.kind === "note" || n.kind === "aim" ? "notes" : n.done ? "done" : "open";
    this.at = from; this.compose(); this.draw(); this.light(n.on ?? { from: n.open, to: n.close });
    const row = this.list.querySelector<HTMLElement>(".tk-row.on"); row?.scrollIntoView({ block: "nearest" }); row?.querySelector<HTMLElement>(".tk-main")?.focus({ preventScroll: true });
  }
  /** Starts a suggested edit of the words selected, or the sentence the cursor is in. */
  suggest() { this.show(); this.draft(); }
  close() {
    if (!this.open) return;
    this.open = false; this.dom.hidden = true; this.turn++; this.drafting = false; this.piece?.destroy(); this.piece = null; this.at = null; this.light(null); this.x.toggled(false); this.view.focus();
  }
  /** Another paper is open now. */
  use(id: string) {
    this.id = id; this.at = null; this.want = "open"; this.gone = new Set(); this.rules = { limit: 0, blind: false };
    try { this.gone = new Set(JSON.parse(localStorage.getItem(`flags:${id}`) ?? "[]")); this.rules = { ...this.rules, ...JSON.parse(localStorage.getItem(`rules:${id}`) ?? "{}") }; } catch { /* start afresh */ }
    if (this.open) { this.here(); this.compose(); this.draw(); }
  }
  private keep() { try { localStorage.setItem(`flags:${this.id}`, JSON.stringify([...this.gone])); localStorage.setItem(`rules:${this.id}`, JSON.stringify(this.rules)); } catch { /* private window */ } }
  changed(u: ViewUpdate) {
    if (!this.open) return;
    if (u.docChanged) {
      if (this.at !== null) this.at = u.changes.mapPos(this.at, -1);
      const on = this.spot.on && { from: u.changes.mapPos(this.spot.on.from, 1), to: u.changes.mapPos(this.spot.on.to, -1) };
      this.spot = { at: u.changes.mapPos(this.spot.at), on: on && on.to > on.from ? on : null };
      clearTimeout(this.later); this.later = window.setTimeout(() => { if (this.open) this.draw(); }, 200);
    }
    if (u.selectionSet && u.view.hasFocus && !this.drafting) { this.here(); this.about(); }
  }
  tick(from: number) { const n = this.notes.find((k) => k.from === from); if (n) this.apply(changeNote(this.text, n, { done: !n.done }), n.done ? "Marked as not done." : "Marked as done."); }

  // --- adding ---
  private here() {
    const { from, to } = this.view.state.selection.main;
    this.spot = { at: Math.max(from, this.doc.bodyFrom), on: from < to ? wordsAt(this.text, this.doc, from, to) : null };
  }
  private words(a: Span) { return el("span", "tk-q", "“", richText(cut(this.text.slice(a.from, a.to), 90), this.doc), "”"); }
  private about() {
    const p = this.make.querySelector(".tk-about"), d = this.doc, { at, on } = this.spot;
    if (!p) return;
    const o = d.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= at && at <= x.to), r = d.regions.findLast((x) => x.from <= at && x.level);
    p.replaceChildren(...(on ? ["About ", this.words(on)] : o ? [`About ${objName(o)}`] : ["About the current paragraph", ...(r ? [", in ", el("em", "", richText(r.title, d))] : [])]));
  }
  private compose() {
    this.drafting = false; this.piece?.destroy(); this.piece = null;
    const what = el("input"), kind = el("select", "tk-kind"), form = el("form", "tk-new", what, kind);
    what.type = "text"; what.placeholder = "Add a task"; what.setAttribute("aria-label", "New task"); what.autocomplete = "off"; kind.setAttribute("aria-label", "Kind of task");
    kind.append(...TAGS.map(([k, name, why]) => { const o = el("option", "", name); o.value = k; o.title = why; return o; }), Object.assign(el("option", "", "Note"), { value: "note!" }));
    const go = button("act", () => {}, "Add"); go.type = "submit"; form.append(go);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!what.value.trim()) { what.focus(); return; }
      const note = kind.value === "note!", c = addNote(this.text, this.doc, this.spot.at, { kind: note ? "note" : "todo", tag: note ? "" : kind.value, text: what.value, on: this.spot.on });
      this.at = null; what.value = ""; if (note ? this.want !== "notes" : this.want !== "open") this.want = note ? "notes" : "open";
      this.apply([c.change], note ? "Note added." : "Task added."); what.focus();
    };
    this.make.replaceChildren(form, el("p", "tk-under", el("span", "tk-about"), button("act", () => this.draft(), "Suggest an edit")));
    this.about();
  }
  private draft() {
    if (!this.spot.on) this.spot.on = wordsAt(this.text, this.doc, this.spot.at, this.spot.at);
    const on = this.spot.on;
    if (!on) { this.tell("Select the words to change first, in one paragraph."); return; }
    this.drafting = true; this.light(on);
    const was = this.text.slice(on.from, on.to).replace(/\s+/g, " "), why = field("Reason (optional)");
    let now = was;
    const save = () => {
      const at = this.spot.on;
      if (this.piece?.held) { this.tell("Close the bracket or formula in the new wording first."); return; }
      if (!at || now.trim() === was.trim()) { this.tell(at ? "Change the words first." : "Those words are no longer in the paper."); return; }
      const c = addNote(this.text, this.doc, at.from, { kind: "edit", text: why.value, on: at, now: now.trim() });
      this.light(null); this.compose(); this.want = "open"; this.apply([c.change], "Suggested edit added.");
    };
    this.piece?.destroy();
    this.piece = new Piece({ src: () => now, put: (t) => { now = t; }, at: () => 0, doc: () => this.doc, undo: () => {}, redo: () => {}, done: save }, { span: (t) => ({ from: 0, to: t.length }), label: "New wording", words: true, ghost: "Leave empty to suggest deleting it" });
    why.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } };
    this.make.replaceChildren(el("div", "tk-draft", el("span", "p-label", "New wording"), this.piece.dom, why, el("div", "tk-do", button("act tk-first", save, "Add the edit"), button("act", () => { this.light(null); this.compose(); }, "Cancel"))));
    this.piece.focus();
  }

  // --- changing the paper ---
  private apply(changes: Change[] | null, said: string) {
    if (!changes?.length) return;
    this.view.dispatch({ changes: [...changes].sort((a, b) => a.from - b.from), annotations: [exact.of(true), isolateHistory.of("full")], userEvent: "note" });
    this.draw();
    this.tell(said, button("act", () => { undo(this.view); this.draw(); this.tell("Undone."); }, "Undo"));
  }
  private tell(t: string, ...more: Node[]) { this.news.replaceChildren(t, ...(more.length ? [" ", ...more] : [])); }
  private light(s: Span | null) { this.view.dispatch({ effects: show.of(s) }); }
  private low() { return innerWidth <= 1080 ? this.box.getBoundingClientRect().bottom + 30 : 110; }
  /** Shows a place in the paper, and leaves the cursor there. */
  private see(s: Span) {
    const d = this.doc, o = d.objs.find((x) => x.block && x.kind !== "preamble" && x.from <= s.from && s.from < x.to), at = Math.max(o ? o.from : s.from, s.from < d.bodyFrom ? 0 : d.bodyFrom);
    this.x.touch();
    this.view.dispatch({ ...(o || s.from < d.bodyFrom ? {} : { selection: { anchor: Math.min(s.to, d.bodyTo) } }), effects: [quietly.of(null), show.of(o ? null : s), innerWidth <= 1080 ? EditorView.scrollIntoView(at, { y: "start", yMargin: this.low() - 40 }) : EditorView.scrollIntoView(at, { y: "center" })] });
  }

  // --- drawing ---
  private draw() {
    clearTimeout(this.later);
    // Typing in a row is not interrupted: it is drawn again when you leave the box.
    const on = document.activeElement as HTMLElement | null, inside = !!on && this.list.contains(on), key = inside ? on.dataset.k : undefined, y = this.list.scrollTop;
    if (inside && on.matches("textarea, input[type=text], input[type=number]") && this.typing) return;
    const n = this.left(), all = this.live(), tab = (t: Tab, name: string, k: number) => { const b = button("tk-tab", () => { this.tab = t; this.at = null; this.news.replaceChildren(); if (this.drafting) this.compose(); this.light(null); this.draw(); }, name, ...(k ? [el("span", "tk-n", String(k))] : [])); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(this.tab === t)); b.setAttribute("aria-controls", "tk-panel"); b.tabIndex = this.tab === t ? 0 : -1; return b; }, held = this.tabs.contains(on);
    this.tabs.replaceChildren(tab("tasks", "Tasks", n), tab("flags", "Editing flags", all.length), tab("ready", "Ready to submit?", 0));
    if (held) this.tabs.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
    this.make.hidden = this.tab !== "tasks"; this.chips.hidden = this.tab !== "tasks";
    if (this.tab === "tasks") this.drawTasks(); else if (this.tab === "flags") this.drawFlags(all); else void this.drawReady();
    this.list.scrollTop = y;
    if (inside) ((key && this.list.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)) || this.list.querySelector<HTMLElement>(".tk-row.on .tk-main, .tk-main") || this.tabs.querySelector<HTMLElement>("[aria-selected=true]"))?.focus({ preventScroll: true });
  }
  private get typing() { const a = document.activeElement as HTMLTextAreaElement; return a.dataset.was !== undefined && a.value !== a.dataset.was; }
  private fits(n: Note, w = this.want) { return w === "open" ? (n.kind === "todo" && !n.done) || n.kind === "edit" : w === "edits" ? n.kind === "edit" : w === "notes" ? n.kind === "note" || n.kind === "aim" : n.done; }
  private drawTasks() {
    const notes = this.notes, count = (w: string) => notes.filter((n) => this.fits(n, w)).length;
    const kinds: [string, string][] = [["open", "To do"], ["edits", "Suggested edits"], ["notes", "Notes"], ["done", "Done"]];
    const some = kinds.filter(([w]) => w === "open" || count(w));
    if (!some.some(([w]) => w === this.want)) this.want = "open";
    // With one kind of thing in the list there is nothing to choose between.
    this.chips.replaceChildren(...(some.length > 2 || this.want !== "open" || count("open") < notes.length ? some.map(([w, name]) => { const b = button("f-opt", () => { this.want = w; this.at = null; this.news.replaceChildren(); this.light(null); this.draw(); }, name, el("span", "tk-n", String(count(w)))); b.setAttribute("aria-pressed", String(w === this.want)); return b; }) : []));
    const list = notes.filter((n) => this.fits(n)), groups = new Map<string, Note[]>();
    for (const n of list) { const k = this.byKind ? (n.kind === "todo" ? tagName(n.tag) : n.label) : String(n.region); groups.set(k, [...(groups.get(k) ?? []), n]); }
    const mixed = new Set(list.map((n) => (n.kind === "todo" ? n.tag : n.kind))).size > 1, foot: Node[] = [];
    if (list.length > 1 && (mixed || this.byKind)) foot.push(button("act", () => { this.byKind = !this.byKind; this.draw(); }, this.byKind ? "Group by section" : "Group by kind"));
    if (this.want === "done" && list.length) foot.push(button("act", () => this.apply(list.map((n) => removeNote(this.text, n)), `${many(list.length, "task")} removed.`), "Remove all of these"));
    this.list.replaceChildren(...[...groups].map(([k, l]) => el("div", "f-group", el("h3", "", el("span", "f-name", ...(this.byKind ? [k] : this.section(Number(k)))), el("span", "f-n", String(l.length))), ...l.map((n) => this.row(n)))),
      ...(!list.length ? [el("p", "quiet tk-none", notes.length ? "Nothing left to do." : "No tasks yet. Add one above, or type “/task” in the paper. Tasks are kept in the file as comments and never print.")] : []), ...(foot.length ? [el("p", "tk-foot", ...foot)] : []));
  }
  private section(r: number): (Node | string)[] { const x = this.doc.regions[r]; return x?.level ? [x.mark ? `${x.mark} ` : "", richText(x.title, this.doc)] : ["Opening"]; }
  private diff(n: Note) {
    const out = el("span", "tk-diff"), was = n.quote ?? "", now = n.now ?? "", ps = !was ? [{ t: now, s: 1 }] : !now ? [{ t: was, s: -1 }] : compare(was, now).flatMap((p) => p.pieces);
    for (const p of ps) out.append(el(p.s < 0 ? "del" : p.s ? "ins" : "span", "", richText(p.t, this.doc)));
    return out;
  }
  private row(n: Note): HTMLElement {
    const on = this.at === n.from, d = this.doc, o = n.inside ? d.objs.find((x) => x.from <= n.from && n.from < x.to) : undefined, small: (Node | string)[] = [];
    if (n.kind === "todo" ? n.command || (n.tag && !this.byKind) : n.kind !== "edit" && !this.byKind) small.push(el("span", "tk-tag", n.command ? "Prints in the PDF" : n.label));
    if (n.by) small.push(el("span", "", n.by));
    if (n.kind !== "edit" && n.quote) small.push(el("span", "tk-q", "“", richText(cut(n.quote, 70), d), "”")); else if (o) small.push(el("span", "", objName(o)));
    if (n.kind === "edit" && !n.on) small.push(el("span", "bad", "The words have changed since"));
    if (n.replies.length && !on) small.push(el("span", "", `${n.replies.length} ${n.replies.length === 1 ? "reply" : "replies"}`));
    const main = button("tk-main", () => { if (this.at === n.from) { this.at = null; this.light(null); this.draw(); return; } this.at = n.from; this.see(n.on ?? { from: n.open, to: n.close }); this.draw(); }, ...(n.kind === "edit" && n.quote !== null ? [this.diff(n), ...(n.text ? [el("span", "tk-why", n.text)] : [])] : [el("span", "tk-text", n.text || (n.kind === "aim" ? "No aim written" : "Empty"))]), ...(small.length ? [el("span", "tk-small", ...small)] : []));
    main.dataset.k = `m${n.from}`; main.setAttribute("aria-expanded", String(on));
    const row = el("div", `tk-row${on ? " on" : ""}${n.done ? " done" : ""}${n.kind === "todo" && !n.command ? "" : " in"}`), body = el("div", "tk-body", main);
    if (n.kind === "todo" && !n.command) { const c = el("input"); c.type = "checkbox"; c.checked = n.done; c.dataset.k = `c${n.from}`; c.setAttribute("aria-label", `Done: ${n.text || n.label}`); c.onchange = () => this.tick(n.from); row.append(c); }
    if (on) body.append(this.more(n));
    row.append(body);
    return row;
  }
  /** What can be done with the item that is open. */
  private more(n: Note): HTMLElement {
    const box = el("div", "tk-more"), fresh = () => this.notes.find((k) => k.from === this.at) ?? n, edit = (to: Parameters<typeof changeNote>[2], said: string) => this.apply(changeNote(this.text, fresh(), to), said);
    if (n.replies.length) box.append(el("div", "tk-thread", ...n.replies.map((r) => el("p", "", ...(r.by ? [el("b", "", `${r.by} `)] : []), r.text))));
    const area = (label: string, was: string, done: (t: string) => void) => { const a = field(label); a.value = a.dataset.was = was; a.dataset.k = label; const save = () => { if (a.value === a.dataset.was) return; const t = a.value.trim(); a.dataset.was = a.value; if (t !== was) done(t); }; a.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } else if (e.key === "Escape" && a.value !== was) { e.preventDefault(); e.stopPropagation(); a.value = a.dataset.was = was; } }; a.onblur = save; return a; };
    if (!n.command) {
      box.append(area(n.kind === "edit" ? "Reason" : "What it says", n.text, (text) => edit({ text }, "Changed.")));
      if (n.kind === "todo") {
        const pick = el("select", "tk-kind"), known = TAGS.some(([k]) => k === n.tag); pick.setAttribute("aria-label", "Kind of task"); pick.dataset.k = "kind";
        pick.append(...[...TAGS.map(([k, name]) => [k, name]), ...(known ? [] : [[n.tag, tagName(n.tag)]])].map(([k, name]) => { const o = el("option", "", name); o.value = k; o.selected = k === n.tag; return o; }));
        pick.onchange = () => edit({ tag: pick.value }, "Changed."); box.append(pick);
      }
      if (n.kind !== "aim") box.append(area("Reply", "", (text) => { if (text) edit({ reply: { by: "", text } }, "Reply added."); }));
    }
    const out = () => { const m = fresh(); this.at = null; this.light(null); return m; };
    box.append(el("div", "tk-do",
      ...(n.kind === "edit" ? [...(n.on ? [button("act tk-first", () => { const m = out(); this.apply(acceptEdit(this.text, m), "Edit accepted."); }, "Accept")] : []), button("act", () => { const m = out(); this.apply(rejectEdit(this.text, m), "Edit rejected."); }, n.on ? "Reject" : "Remove")]
        : [...(n.command && !n.inside ? [button("act tk-first", () => { const m = out(); this.apply(quieten(this.text, this.doc, m), "It no longer prints."); }, "Make it a task that doesn’t print")] : []), button("act", () => { const m = out(); this.apply([removeNote(this.text, m)], n.kind === "todo" ? "Task removed." : "Note removed."); }, "Remove")])));
    return box;
  }

  /** Flags worth showing: not dismissed, and not already a task. */
  private live(): Flag[] {
    const s = this.text, d = this.doc, mine = this.notes.filter((n) => n.on && !n.done);
    this.flags = flagsIn(s, d, seen(s, d));
    return this.flags.filter((f) => !this.gone.has(flagKey(f)) && !mine.some((n) => n.on!.from < f.to && n.on!.to > f.from && (n.kind === "edit" || n.tag === RULES[f.rule].tag)));
  }
  private task(f: Flag) { const at = wordsAt(this.text, this.doc, f.from, f.to); return addNote(this.text, this.doc, f.from, { kind: "todo", tag: RULES[f.rule].tag, text: f.say, on: at }).change; }
  private drawFlags(all: Flag[]) {
    const groups = new Map<Rule, Flag[]>(), hidden = this.flags.filter((f) => this.gone.has(flagKey(f))).length;
    for (const f of all) groups.set(f.rule, [...(groups.get(f.rule) ?? []), f]);
    this.list.replaceChildren(...[...groups].map(([r, l]) => {
      const add = button("act", () => { this.at = null; this.apply(l.map((f) => this.task(f)), `${many(l.length, "task")} added.`); }, l.length > 1 ? "Add all to tasks" : "Add to tasks"); add.dataset.k = `a${r}`; add.setAttribute("aria-label", `${add.textContent}: ${RULES[r].name}`);
      return el("div", "f-group", el("h3", "", el("span", "f-name", RULES[r].name), add), ...l.map((f) => {
        const on = this.at === f.from, main = button("tk-main", () => { this.at = on ? null : f.from; if (on) this.light(null); else this.see(f); this.draw(); }, el("span", "tk-text", cut(f.words, 130)), el("span", "tk-small", el("span", "", f.say))), body = el("div", "tk-body", main);
        main.dataset.k = `f${f.rule}${f.from}`; main.setAttribute("aria-expanded", String(on));
        if (on) body.append(el("div", "tk-more", el("div", "tk-do", ...(f.fix !== undefined ? [button("act tk-first", () => { this.at = null; this.light(null); this.apply([{ from: f.from, to: f.to, insert: f.fix! }], "Changed."); }, `Change to “${f.fix}”`)] : []), button("act", () => { this.at = null; this.light(null); this.apply([this.task(f)], "Task added."); }, "Add to tasks"), button("act", () => { this.gone.add(flagKey(f)); this.keep(); this.at = null; this.light(null); this.draw(); this.tell("Flag dismissed.", button("act", () => { this.gone.delete(flagKey(f)); this.keep(); this.draw(); this.tell("Flag restored."); }, "Undo")); }, "Dismiss"))));
        return el("div", `tk-row${on ? " on" : ""}`, body);
      }));
    }), el("p", "quiet tk-none", all.length ? "Flags are worked out on this computer. They aren’t written in the paper unless you add them to your tasks." : "No flags. The app looks for gaps left to fill in, repeated words, claims with no reference, long sentences and inconsistent spelling."),
      ...(hidden ? [el("p", "tk-foot", button("act", () => { this.gone.clear(); this.keep(); this.draw(); }, `Restore ${many(hidden, "dismissed flag")}`))] : []));
  }

  private async drawReady() {
    const turn = ++this.turn, facts = await this.x.facts();
    if (turn !== this.turn || !this.open || this.tab !== "ready") return;
    const list = checks({ ...facts, flags: this.live(), rules: this.rules }), fix = list.filter((c) => c.state === "fix").length, look = list.filter((c) => c.state === "look").length, wait = list.filter((c) => c.state === "wait").length;
    const limit = el("input"), blind = el("input"), focus = (document.activeElement as HTMLElement | null)?.dataset.k;
    limit.type = "number"; limit.min = "0"; limit.step = "100"; limit.value = this.rules.limit ? String(this.rules.limit) : ""; limit.placeholder = "None"; limit.dataset.k = "limit"; limit.onchange = () => { this.rules.limit = Math.max(0, Math.round(Number(limit.value) || 0)); this.keep(); void this.drawReady(); };
    blind.type = "checkbox"; blind.checked = this.rules.blind; blind.dataset.k = "blind"; blind.onchange = () => { this.rules.blind = blind.checked; this.keep(); void this.drawReady(); };
    const MARK: Record<Check["state"], [string, string]> = { ok: ["✓", "Fine"], look: ["?", "Worth a look"], fix: ["!", "To fix"], wait: ["–", "Not checked"] }, y = this.list.scrollTop;
    this.list.replaceChildren(el("div", "tk-rules", el("label", "", "Word limit ", limit), el("label", "", blind, " Blind review")),
      el("p", "tk-sum", fix ? `${many(fix, "thing")} to fix${look ? `, and ${look} to look at` : ""}.` : look ? `Nothing has to be fixed. ${many(look, "thing")} to look at.` : wait ? "No problems found, but not everything has been checked." : "Ready to submit."),
      ...list.map((c) => {
        const row = (p: Point) => { const b = button("tk-main", () => { if (p.go === "flags") this.show("flags"); else if (p.go) this.x.go(p.go); else if (p.at !== undefined) { const n = this.notes.find((k) => k.from === p.at); if (n) { this.showNote(n.from); this.see(n.on ?? { from: n.open, to: n.close }); } else this.see({ from: p.at, to: p.at }); } }, p.say); return b; };
        const more = c.points.length > 4 ? el("details", "", el("summary", "", `${c.points.length - 4} more`), ...c.points.slice(4).map(row)) : null;
        return el("div", `tk-check is-${c.state}`, el("span", "tk-mark", el("span", "", MARK[c.state][0])), el("div", "", el("p", "", el("b", "", c.name), el("span", "sr-only", `. ${MARK[c.state][1]}.`), ` ${c.say}`), ...c.points.slice(0, 4).map(row), ...(more ? [more] : [])));
      }), el("p", "tk-foot", button("act tk-first", () => this.x.send(), "Send to a journal…")));
    this.list.scrollTop = y;
    if (focus && (document.activeElement === document.body || !document.activeElement)) this.list.querySelector<HTMLElement>(`[data-k="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
  }
}
