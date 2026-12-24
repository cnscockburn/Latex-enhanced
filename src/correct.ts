/** Autocorrect: puts a slip right once the word is finished. Backspace straight afterwards, or undo, brings back what was typed, and it is then left alone. */
import { isolateHistory } from "@codemirror/commands";
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { exact } from "./editor";
import { SLIPS } from "./slips";
import { meant } from "./spell";
import { inWords, made } from "./typing";

const SHOWN = 1600;
const lit = StateEffect.define<{ from: number; to: number } | null>();
/** Marks the word for a moment, so a change is never made unseen. */
const mark = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) { let now = v.map(tr.changes); for (const e of tr.effects) if (e.is(lit)) now = e.value ? Decoration.set([Decoration.mark({ class: "corrected" }).range(e.value.from, e.value.to)]) : Decoration.none; return now; },
  provide: (f) => EditorView.decorations.from(f),
});

export function correcting(on: () => boolean): Extension {
  return [mark, ViewPlugin.fromClass(class {
    /** Words the person has put back, or that were being looked up. */ left = new Set<string>();
    asked: { from: number; word: string }[] = [];
    done: { from: number; word: string; now: string } | null = null;
    timer = 0; gone = false;
    constructor(readonly view: EditorView) {}
    destroy() { this.gone = true; clearTimeout(this.timer); }
    update(u: ViewUpdate) {
      if (!u.docChanged) return;
      for (const a of this.asked) a.from = u.changes.mapPos(a.from, 1);
      if (this.done) {
        this.done.from = u.changes.mapPos(this.done.from, -1);
        if (u.transactions.some((t) => t.isUserEvent("undo")) && u.state.sliceDoc(this.done.from, this.done.from + this.done.word.length) === this.done.word) { this.left.add(this.done.word); this.done = null; }
      }
      if (!on() || !u.transactions.some((t) => t.isUserEvent("input.type") || t.isUserEvent("input"))) return;
      let at = -1, n = 0;
      u.changes.iterChanges((_a, _b, from, _to, ins) => { n++; if (/^[\s.,;:!?)]/.test(ins.toString()) && ins.length <= 3) at = from; });
      if (n !== 1 || at < 0) return;
      const line = u.state.doc.lineAt(at), word = /(?<![\p{L}\p{N}\\@_/.:'’-])\p{L}{2,}$/u.exec(u.state.sliceDoc(line.from, at))?.[0];
      if (!word || this.left.has(word) || !inWords(u.state, at)) return;
      // A word the paper already uses is meant, unless it is a slip everyone makes.
      if (!SLIPS.has(word.toLowerCase()) && u.state.doc.toString().split(new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, "u")).length > 2) return;
      const ask = { from: at - word.length, word };
      this.asked.push(ask);
      void meant(word).then((now) => { this.asked = this.asked.filter((x) => x !== ask); if (now && !this.gone) this.put(ask.from, word, now); });
    }
    put(from: number, word: string, now: string) {
      const { state } = this.view, to = from + word.length, head = state.selection.main.head;
      if (state.sliceDoc(from, to) !== word || (from <= head && head <= to) || !inWords(state, to)) return;
      this.view.dispatch({ changes: { from, to, insert: now }, annotations: [exact.of(true), isolateHistory.of("full")], userEvent: "input.correct" });
      const at = this.view.state.selection.main.head;
      this.done = { from, word, now };
      this.view.dispatch({ effects: [lit.of({ from, to: from + now.length }), EditorView.announce.of(`Corrected to ${now}`), ...(at > from ? [made.of({ from, to: from + now.length, raw: word, caret: at - now.length + word.length, at, back: () => { this.left.add(word); this.done = null; } })] : [])] });
      clearTimeout(this.timer); this.timer = window.setTimeout(() => { if (!this.gone) this.view.dispatch({ effects: lit.of(null) }); }, SHOWN);
    }
  })];
}
