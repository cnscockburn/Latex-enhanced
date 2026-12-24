/**
 * Turns ordinary typing into correct LaTeX: 5% stays 5%, quotes curl, and
 * “# ”, “- ” and **bold** make what they look like. Only the character just
 * typed is ever acted on, and never inside maths, code or a command.
 */
import { isolateHistory } from "@codemirror/commands";
import { Prec, StateEffect, StateField, type EditorState } from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import { exact, model, startMaths } from "./editor";
import type { Doc } from "./parse";
import { MARKS } from "./project";

/** What to write instead of a character. `shape` ones can be taken back with Backspace; `maths` ones open the maths box. */
export interface Typed { from: number; to: number; insert: string; caret?: number; shape?: boolean; maths?: string; /** What Backspace puts back, if not what was typed. */ raw?: string }

/** Commands whose argument is read as ordinary text. */
const WORDS = new Set("emph textit textbf texttt textsc textsl textrm textsf textnormal textup textmd text mbox underline uline textsuperscript textsubscript part chapter section subsection subsubsection paragraph subparagraph caption footnote title author thanks".split(" "));
const GRID = /\\(begin|end)\{(tabular[x*]?|longtable|array|equation|align(?:ed|at)?|gather(?:ed)?|multline|eqnarray|split|cases|[pbvBV]?matrix|tikzpicture|axis|verbatim|lstlisting|minted)\*?\}/g;
const NOTE = "% NOTE: ";
const odd = (before: string) => /(^|[^\\])(\\\\)*\\$/.test(before);

