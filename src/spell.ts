/**
 * Spelling: quiet underlines under the words you see, never under commands, citations or maths.
 * Right-click a word, or press F7 to go to the next one.
 */
import { modeOf } from "./mode";
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { exact, model, quietly } from "./editor";
import { holder, paintIn } from "./find";
import { parse, type Doc, type Obj } from "./parse";
import { decode } from "./bibtext";
import { el } from "./render";
import { seen, type Stretch } from "./seen";
import { tokens, tongue, type Verdict } from "./words";

export type Speech = "auto" | "british" | "american" | "off";
/** A word that looks wrong. `clean` is false when a command sits inside it. */
export interface Slip { from: number; to: number; word: string; why: 1 | 2; where: Stretch["where"]; clean: boolean }

// --- asking the dictionaries ---
let worker: Worker | null = null, asked = 0;
const waiting = new Map<number, (x: unknown) => void>(), known = new Map<string, Verdict>();
let lang: "british" | "american" | null = null;
const tell = <T>(m: object) => new Promise<T>((r) => {
  worker ??= Object.assign(new Worker(new URL("./speller.ts", import.meta.url), { type: "module" }), { onmessage: (e: MessageEvent<{ id: number; say: unknown }>) => { waiting.get(e.data.id)?.(e.data.say); waiting.delete(e.data.id); } });
  waiting.set(++asked, r as (x: unknown) => void); worker.postMessage({ id: asked, british: lang === "british", ...m });
});

