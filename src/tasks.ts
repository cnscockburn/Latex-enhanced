/** The list of what is left to do: your tasks and suggested edits, and editing flags. It hangs in the right column. */
import { isolateHistory, undo } from "@codemirror/commands";
import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { compare } from "./diff";
import { closePanel, exact, model, notesIn, quietly } from "./editor";
import { modeOf } from "./mode";
import { flagKey, flagsIn, longFor, reading, RULES, STYLE, type Flag, type Rule } from "./flags";
import { acceptEdit, addNote, changeNote, quieten, rejectEdit, removeNote, tagName, TAGS, wordsAt, type Note } from "./notes";
import type { Span } from "./parse";
import type { Change } from "./plot";
import { el, objName, richText } from "./render";
import { seen } from "./seen";

type Tab = "tasks" | "flags";
export interface TaskDesk { /** Opens the card for a new task or suggested edit. */ start(way: "todo" | "edit"): void; /** The name a reviewer signs with. */ name(): string; named(t: string): void; toggled(open: boolean): void; /** The cursor has been put somewhere. */ touch(): void }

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
  private box = el("section", "find tasks"); private tabs = el("div", "seg tk-tabs"); private make = el("div", "tk-make"); private chips = el("div", "seg tk-kinds");
  private news = el("p", "f-news"); private list = el("div", "f-list tk-list");
  private tab: Tab = "tasks"; private want = "open"; private byKind = false; private at: number | null = null; private later = 0; private replying = false;
  private id = ""; private gone = new Set<string>(); /** Kinds of flag turned off for this paper. */ private off = new Set<Rule>(); private guide = false; private measure = false;
  private flags: Flag[] = [];

  constructor(private view: EditorView, private x: TaskDesk) {
    this.box.setAttribute("aria-label", "Tasks"); this.news.setAttribute("role", "status"); this.dom.hidden = true;
    this.tabs.setAttribute("role", "tablist"); this.list.setAttribute("role", "tabpanel"); this.list.id = "tk-panel";
    this.box.append(el("div", "f-top", this.tabs, button("act", () => this.close(), "Close")), this.make, this.chips, this.news, this.list); this.dom.append(this.box);
    this.box.onkeydown = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); return; }
      const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0, rows = [...this.list.querySelectorAll<HTMLElement>(".tk-main")], i = rows.indexOf(document.activeElement as HTMLElement);
      if (by && i >= 0) { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, i + by))].focus(); }
    };
    this.tabs.onkeydown = (e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!by) return; e.preventDefault(); const all = [...this.tabs.children] as HTMLElement[]; all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].click(); (this.tabs.querySelector("[aria-selected=true]") as HTMLElement).focus(); };
  }
  private get text() { return this.view.state.doc.toString(); }
  private get doc() { return this.view.state.field(model).doc; }
  private get notes() { return notesIn(this.view.state).filter((n) => n.kind !== "point"); }
  /** Tasks and edits still to deal with. */
  left() { return this.notes.filter((n) => (n.kind === "todo" && !n.done) || n.kind === "edit").length; }

  private begin() {
    // The two share a column, so an open form is put away first.
    if (this.view.state.field(model).session) closePanel(this.view, false);
    if (!this.open) { this.open = true; this.dom.hidden = false; this.x.toggled(true); }
  }
  /** `still` leaves the cursor where it is. */
  show(tab: Tab = "tasks", still = false) {
    this.begin();
    this.tab = tab; this.at = null; this.compose(); this.draw();
    if (still) return;
    if (tab === "tasks") this.make.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }); else this.tabs.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
  }
  /** Opens at one note. */
  showNote(from: number, move = false): boolean {
    const n = this.notes.find((k) => k.from === from);
    if (!n) return false;
    this.begin(); this.replying = false;
    this.tab = "tasks"; if (!this.fits(n)) this.want = n.kind === "note" || n.kind === "aim" ? "notes" : n.done ? "done" : "open";
    this.at = from; this.compose(); this.draw(); if (move) this.see(n.on ?? { from: n.open, to: n.close }); else this.light(n.on ?? { from: n.open, to: n.close });
    const row = this.list.querySelector<HTMLElement>(".tk-row.on"); row?.scrollIntoView({ block: "nearest" }); row?.querySelector<HTMLElement>("textarea, .tk-main")?.focus({ preventScroll: true });
    return true;
  }
  close(focus = true) {
    if (!this.open) return;
    this.open = false; this.dom.hidden = true; this.at = null; this.light(null); this.x.toggled(false); if (focus) this.view.focus();
  }
  /** Another paper is open now. */
  use(id: string) {
    this.id = id; this.at = null; this.want = "open"; this.gone = new Set(); this.off = new Set();
    try { this.gone = new Set(JSON.parse(localStorage.getItem(`flags:${id}`) ?? "[]")); this.off = new Set(JSON.parse(localStorage.getItem(`flags-off:${id}`) ?? "[]")); } catch { /* start afresh */ }
    if (this.open) { this.compose(); this.draw(); }
  }
  private keep() { try { localStorage.setItem(`flags:${this.id}`, JSON.stringify([...this.gone])); localStorage.setItem(`flags-off:${this.id}`, JSON.stringify([...this.off])); } catch { /* private window */ } }
  changed(u: ViewUpdate) {
    if (!this.open) return;
    if (u.docChanged) {
      if (this.at !== null) this.at = u.changes.mapPos(this.at, -1);
      clearTimeout(this.later); this.later = window.setTimeout(() => { if (this.open) this.draw(); }, 200);
    }
  }
  tick(from: number) { const n = this.notes.find((k) => k.from === from); if (n) this.apply(changeNote(this.text, n, { done: !n.done }), n.done ? "Marked as not done." : "Marked as done."); }

  // --- adding ---
  /** Another name, or another way of working. */
  compose() {
    const kids: Node[] = [el("div", "tk-do", button("act", () => this.x.start("todo"), "Add a task"), button("act", () => this.x.start("edit"), "Suggest an edit"))];
    if (modeOf(this.view.state) === "review") {
      const name = el("input", "tk-by"); name.type = "text"; name.value = this.x.name(); name.placeholder = "Your name (optional)"; name.autocomplete = "off"; name.spellcheck = false; name.setAttribute("aria-label", "Your name, shown on what you add");
      name.oninput = () => this.x.named(name.value);
      kids.unshift(el("p", "quiet", "Select words in the paper to add a task about them, or type over them to suggest new wording."));
      kids.push(el("label", "tk-sign", "Sign as", name));
    }
    this.make.replaceChildren(...kids);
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
    const n = this.left(), all = this.live(), tab = (t: Tab, name: string, k: number) => { const b = button("", () => { this.tab = t; this.at = null; this.news.replaceChildren(); this.light(null); this.draw(); }, name, ...(k ? [el("span", "tk-n", String(k))] : [])); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(this.tab === t)); b.setAttribute("aria-controls", "tk-panel"); b.tabIndex = this.tab === t ? 0 : -1; return b; }, held = this.tabs.contains(on);
    this.tabs.replaceChildren(tab("tasks", "Tasks", n), tab("flags", "Editing flags", all.length));
    if (held) this.tabs.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
    this.make.hidden = this.tab !== "tasks"; this.chips.hidden = this.tab !== "tasks";
    if (this.tab === "tasks") this.drawTasks(); else this.drawFlags(all);
    this.list.scrollTop = y;
    if (inside) ((key && this.list.querySelector<HTMLElement>(`[data-k="${CSS.escape(key)}"]`)) || this.list.querySelector<HTMLElement>(".tk-row.on :is(textarea, .tk-main)") || this.list.querySelector<HTMLElement>(".tk-main") || this.tabs.querySelector<HTMLElement>("[aria-selected=true]"))?.focus({ preventScroll: true });
  }
  private get typing() { const a = document.activeElement as HTMLTextAreaElement; return a.dataset.was !== undefined && a.value !== a.dataset.was; }
  private fits(n: Note, w = this.want) { return w === "open" ? (n.kind === "todo" && !n.done) || n.kind === "edit" : w === "edits" ? n.kind === "edit" : w === "notes" ? n.kind === "note" || n.kind === "aim" : n.done; }
  private drawTasks() {
    const notes = this.notes, count = (w: string) => notes.filter((n) => this.fits(n, w)).length;
    const kinds: [string, string][] = [["open", "To do"], ["edits", "Suggested edits"], ["notes", "Notes"], ["done", "Done"]];
    const some = kinds.filter(([w]) => w === "open" || count(w));
    if (!some.some(([w]) => w === this.want)) this.want = "open";
    // With one kind of thing in the list there is nothing to choose between.
    this.chips.replaceChildren(...(some.length > 2 || this.want !== "open" || count("open") < notes.length ? some.map(([w, name]) => { const b = button("", () => { this.want = w; this.at = null; this.news.replaceChildren(); this.light(null); this.draw(); }, name, el("span", "tk-n", String(count(w)))); b.setAttribute("aria-pressed", String(w === this.want)); return b; }) : []));
    const list = notes.filter((n) => this.fits(n)), groups = new Map<string, Note[]>();
    for (const n of list) { const k = this.byKind ? (n.kind === "todo" ? tagName(n.tag) : n.label) : String(n.region); groups.set(k, [...(groups.get(k) ?? []), n]); }
    const mixed = new Set(list.map((n) => (n.kind === "todo" ? n.tag : n.kind))).size > 1, foot: Node[] = [];
    if (list.length > 1 && (mixed || this.byKind)) foot.push(button("act", () => { this.byKind = !this.byKind; this.draw(); }, this.byKind ? "Group by section" : "Group by kind"));
    if (this.want === "done" && list.length) foot.push(button("act", () => this.apply(list.map((n) => removeNote(this.text, n)), `${many(list.length, "task")} removed.`), "Remove all of these"));
    this.list.replaceChildren(...[...groups].map(([k, l]) => el("div", "f-group", el("h3", "", el("span", "f-name", ...(this.byKind ? [k] : this.section(Number(k)))), el("span", "f-n", String(l.length))), ...l.map((n) => this.row(n)))),
      ...(!list.length ? [el("p", "quiet tk-none", notes.length ? "Nothing left to do." : "No tasks yet. A task puts a small flag beside its paragraph, and never prints.")] : []), ...(foot.length ? [el("p", "tk-foot", ...foot)] : []));
  }
  private section(r: number): (Node | string)[] { const x = this.doc.regions[r]; return x?.level ? [x.mark ? `${x.mark} ` : "", richText(x.title, this.doc)] : ["Opening"]; }
  private diff(n: Note) {
    const out = el("span", "tk-diff"), was = n.quote ?? "", now = n.now ?? "", ps = !was ? [{ t: now, s: 1 }] : !now ? [{ t: was, s: -1 }] : compare(was, now).flatMap((p) => p.pieces);
    for (const [i, p] of ps.entries()) out.append(...(p.s > 0 && ps[i - 1]?.s! < 0 ? [" "] : []), el(p.s < 0 ? "del" : p.s ? "ins" : "span", "", richText(p.t, this.doc)));
    return out;
  }
  private row(n: Note): HTMLElement {
    const on = this.at === n.from, d = this.doc, o = n.inside ? d.objs.find((x) => x.from <= n.from && n.from < x.to) : undefined, small: (Node | string)[] = [];
    if (n.kind === "todo" ? n.command || (n.tag && !this.byKind) : n.kind !== "edit" && !this.byKind) small.push(el("span", "tk-tag", n.command ? "Prints in the PDF" : n.label));
    if (n.by) small.push(el("span", "", n.by));
    if (n.kind !== "edit" && n.quote) small.push(el("span", "tk-q", "“", richText(cut(n.quote, 70), d), "”")); else if (o) small.push(el("span", "", objName(o)));
    if (n.kind === "edit" && !n.on) small.push(el("span", "bad", "The words have changed since"));
    if (n.replies.length && !on) small.push(el("span", "", `${n.replies.length} ${n.replies.length === 1 ? "reply" : "replies"}`));
    const main = button("tk-main", () => { if (this.at === n.from) { this.at = null; this.light(null); this.draw(); return; } this.at = n.from; this.replying = false; this.see(n.on ?? { from: n.open, to: n.close }); this.draw(); }, ...(n.kind === "edit" && n.quote !== null ? [this.diff(n), ...(n.text ? [el("span", "tk-why", n.text)] : [])] : [el("span", "tk-text", n.text || (n.kind === "aim" ? "No aim written" : "Nothing written yet. Click to write it"))]), ...(small.length ? [el("span", "tk-small", ...small)] : []));
    main.dataset.k = `m${n.from}`; main.setAttribute("aria-expanded", String(on));
    const row = el("div", `tk-row${on ? " on" : ""}${n.done ? " done" : ""}${n.kind === "todo" && !n.command ? "" : " in"}`), body = el("div", "tk-body");
    // An open one is written in place, where its words were.
    if (!on || n.command || n.kind === "edit") body.append(main); else if (small.length) body.append(el("p", "tk-small", ...small));
    if (n.kind === "todo" && !n.command) { const c = el("input"); c.type = "checkbox"; c.checked = n.done; c.dataset.k = `c${n.from}`; c.setAttribute("aria-label", `Done: ${n.text || n.label}`); c.onchange = () => this.tick(n.from); row.append(c); }
    if (on) body.append(this.more(n));
    else if (n.kind === "edit" && n.on) {
      const yes = button("act", () => { this.light(null); this.apply(acceptEdit(this.text, n), "Edit accepted."); }, "Accept"), no = button("act", () => { this.light(null); this.apply(rejectEdit(this.text, n), "Edit rejected."); }, "Reject");
      yes.dataset.k = `y${n.from}`; no.dataset.k = `n${n.from}`; body.append(el("div", "tk-do tk-quick", yes, no));
    }
    row.append(body);
    return row;
  }
  /** What can be done with the item that is open. */
  private more(n: Note): HTMLElement {
    const box = el("div", "tk-more"), fresh = () => this.notes.find((k) => k.from === this.at) ?? n, edit = (to: Parameters<typeof changeNote>[2], said: string) => this.apply(changeNote(this.text, fresh(), to), said);
    if (n.replies.length) box.append(el("div", "tk-thread", ...n.replies.map((r) => el("p", "", ...(r.by ? [el("b", "", `${r.by} `)] : []), r.text))));
    const area = (label: string, was: string, done: (t: string) => void) => { const a = field(label); a.value = a.dataset.was = was; a.dataset.k = label; const save = () => { if (a.value === a.dataset.was) return; const t = a.value.trim(); a.dataset.was = a.value; if (t !== was) done(t); }; a.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } else if (e.key === "Escape" && a.value !== was) { e.preventDefault(); e.stopPropagation(); a.value = a.dataset.was = was; } }; a.onblur = save; return a; };
    const named = (name: string, x: HTMLElement) => el("label", "tk-f", el("span", "", name), x);
    if (!n.command) {
      const says = area(n.kind === "edit" ? "Reason" : n.kind === "todo" ? "What needs doing" : n.kind === "aim" ? "Aim" : "Note", n.text, (text) => edit({ text }, "Saved."));
      says.placeholder = n.kind === "edit" ? "Optional" : "Write it here";
      box.append(named(says.getAttribute("aria-label")!, says));
      if (n.kind === "todo") {
        const pick = el("select", "tk-kind"), known = TAGS.some(([k]) => k === n.tag); pick.dataset.k = "kind";
        pick.append(...[...TAGS.map(([k, name]) => [k, name]), ...(known ? [] : [[n.tag, tagName(n.tag)]])].map(([k, name]) => { const o = el("option", "", name); o.value = k; o.selected = k === n.tag; return o; }));
        pick.onchange = () => edit({ tag: pick.value }, "Saved."); box.append(named("Kind", pick));
      }
      if (n.kind !== "aim" && this.replying) box.append(named("Reply", area("Reply", "", (text) => { if (text) { this.replying = false; edit({ reply: { by: "", text } }, "Reply added."); } })));
    }
    const reply = !n.command && n.kind !== "aim" && !this.replying ? [button("act", () => { this.replying = true; this.draw(); this.list.querySelector<HTMLElement>('[data-k="Reply"]')?.focus(); }, "Reply")] : [];
    const out = () => { const m = fresh(); this.at = null; this.light(null); return m; };
    box.append(el("div", "tk-do",
      ...(n.kind === "edit" ? [...(n.on ? [button("act tk-first", () => { const m = out(); this.apply(acceptEdit(this.text, m), "Edit accepted."); }, "Accept")] : []), button("act", () => { const m = out(); this.apply(rejectEdit(this.text, m), "Edit rejected."); }, n.on ? "Reject" : "Remove"), ...reply]
        : [...(n.command && !n.inside ? [button("act tk-first", () => { const m = out(); this.apply(quieten(this.text, this.doc, m), "It no longer prints."); }, "Make it a task that doesn’t print")] : []), ...(n.kind === "todo" && !n.command ? [button("act tk-first", () => { const m = out(); this.tick(m.from); }, n.done ? "Mark as not done" : "Mark as done")] : []), ...reply, button("act", () => { const m = out(); this.apply([removeNote(this.text, m)], n.kind === "todo" ? "Task removed." : "Note removed."); }, "Remove"), ...(n.command ? [] : [button("act tk-end", () => { this.at = null; this.light(null); this.draw(); }, "Close")])])));
    return box;
  }

  /** Flags worth showing: not dismissed, and not already a task. */
  live(): Flag[] {
    // The sentence being written isn't finished, so it isn't wrong yet.
    const at = this.view.hasFocus ? this.view.state.selection.main.head : -1, s = this.text, d = this.doc, mine = this.notes.filter((n) => n.on && !n.done);
    this.flags = flagsIn(s, d, seen(s, d));
    return this.flags.filter((f) => !this.off.has(f.rule) && !(f.rule === "loose" && f.from <= at && at <= f.to + 1) && !this.gone.has(flagKey(f)) && !mine.some((n) => n.on!.from < f.to && n.on!.to > f.from && (n.kind === "edit" || n.tag === RULES[f.rule].tag)));
  }
  private task(f: Flag) { const at = wordsAt(this.text, this.doc, f.from, f.to); return addNote(this.text, this.doc, f.from, { kind: "todo", tag: RULES[f.rule].tag, text: f.say, on: at }).change; }
  /** The length of every sentence, section by section, as a row of bars. */
  private lengths(): HTMLElement[] {
    const d = this.doc, list = reading(d, seen(this.text, d)), all = list.flatMap((r) => r.lengths.map((l) => l.n)), limit = longFor(all), top = Math.max(limit, ...all);
    if (all.length < 5) return [];
    const usual = [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)], box = el("details", "tk-guide f-read", el("summary", "", `About ${usual} words in a sentence`), el("p", "quiet", `Each bar is a sentence, and its height is how many words it has. Those over ${limit} are marked.`), ...list.map((r) => {
      const name = r.region ? d.regions[r.region].title.replace(/\\[a-zA-Z]+\*?|[{}$]/g, "").trim() : "Title and abstract", go = button("act", () => this.see({ from: r.lengths[0].at, to: r.lengths[0].at }), name), bars = el("div", "f-bars", ...r.lengths.map((l) => { const b = el("i", l.n > limit ? "over" : ""); b.style.height = `${Math.max(6, (100 * l.n) / top)}%`; b.title = many(l.n, "word"); return b; }));
      go.title = "Go to this section"; go.dataset.k = `l${r.region}`; bars.setAttribute("role", "img"); bars.setAttribute("aria-label", `${many(r.lengths.length, "sentence")}, the longest with ${Math.max(...r.lengths.map((l) => l.n))} words`);
      // Anywhere above a bar counts, because short ones are hard to hit.
      bars.onclick = (e) => { const i = [...bars.children].findLastIndex((b) => b.getBoundingClientRect().left <= e.clientX); if (i < 0) return; const a = r.lengths[i].at, end = r.lengths[i + 1]?.at; this.see({ from: a, to: Math.max(a + 1, Math.min(end ?? a + 40, a + 40)) }); };
      return el("div", "f-sec", el("div", "", go, el("span", "quiet", `about ${r.usual}`)), bars);
    }));
    box.open = this.measure; box.ontoggle = () => { this.measure = box.open; };
    return [box];
  }
  private drawFlags(all: Flag[]) {
    const groups = new Map<Rule, Flag[]>(), hidden = this.flags.filter((f) => this.gone.has(flagKey(f))).length, guide = el("details", "tk-guide", el("summary", "", "What the app looks for"), el("p", "quiet", "Untick anything you don’t want flagged in this paper."), ...[...(Object.keys(RULES) as Rule[])].sort((a, b) => Number(STYLE.has(a)) - Number(STYLE.has(b))).map((r) => { const c = el("input"); c.type = "checkbox"; c.checked = !this.off.has(r); c.dataset.k = `o${r}`; c.onchange = () => { if (c.checked) this.off.delete(r); else this.off.add(r); this.keep(); this.draw(); }; return el("label", "", c, el("span", "", el("b", "", RULES[r].name), ` ${RULES[r].what}`)); }));
    guide.open = this.guide; guide.ontoggle = () => { this.guide = guide.open; };
    for (const f of all) groups.set(f.rule, [...(groups.get(f.rule) ?? []), f]);
    // Mistakes first, then style, with a name over each when there are both.
    const styled = [...groups.keys()].filter((r) => STYLE.has(r)), first = (r: Rule) => (r === styled[0] ? "Style" : styled.length && r === [...groups.keys()].find((k) => !STYLE.has(k)) ? "To check" : "");
    this.list.replaceChildren(...this.lengths(), ...[...groups].sort(([a], [b]) => Number(STYLE.has(a)) - Number(STYLE.has(b))).flatMap(([r, l]) => {
      const add = button("act", () => { this.at = null; this.apply(l.map((f) => this.task(f)), `${many(l.length, "task")} added.`); }, l.length > 1 ? "Add all to tasks" : "Add to tasks"); add.dataset.k = `a${r}`; add.setAttribute("aria-label", `${add.textContent}: ${RULES[r].name}`);
      const over = first(r); return [...(over ? [el("h2", "f-part", over)] : []), el("div", "f-group", el("h3", "", el("span", "f-name", RULES[r].name), add), ...l.map((f) => {
        const on = this.at === f.from, main = button("tk-main", () => { this.at = on ? null : f.from; if (on) this.light(null); else this.see(f); this.draw(); }, el("span", "tk-text", cut(f.words, 130)), el("span", "tk-small", el("span", "", f.say))), body = el("div", "tk-body", main);
        main.dataset.k = `f${f.rule}${f.from}`; main.setAttribute("aria-expanded", String(on));
        if (on) body.append(el("div", "tk-more", el("div", "tk-do", ...(f.fix !== undefined && modeOf(this.view.state) === "edit" ? [button("act tk-first", () => { this.at = null; this.light(null); this.apply([{ from: f.from, to: f.to, insert: f.fix! }], "Changed."); }, `Change to “${f.fix}”`)] : []), button("act", () => { this.at = null; this.light(null); this.apply([this.task(f)], "Task added."); }, "Add to tasks"), button("act", () => { this.gone.add(flagKey(f)); this.keep(); this.at = null; this.light(null); this.draw(); this.tell("Flag dismissed.", button("act", () => { this.gone.delete(flagKey(f)); this.keep(); this.draw(); this.tell("Flag restored."); }, "Undo")); }, "Dismiss"))));
        return el("div", `tk-row${on ? " on" : ""}`, body);
      }))];
    }), el("p", "quiet tk-none", all.length ? "Flags are worked out on this computer. They aren’t written in the paper unless you add them to your tasks." : "Nothing to flag."), guide,
      ...(hidden ? [el("p", "tk-foot", button("act", () => { this.gone.clear(); this.keep(); this.draw(); }, `Restore ${many(hidden, "dismissed flag")}`))] : []));
  }
}