/** Whether a place takes ordinary words, rather than maths, code, a comment or a command's settings. */
export function inWords(state: EditorState, at: number): boolean {
  const d = state.field(model).doc, line = state.doc.lineAt(at), before = state.sliceDoc(line.from, at);
  if (at < d.bodyFrom || at > d.bodyTo || d.lines.some((l) => l.pos === line.from && l.cls === "l-code")) return false;
  if ([...d.objs, ...d.code].some((o) => o.from < at && at < o.to) || d.comments.some((c) => c.from < at && at <= c.to)) return false;
  if (/\\[a-zA-Z]+\*?\[[^\]]*$/.test(before)) return false;
  let deep = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    if (odd(before.slice(0, i))) continue;
    if (before[i] === "}") deep++;
    else if (before[i] === "{" && deep-- === 0) { const m = /\\([a-zA-Z]+)\*?(?:\[[^\]]*\]|\{[^{}]*\})*$/.exec(before.slice(0, i)); if (m && !WORDS.has(m[1])) return false; deep = 0; }
  }
  // A table or equation still being written by hand.
  const open: string[] = [];
  for (const m of state.sliceDoc(Math.max(d.bodyFrom, at - 3000), at).matchAll(GRID)) if (m[1] === "begin") open.push(m[2]); else open.pop();
  return !open.length;
}
/** Whether a line starts a paragraph of its own, so it can become a heading or list. */
function alone(state: EditorState, d: Doc, at: number): boolean {
  const l = state.doc.lineAt(at), up = l.number > 1 ? state.doc.line(l.number - 1).text : "", down = l.number < state.doc.lines ? state.doc.line(l.number + 1).text : "";
  if (d.lines.some((x) => x.pos === l.from && x.cls.startsWith("l-item")) || d.wraps.some((w) => w.from < at && at < w.to)) return false;
  return (!up.trim() || MARKS.test(up) || /^\s*\\(end|begin)\{/.test(up)) && (!state.sliceDoc(at, l.to).trim() || !down.trim() || MARKS.test(down) || /^\s*\\end\{/.test(down));
}
const whole = (s: string) => { let n = 0; for (const c of s.replace(/\\[{}\\]/g, "")) { if (c === "{") n++; else if (c === "}" && --n < 0) return false; } return !n; };
/** The quotation marks a paper uses: LaTeX's own, or curly ones typed directly. */
function marks(state: EditorState): { d: [string, string]; s: [string, string] } | null {
  const text = state.doc.toString();
  if (/\\usepackage\[[^\]]*(german|austrian|dutch|swedish)[^\]]*\]\{babel\}/.test(text)) return null; // there, " is a command
  return /“/.test(text) && !/``/.test(text) ? { d: ["“", "”"], s: ["‘", "’"] } : { d: ["``", "''"], s: ["`", "'"] };
}
const begins = (before: string) => /(^|[\s~([{—–`“‘]|--)$/.test(before);

export function typed(state: EditorState, ch: string): Typed | null {
  const { from: a, to: b } = state.selection.main;
  if (ch.length !== 1 || !/[\s%&#_^$"'`*~<>|.=]|\W/.test(ch) && !/#$/.test(state.sliceDoc(Math.max(0, a - 1), a))) return null;
  const sofar = state.sliceDoc(state.doc.lineAt(a).from, a);
  if (a === b && ch === "%" && sofar === "%" && a === state.doc.lineAt(a).to) return { from: a - 1, to: a, insert: NOTE, shape: true };
  if (a === b && ch === " " && sofar.endsWith(NOTE)) return { from: a, to: a, insert: "" };
  if (!inWords(state, a) || (a !== b && !inWords(state, b))) return null;
  const d = state.field(model).doc, line = state.doc.lineAt(a), before = state.sliceDoc(line.from, a), after = state.sliceDoc(b, Math.max(b, line.to)), here = (insert: string): Typed => ({ from: a, to: b, insert });
  if (odd(before)) return null;
  if (a !== b) {
    const sel = state.sliceDoc(a, b);
    if (d.objs.some((o) => o.from === a && o.to === b)) return plain(ch, here);
    if (ch === "$") return whole(sel) && !/[$\n]/.test(sel) ? { ...here(`$${sel}$`), shape: true } : here("\\$");
    if (ch === '"') { const q = marks(state); return q && whole(sel) ? { ...here(q.d[0] + sel + q.d[1]), shape: true } : null; }
    if (ch === "*") return whole(sel) && !/\n/.test(sel) ? { ...here(`\\emph{${sel}}`), shape: true } : null;
    return plain(ch, here);
  }

  // Things that make a heading or a list, once a space follows them.
  const hash = /^(\s*)(#{1,3})$/.exec(before);
  if (hash && (ch !== "#" || hash[2].length === 3)) {
    if (ch === " " && alone(state, d, a)) {
      const names = /^[^%\n]*\\chapter\b/m.test(state.sliceDoc(d.bodyFrom, d.bodyTo)) ? ["chapter", "section", "subsection"] : ["section", "subsection", "subsubsection"], open = `\\${names[hash[2].length - 1]}{`;
      return { from: line.from, to: line.to, insert: `${open}${after.trim()}}`, caret: open.length, shape: true };
    }
    const next = ch === "#" ? "\\#" : plain(ch, here)?.insert ?? ch;
    return { from: a - hash[2].length, to: a, insert: "\\#".repeat(hash[2].length) + next };
  }
  if (ch === "#" && /^\s*#{0,2}$/.test(before) && alone(state, d, a)) return null;
  if (ch === " ") {
    const nest = /^([ \t]*)\\item\s+(?:([-*])|1[.)])$/.exec(before), list = /^\s*(?:([-*])|1[.)])$/.exec(before);
    if (nest && !after.trim() && hasItemAbove(state, line.number)) { const n = nested(nest[1], nest[2] ? "itemize" : "enumerate"); return { from: line.from, to: line.to, ...n, shape: true }; }
    const below = () => (line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim() && !/^\s*\\end\{/.test(state.doc.line(line.number + 1).text) ? "\n" : "");
    if (list && alone(state, d, a)) { const env = list[1] ? "itemize" : "enumerate", open = `\\begin{${env}}\n  \\item `; return { from: line.from, to: line.to, insert: `${open}${after.trim()}\n\\end{${env}}${below()}`, caret: open.length, shape: true }; }
    if (/^\s*\$>\$$/.test(before) && alone(state, d, a)) { const open = "\\begin{quote}\n"; return { from: line.from, to: line.to, insert: `${open}${after.trim()}\n\\end{quote}${below()}`, caret: open.length, shape: true }; }
    return null;
  }

  switch (ch) {
    case "%":
      if (!before.trim() && !after.trim()) return null; // a line of its own is a note
      if (/(^|[^\\])\\%$/.test(before) && !after.trim()) return { from: a - 2, to: a, insert: NOTE, shape: true };
      return here("\\%");
    case "$":
      if (d.code.some((c) => c.from >= line.from && c.to <= a && state.sliceDoc(c.from, c.to) === "$")) return null;
      return /[A-Z]$/.test(before) ? here("\\$") : { ...here(""), maths: "" };
    // x_1 and 10^5 are maths, however they were typed.
    case "_": { const m = /(?:^|[^\w\\@/.])([A-Za-z])$/.exec(before); return m ? { from: a - 1, to: a, insert: "", maths: `${m[1]}_` } : here("\\_"); }
    case "^": { const m = /(?:^|[^\w\\@/.])([A-Za-z]{1,2}|\d{1,6})$/.exec(before); return m ? { from: a - m[1].length, to: a, insert: "", maths: `${m[1]}^` } : here("\\textasciicircum{}"); }
    case ">": if (/(^|[^-])-$/.test(before)) return { from: a - 1, to: a, insert: "$\\to$", shape: true }; break;
    case "=": { const m = /\$([<>])\$$/.exec(before); return m ? { from: a - 3, to: a, insert: m[1] === "<" ? "$\\leq$" : "$\\geq$", shape: true } : null; }
    case "~": return !before || /\s$/.test(before) ? { ...here("$\\sim$"), shape: true } : null;
    case ".": return /(^|[^.])\.\.$/.test(before) ? { from: a - 2, to: a, insert: "\\ldots{}", shape: true } : null;
    case '"': { const q = marks(state); return q && here(begins(before) ? q.d[0] : q.d[1] === "''" && /(^|[^'])'$/.test(before) ? "\\,''" : q.d[1]); } // ''' would close them in the wrong order
    case "'": { const q = marks(state); return q && begins(before) ? here(q.s[0]) : null; }
    case "*": {
      const bold = /\*\*([^*\s](?:[^*]*[^*\s])?)\*$/.exec(before), slant = /(?:^|[^*\w\\])(\*([^*\s](?:[^*]*[^*\s])?))$/.exec(before);
      if (bold && whole(bold[1])) return { from: a - bold[0].length, to: a, insert: `\\textbf{${bold[1]}}`, shape: true };
      return slant && whole(slant[2]) ? { from: a - slant[1].length, to: a, insert: `\\emph{${slant[2]}}`, shape: true } : null;
    }
    case "`": { const m = /(?:^|[\s(])(`([^`'\s](?:[^`']*[^`'\s])?))$/.exec(before); return m && whole(m[2]) ? { from: a - m[1].length, to: a, insert: `\\texttt{${m[2]}}`, shape: true } : null; }
  }
  return plain(ch, here);
}
/** How a change goes in. One that replaces something is already worked out in full. */
export const spec = (t: Typed) => ({ changes: { from: t.from, to: t.to, insert: t.insert }, selection: { anchor: t.from + (t.caret ?? t.insert.length) }, scrollIntoView: true, userEvent: "input.type", annotations: t.from < t.to ? [exact.of(true)] : [] });
const PLAIN: Record<string, string> = { "%": "\\%", "&": "\\&", "#": "\\#", _: "\\_", $: "\\$", "^": "\\textasciicircum{}", "<": "$<$", ">": "$>$", "|": "\\textbar{}" };
const plain = (ch: string, here: (t: string) => Typed): Typed | null => (PLAIN[ch] ? { ...here(PLAIN[ch]), ...(/[<>]/.test(ch) ? { shape: true, raw: "" } : {}) } : null);

export const nested = (indent: string, env: string) => { const open = `${indent}\\begin{${env}}\n${indent}  \\item `; return { insert: `${open}\n${indent}\\end{${env}}`, caret: open.length }; };
export function hasItemAbove(state: EditorState, n: number): boolean {
  for (let k = n - 1; k > 0; k--) { const t = state.doc.line(k).text; if (/^\s*\\item\b/.test(t)) return true; if (/^\s*\\(begin|end)\{/.test(t)) return /\\end/.test(t); }
  return false;
}

/** Words copied from elsewhere, made safe. Null if they are LaTeX already, or need nothing. */
export function pasted(text: string, state?: EditorState): string | null {
  if (/\\[a-zA-Z]+|\\[%&#_$]|\$[^$\n]*[\\^_=][^$\n]*\$|^\s*%|^\s*@\w+\s*\{/m.test(text)) return null;
  const q = state ? marks(state) : { d: ["``", "''"] };
  let out = "";
  for (const c of text) out += c === '"' && q ? q.d[begins(out.slice(-2)) ? 0 : 1] : c === "~" ? "\\textasciitilde{}" : c === "\\" ? "\\textbackslash{}" : /[{}]/.test(c) ? `\\${c}` : PLAIN[c] ?? c;
  return out === text ? null : out;
}

// --- putting it in, and taking it back ---
interface Last { from: number; to: number; raw: string; caret: number; at: number; /** Told when it is taken back. */ back?(): void }
export const made = StateEffect.define<Last>();
const last = StateField.define<Last | null>({ create: () => null, update: (v, tr) => tr.effects.find((e) => e.is(made))?.value ?? (tr.docChanged || tr.selection ? null : v) });
export function write(view: EditorView, t: Typed, ch: string) {
  const s = view.state, { to: head, empty } = s.selection.main, base = spec(t);
  if (!t.shape) { view.dispatch(base); return; }
  // Typed over a selection, the selection comes back. A bare # or % would break the paper, so those stay safe.
  const before = (t.raw ?? s.sliceDoc(t.from, Math.min(head, t.to)) + (empty ? ch : "")).replace(/(?<!\\)#/g, "\\#").replace(/(?<!\\)%/g, "\\%");
  const tr = s.update({ ...base, annotations: [...base.annotations, isolateHistory.of("full")] }), at = tr.newSelection.main.head, from = at - (t.caret ?? t.insert.length);
  view.dispatch(tr);
  view.dispatch({ effects: made.of({ from, to: from + t.insert.length, raw: before + s.sliceDoc(Math.min(head, t.to), t.to), caret: from + before.length, at }) });
}
/** Backspace straight after something was changed for you puts back what you typed. */
const takeBack: Command = (view) => {
  const l = view.state.field(last), s = view.state.selection.main;
  if (!l || !s.empty || s.head !== l.at) return false;
  l.back?.();
  view.dispatch({ changes: { from: l.from, to: l.to, insert: l.raw }, selection: { anchor: l.caret }, annotations: exact.of(true), userEvent: "delete.backward", scrollIntoView: true });
  return true;
};
/** Tab in an empty item starts a list inside the list. */
const indent: Command = (view) => {
  const { state } = view, l = state.doc.lineAt(state.selection.main.head), m = /^([ \t]*)\\item\s*$/.exec(l.text);
  if (!m || !hasItemAbove(state, l.number)) return false;
  const env = [...state.sliceDoc(0, l.from).matchAll(/\\(begin|end)\{(itemize|enumerate)\}/g)].reduce<string[]>((o, x) => (x[1] === "begin" ? [...o, x[2]] : o.slice(0, -1)), []).at(-1) ?? "itemize";
  write(view, { from: l.from, to: l.to, ...nested(m[1], env), shape: true }, "");
  return true;
};

/** `mention` opens the @ search; it is false where @ is only a character. */
export function typing(mention: () => boolean) {
  return [last, EditorView.domEventHandlers({
    beforeinput(e, view) {
      if (e.inputType !== "insertText" || !e.data || e.isComposing || view.composing) return false;
      if (e.data.length > 1) {
        // Dictation and autocorrect put in several words at once.
        const safe = inWords(view.state, view.state.selection.main.from) ? pasted(e.data, view.state) : null;
        if (safe === null) return false;
        e.preventDefault();
        view.dispatch(view.state.update(view.state.replaceSelection(safe), { userEvent: "input.type", scrollIntoView: true }));
        return true;
      }
      if (e.data === "@" && mention()) { e.preventDefault(); return true; }
      const t = typed(view.state, e.data);
      if (!t) return false;
      e.preventDefault();
      if (t.maths !== undefined) startMaths(view, t.maths, t.from, t.to); else write(view, t, e.data);
      return true;
    },
    paste(e, view) {
      const text = e.clipboardData?.getData("text/plain"), { from } = view.state.selection.main;
      if (!text || !inWords(view.state, from)) return false;
      const safe = pasted(text.replace(/\r\n?/g, "\n"), view.state);
      if (safe === null) return false;
      e.preventDefault();
      view.dispatch(view.state.update(view.state.replaceSelection(safe.replace(new RegExp(MARKS.source, "g"), "")), { userEvent: "input.paste", scrollIntoView: true }));
      return true;
    },
  }), Prec.highest(keymap.of([{ key: "Backspace", run: takeBack }, { key: "Tab", run: indent }]))];
}