// --- the paper's own words ---
let own = new Set<string>(), shelf = "", names = new Set<string>(), titles = new Set<string>(), bibKey = "";
const plain = (w: string) => w.replace(/[’']s?$/, "").replace(/’/g, "'");
const fine = (w: string) => { const p = plain(w), l = p.toLowerCase(); return own.has(l) || names.has(p); };
/** Points at one paper's word list. It is kept by the app, not in the paper's folder. */
export function useWords(id: string) { shelf = `words:${id}`; try { own = new Set(JSON.parse(localStorage.getItem(shelf) ?? "[]")); } catch { own = new Set(); } again(); }
export const ownWords = () => [...own].sort((a, b) => a.localeCompare(b));
function keep() { localStorage.setItem(shelf, JSON.stringify([...own])); again(); }
export function addWord(w: string) { own.add(plain(w).toLowerCase()); keep(); }
export function dropWord(w: string) { own.delete(w); keep(); }
/** Everyone in the .bib file is spelt right, and so are the words of the titles you cite. */
function learn(s: string, d: Doc) {
  const key = d.tails.filter((t) => /\.bib$/i.test(t.path)).map((t) => t.close - t.open).join() + d.cited.length + s.slice(d.fields.get("author")?.from ?? 0, d.fields.get("author")?.to ?? 0);
  if (key === bibKey) return;
  bibKey = key; names = new Set(); titles = new Set();
  const add = (set: Set<string>, t: string) => { for (const m of t.matchAll(/[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu)) if (m[0].length > 1) set.add(set === names ? plain(m[0]) : plain(m[0]).toLowerCase()); };
  for (const b of d.bib.values()) {
    if (!b.entry) { add(names, b.label); continue; }
    for (const f of ["author", "editor"]) if (b.entry.fields[f]) add(names, decode(b.entry.fields[f], "names").text);
    for (const f of ["title", "booktitle", "journal", "journaltitle", "publisher"]) if (b.entry.fields[f]) add(titles, decode(b.entry.fields[f], "text").text);
  }
  const a = d.fields.get("author");
  if (a) add(names, s.slice(a.from, a.to).replace(/\\[a-zA-Z]+/g, " "));
}

/** The words here that look wrong. Any not met before are looked up, and `later` is called with the answer. */
function slips(all: Stretch[], later: () => void): Slip[] {
  const out: Slip[] = [], ask = new Set<string>();
  for (const x of all) {
    if (x.where === "ref" || x.where === "names") continue;
    for (const t of tokens(x.text, x.odd)) {
      const v = known.get(t.word);
      if (v === undefined) { ask.add(t.word); continue; }
      if (!v || fine(t.word) || (v === 1 && titles.has(plain(t.word).toLowerCase()))) continue;
      let clean = true;
      for (let i = t.from + 1; i < t.to; i++) if (x.at[i] !== x.to[i - 1] && x.at[i] !== x.at[i - 1]) clean = false;
      out.push({ from: x.at[t.from], to: x.to[t.to - 1], word: t.word, why: v, where: x.where, clean });
    }
  }
  if (ask.size) { const list = [...ask], was = lang; void tell<Verdict[]>({ check: list }).then((r) => { if (lang !== was) return; list.forEach((w, i) => known.set(w, r[i])); later(); }); }
  return out;
}

const put = StateEffect.define<Slip[]>();
const field = StateField.define<{ list: Slip[]; deco: DecorationSet }>({
  create: () => ({ list: [], deco: Decoration.none }),
  update(v, tr) {
    for (const e of tr.effects) if (e.is(put)) return { list: e.value, deco: Decoration.set(e.value.filter((x) => x.to > x.from).map((x) => Decoration.mark({ class: "slip" }).range(x.from, x.to)), true) };
    if (!tr.docChanged) return v;
    return { list: v.list.map((x) => ({ ...x, from: tr.changes.mapPos(x.from, 1), to: tr.changes.mapPos(x.to, -1) })).filter((x) => x.to > x.from && !tr.changes.touchesRange(x.from, x.to)), deco: v.deco.map(tr.changes).update({ filter: (a, b) => !touched(tr.changes, a, b) }) };
  },
  provide: (f) => EditorView.decorations.from(f, (x) => x.deco),
});
/** Whether an edit reached into this stretch of the new text. */
const touched = (c: { iterChangedRanges(f: (a: number, b: number, x: number, y: number) => void): void }, a: number, b: number) => { let hit = false; c.iterChangedRanges((_a, _b, x, y) => { if (x <= b && y >= a) hit = true; }); return hit; };

const live = new Set<{ again(): void }>();
/** Looks at everything afresh: the language or the word list changed. */
function again() { for (const v of live) v.again(); }

let turn = 0;
/** Works out which language to check in: the one chosen, the one the paper says, the one it is already written in, or the computer's. */
export function speak(want: Speech, doc?: Doc, s = "") {
  const setup = doc ? s.slice(0, doc.bodyFrom) + doc.tails.filter((t) => !/\.bib$/i.test(t.path)).map((t) => s.slice(t.open, t.close)).join("\n") : "";
  const said = want === "auto" ? tongue(setup) : want, n = ++turn;
  const use = (x: typeof lang) => { if (n !== turn || x === lang) return; lang = x; known.clear(); again(); };
  if (said) { use(said === "none" || said === "off" ? null : said); return; }
  const words = new Set(doc ? seen(s, doc).flatMap((x) => (x.where === "ref" || x.where === "names" ? [] : tokens(x.text, x.odd).map((t) => t.word))) : []);
  void tell<typeof lang>({ weigh: [...words] }).then((x) => use(x ?? (/^en-(us|ca)\b/i.test(navigator.language) ? "american" : "british")));
}
export const speaking = () => lang;
/** What a word just typed must have been meant to be, or null if it is right, or could be several things. */
export const meant = async (word: string): Promise<string | null> => (!lang || fine(word) || titles.has(plain(word).toLowerCase()) ? null : tell<string | null>({ fix: word }));

/** Checks an editor's words. `read` gives its words; pieces of a form pass their own. */
function checking(read: (v: EditorView) => Stretch[], paper: boolean): Extension {
  return [field, ViewPlugin.fromClass(class {
    timer = 0; frame = 0; typed = false; gone = false;
    constructor(readonly view: EditorView) { live.add(this); this.soon(0); }
    destroy() { this.gone = true; live.delete(this); clearTimeout(this.timer); cancelAnimationFrame(this.frame); }
    again() { this.soon(0); }
    soon(ms: number) { clearTimeout(this.timer); this.timer = window.setTimeout(() => this.look(), ms); }
    update(u: ViewUpdate) {
      if (u.docChanged) { this.typed = u.transactions.some((t) => t.isUserEvent("input.type") || t.isUserEvent("delete")); this.soon(350); }
      else if (u.selectionSet && this.typed) { this.typed = false; this.soon(60); }
      if (paper && (u.viewportChanged || u.geometryChanged || u.transactions.some((t) => t.effects.some((e) => e.is(put))))) this.paint();
    }
    look() {
      if (this.gone) return;
      const was = this.view.state.field(field).list;
      let now: Slip[] = [];
      if (lang) {
        now = slips(read(this.view), () => this.soon(0));
        // The word being typed isn't finished, so it isn't wrong yet.
        const at = this.view.state.selection.main.head;
        if (this.typed && this.view.hasFocus) now = now.filter((x) => x.to !== at);
      }
      if (now.length !== was.length || now.some((x, i) => x.from !== was[i].from || x.to !== was[i].to)) this.view.dispatch({ effects: put.of(now) });
    }
    /** Captions, tables and footnotes are drawn whole, so their words are marked on the page itself. */
    paint() {
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        if (this.gone) return;
        const d = this.view.state.field(model).doc, by = new Map<Obj, Set<string>>();
        for (const x of this.view.state.field(field).list) { const o = x.where === "title" ? d.objs.find((k) => k.kind === "title") : holder(d, x.from); if (o) by.set(o, (by.get(o) ?? new Set()).add(x.word)); }
        paintIn(this.view, "slip", [...by].map(([o, set]) => ({ o, test: (t: string) => tokens(t).filter((k) => set.has(k.word)) })));
      });
    }
  })];
}
export const spelling: Extension = checking((v) => { const s = v.state.doc.toString(), d = v.state.field(model).doc; learn(s, d); return seen(s, d); }, true);
/** The same for one piece of a form. */
export const spellPiece = (doc: () => Doc): Extension => [checking((v) => { const s = v.state.doc.toString(); return seen(s, parse(s, undefined, doc())); }, false), EditorView.domEventHandlers({ contextmenu: (e, v) => openAt(v, e) })];

// --- putting one right ---
let box: HTMLDialogElement;
function make() {
  box = el("dialog", "slips"); document.body.append(box);
  // A click outside closes it, and still counts if it was on the way back to where you came from.
  box.onclick = (e) => { if (e.target !== box) return; box.close(); document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.closest(".tour"))?.closest("button")?.click(); };
  box.onkeydown = (e) => {
    const all = [...box.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement), by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by) { e.preventDefault(); all[(i + by + all.length) % all.length]?.focus(); }
  };
}
function menu(view: EditorView, x: Slip, at: DOMRect, next?: () => void) {
  if (!box) make();
  const item = (name: Node | string, run: () => void, cls = "") => { const b = el("button", cls, name); b.type = "button"; b.onclick = () => { box.close(); run(); next?.(); }; return b; };
  const fix = (w: string) => view.dispatch({ changes: { from: x.from, to: x.to, insert: w }, annotations: exact.of(true), userEvent: "input.spell" });
  const wait = el("p", "quiet", "Looking…"), more = [item("Add to this paper’s dictionary", () => addWord(x.word)), ...(next ? [item("Skip to the next", () => {})] : [])];
  box.replaceChildren(el("p", "s-why", x.why === 2 ? `“${x.word}” is ${lang === "british" ? "American" : "British"} spelling` : `“${x.word}” isn’t in the dictionary`), wait, el("div", "s-more", ...more));
  box.setAttribute("aria-label", "Spelling");
  box.onclose = () => view.focus();
  box.showModal(); place(at);
  // A command inside the word would be lost, so that one is left to you.
  if (!x.clean) { wait.textContent = "There’s a command inside this word, so change it by hand."; return; }
  void tell<string[]>({ suggest: x.word }).then((list) => {
    if (!box.open) return;
    if (!list.length) { wait.textContent = "No suggestions."; return; }
    wait.replaceWith(...list.map((w, i) => item(w, () => fix(w), i ? "s-word" : "s-word first")));
    if (!box.contains(document.activeElement) || document.activeElement === box || document.activeElement === more[0]) box.querySelector<HTMLElement>(".s-word")?.focus();
    place(at);
  });
}
function place(at: DOMRect) { const r = box.getBoundingClientRect(); box.style.left = `${Math.max(12, Math.min(at.left - 16, innerWidth - r.width - 12))}px`; box.style.top = `${at.bottom + r.height + 14 > innerHeight ? Math.max(12, at.top - r.height - 6) : at.bottom + 6}px`; }

/** The word under a place on the page, in text the editor draws whole. */
function drawnWord(e: MouseEvent): { word: string; range: Range } | null {
  const p = (document as unknown as { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(e.clientX, e.clientY);
  if (!p || !(p.offsetNode instanceof Text)) return null;
  const t = tokens(p.offsetNode.data).find((k) => k.from <= p.offset && p.offset <= k.to);
  if (!t) return null;
  const range = document.createRange(); range.setStart(p.offsetNode, t.from); range.setEnd(p.offsetNode, t.to);
  const r = range.getBoundingClientRect();
  return e.clientX >= r.left - 2 && e.clientX <= r.right + 2 ? { word: t.word, range } : null;
}
/** Opens the menu for the word under the pointer. False if there is nothing wrong with it. */
export function openAt(view: EditorView, e: MouseEvent): boolean {
  if (modeOf(view.state) !== "edit") return false;
  const list = view.state.field(field, false)?.list ?? [], drawn = (e.target as Element).closest?.("[contenteditable=false]");
  if (drawn && view.dom.contains(drawn)) {
    const w = drawnWord(e), d = view.state.field(model, false)?.doc;
    if (!w || !d) return false;
    const p = view.posAtDOM(drawn), o = d.objs.find((k) => k.dFrom <= p && p <= k.dTo), same = list.filter((x) => x.word === w.word && (o?.kind === "title" ? x.where === "title" : holder(d, x.from) === o));
    if (!same.length) return false;
    // Count the same words before this one, to change the one that was clicked.
    const before = document.createRange(); before.setStart(drawn, 0); before.setEnd(w.range.startContainer, w.range.startOffset);
    const n = tokens(before.toString()).filter((k) => k.word === w.word).length;
    e.preventDefault(); menu(view, same[Math.min(n, same.length - 1)], w.range.getBoundingClientRect());
    return true;
  }
  const at = view.posAtCoords({ x: e.clientX, y: e.clientY }), x = at === null ? undefined : list.find((k) => k.from <= at && at <= k.to);
  if (!x) return false;
  e.preventDefault(); openHere(view, x);
  return true;
}
function openHere(view: EditorView, x: Slip, next?: () => void) {
  const a = view.coordsAtPos(x.from, 1), b = view.coordsAtPos(x.to, -1);
  if (a && b) menu(view, x, new DOMRect(a.left, b.top, Math.max(0, b.right - a.left), b.bottom - b.top), next);
}
/** F7: the next word that looks wrong, and its menu. False if there are none. */
export function nextSlip(view: EditorView): boolean {
  const { list } = view.state.field(field), d = view.state.field(model).doc, from = view.state.selection.main.head;
  if (!list.length) return false;
  const x = list.find((k) => k.from > from) ?? list[0], o = x.where === "title" ? d.objs.find((k) => k.kind === "title") : holder(d, x.from);
  view.focus();
  view.dispatch({ selection: { anchor: x.to }, effects: [quietly.of(null), EditorView.scrollIntoView(o ? o.from : x.from, { y: "center" })] });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const go = () => setTimeout(() => nextSlip(view), 60);
    if (!o) { openHere(view, x, go); return; }
    const n = list.filter((k) => k.word === x.word && k.from < x.from && holder(d, k.from) === holder(d, x.from)).length;
    let r = paintIn(view, "slip-on", [{ o, test: (t) => tokens(t).filter((k) => k.word === x.word).slice(n, n + 1) }])[0]?.getBoundingClientRect();
    if (r && (r.top < 110 || r.bottom > innerHeight - 260)) { scrollBy({ top: r.top - innerHeight / 2, behavior: "instant" }); r = new DOMRect(r.left, innerHeight / 2, r.width, r.height); }
    if (r) menu(view, x, r, go); else openHere(view, x, go);
  }));
  return true;
}
export const howMany = (view: EditorView) => view.state.field(field).list.length;
