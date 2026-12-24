import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { withoutNotes } from "../src/bundle";
import { extensions, notesIn } from "../src/editor";
import { flagsIn, longFor, weight } from "../src/flags";
import { acceptEdit, addNote, changeNote, quieten, readNotes, rejectEdit, removeNote, wordsAt } from "../src/notes";
import { parse } from "../src/parse";
import type { Change } from "../src/plot";
import { checks, names } from "../src/ready";
import { seen } from "../src/seen";
import { survey } from "../src/survey";

const wrap = (s: string, setup = "") => `\\documentclass{article}\n${setup}\\begin{document}\n\n${s}\n\nAfter.\n\\end{document}\n`;
const apply = (s: string, c: Change[]) => { let out = "", p = 0; for (const x of [...c].sort((a, b) => a.from - b.from)) { expect(x.from).toBeGreaterThanOrEqual(p); out += s.slice(p, x.from) + x.insert; p = x.to; } return out + s.slice(p); };
const body = (s: string) => s.slice(s.indexOf("{document}\n\n") + 12, s.indexOf("\n\nAfter."));
const notes = (s: string) => readNotes(s, parse(s));
const at = (s: string, w: string) => ({ from: s.indexOf(w), to: s.indexOf(w) + w.length });
/** What LaTeX would set: comments gone with their line ends, spaces run together. */
const prints = (s: string) => s.replace(/^[ \t]*%[^\n]*\n/gm, "").replace(/(?<!\\)%[^\n]*\n[ \t]*/g, "").replace(/\n[ \t]*\n\s*/g, "¶").replace(/\s+/g, " ");

it("reads tasks, their words, replies and state", () => {
  const s = wrap("The period is nearly\nconstant for small swings.\n% TODO(Ana) [x] [source]: Who said so?\n%   | nearly constant\n%   >(Ben) Huygens.\n%   > Agreed.\n% NOTE: plain"), [n, m] = notes(s);
  expect(n).toMatchObject({ kind: "todo", by: "Ana", done: true, tag: "source", label: "Find a source", text: "Who said so?", quote: "nearly constant", replies: [{ by: "Ben", text: "Huygens." }, { by: "", text: "Agreed." }] });
  expect(s.slice(n.on!.from, n.on!.to)).toBe("nearly\nconstant");
  expect(m).toMatchObject({ kind: "note", text: "plain", quote: null });
});
it("reads what other people and tools write", () => {
  const s = wrap("One \\todo[author=Ben]{Check this {value}}. Two \\replaced{new}{old} and \\added{more} and \\deleted{less}. \\jane{Is this so?}\n%TODO find it\n% FIXME: broken\n% todo: small\n% TODOS are not\n% Note that this is code\n\\begin{verbatim}\n\\todo{not this}\n\\end{verbatim}", "\\newcommand{\\jane}[1]{\\textcolor{red}{[Jane: #1]}}\n\\newcommand{\\key}[1]{\\textcolor{red}{#1}}\n"), all = notes(s);
  expect(all.map((n) => [n.kind, n.by, n.text, n.quote, n.now])).toEqual([["todo", "Ben", "Check this {value}", null, null], ["edit", "", "", "old", "new"], ["edit", "", "", "", "more"], ["edit", "", "", "less", ""], ["todo", "Jane", "Is this so?", null, null], ["todo", "", "find it", null, null], ["todo", "", "broken", null, null], ["todo", "", "small", null, null]]);
  expect(body(apply(s, acceptEdit(s, all[1])!))).toContain("Two new and");
  expect(body(apply(s, rejectEdit(s, all[1])))).toContain("Two old and");
  expect(body(apply(s, rejectEdit(s, all[2])))).toContain("and and");
  expect(body(apply(s, acceptEdit(s, all[3])!))).toContain("\\added{more} and. ");
  const quiet = apply(s, quieten(s, parse(s), all[4]));
  expect(quiet).not.toContain("\\jane{Is"); expect(quiet).toContain("% TODO(Jane): Is this so?");
});
it("finds tasks inside figures", () => {
  const s = wrap("\\begin{figure}\n% TODO: redraw\n\\caption{A}\n\\end{figure}");
  expect(notes(s)).toMatchObject([{ inside: true, text: "redraw" }]);
});
it("adds a task under its paragraph, and prints the same", () => {
  const s = wrap("One line here\nand another line.\n\n\\begin{itemize}\n  \\item first point\n  \\item second\n\\end{itemize}"), d = parse(s);
  const a = apply(s, [addNote(s, d, s.indexOf("line here"), { kind: "todo", tag: "check", text: "Is it?\nReally", on: at(s, "line here") }).change]);
  expect(body(a)).toContain("One line here\nand another line.\n% TODO [check]: Is it? Really\n%   | line here\n\n");
  expect(prints(a)).toBe(prints(s));
  const b = apply(s, [addNote(s, d, s.indexOf("point"), { kind: "todo", text: "x", on: at(s, "point") }).change]);
  expect(b).toContain("first point\n% TODO: x\n%   | point\n  \\item second");
  const [n] = notes(a);
  expect(apply(a, [removeNote(a, n)])).toBe(s);
});
it("tells apart words that come up twice", () => {
  const s = wrap("The swing of the clock and the swing of the bell."), k = s.indexOf("swing"), a = apply(s, [addNote(s, parse(s), k, { kind: "edit", text: "", on: { from: k, to: k + 5 }, now: "motion" }).change]), [n] = notes(a);
  expect(n.on!.from).toBeLessThan(s.indexOf("clock"));
  expect(body(apply(a, acceptEdit(a, n)!))).toBe("The motion of the clock and the swing of the bell.");
  expect(apply(a, rejectEdit(a, n))).toBe(s);
});
it("accepts an edit without rebreaking the lines", () => {
  const s = wrap("We did this in order\nto see \\emph{how} it\nmoves, at 5\\% of $x_1$."), on = at(s, "in order\nto see \\emph{how} it\nmoves"), a = apply(s, [addNote(s, parse(s), on.from, { kind: "edit", text: "Shorter", on, now: "to see \\emph{how} it\nturns" }).change]), [n] = notes(a);
  expect(a).toContain("% EDIT: Shorter\n%   - in order to see \\emph{how} it moves\n%   + to see \\emph{how} it turns");
  expect(prints(a)).toBe(prints(s));
  expect(body(apply(a, acceptEdit(a, n)!)).replace(/ +/g, " ")).toBe("We did this to see \\emph{how} it\nturns, at 5\\% of $x_1$.");
  const cut = apply(s, [addNote(s, parse(s), on.from, { kind: "edit", text: "", on: at(s, "at 5\\% of $x_1$"), now: "" }).change]);
  expect(body(apply(cut, acceptEdit(cut, notes(cut)[0])!))).toMatch(/moves,\.$/);
  // Once the words have changed, there is nothing safe to put in.
  const gone = a.replace("moves, at", "goes, at");
  expect(acceptEdit(gone, notes(gone)[0])).toBeNull();
});
it("ticks, retags, rewords and replies", () => {
  const s = wrap("Words.\n% TODO: old text\n%   | Words"), [n] = notes(s);
  expect(body(apply(s, changeNote(s, n, { done: true, tag: "ask" })))).toBe("Words.\n% TODO [x] [ask]: old text\n%   | Words");
  expect(body(apply(s, changeNote(s, n, { text: "new", reply: { by: "", text: "ok" } })))).toBe("Words.\n% TODO: new\n%   | Words\n%   > ok");
  const t = wrap("Words.\n%TODO find it"), done = apply(t, changeNote(t, notes(t)[0], { done: true }));
  expect(notes(done)[0]).toMatchObject({ done: true, text: "find it" });
  expect(apply(done, changeNote(done, notes(done)[0], { done: false }))).toContain("%TODO: find it");
});
it("takes whole commands, and the sentence under the cursor", () => {
  const s = wrap("First one, by Smith et al. in 1999. Now \\emph{see this} here. Last."), d = parse(s), say = (a: number, b: number) => { const w = wordsAt(s, d, a, b); return w && s.slice(w.from, w.to); };
  expect(say(s.indexOf("this}"), s.indexOf("here") + 4)).toBe("\\emph{see this} here");
  expect(say(s.indexOf("see"), s.indexOf("see") + 3)).toBe("see");
  expect(say(s.indexOf("irst"), s.indexOf("by") + 1)).toBe("First one, by");
  expect(say(s.indexOf("here"), s.indexOf("here"))).toBe("Now \\emph{see this} here.");
  expect(say(s.indexOf("Smith"), s.indexOf("Smith"))).toBe("First one, by Smith et al. in 1999.");
  expect(say(s.indexOf("Last") + 5, s.indexOf("Last") + 5)).toBe("Last.");
});
it("leaves every task out of what is sent", () => {
  const s = wrap("Words here.\n% TODO [check]: a\n%   | Words\n%   > b\nMore words. % NOTE: c\nEnd."), out = withoutNotes(s, notes(s));
  expect(body(out)).toBe("Words here.\nMore words. %\nEnd.");
});
it("never lets typing or Enter fall into the lines hidden under a task", () => {
  const s = wrap("The old words.\n% EDIT: why\n%   - old\n%   + new\n\nNext."), end = s.indexOf("+ new") + 5, make = (x: number) => EditorState.create({ doc: s, selection: { anchor: x }, extensions: extensions() });
  const st = make(end), typed = st.update(st.replaceSelection("Hi"), { userEvent: "input.type" }).state.doc.toString();
  expect(typed).toContain("The old words.Hi\n% EDIT: why\n%   - old\n%   + new\n\nNext.");
  const t = s.replace("% EDIT: why\n%   - old\n%   + new", "% TODO: why\n%   | old"), u = EditorState.create({ doc: t, selection: { anchor: t.indexOf("| old") + 5 }, extensions: extensions() });
  expect(u.update(u.replaceSelection("a\nb"), { userEvent: "input.paste" }).state.doc.toString()).toContain("The old words.a\nb\n% TODO: why\n%   | old\n\nNext.");
  expect(notesIn(st)).toHaveLength(1);
});

const flags = (s: string, setup = "") => { const t = wrap(s, setup), d = parse(t); return flagsIn(t, d, seen(t, d)).map((f) => [f.rule, f.words, f.fix]); };
it("flags what is nearly certainly wrong", () => {
  expect(flags("We saw the the bell.")).toEqual([["twice", "the the", "the"]]);
  expect(flags("In order to see it, the value is XX and [citation needed].")).toEqual([["gap", "XX", undefined], ["gap", "[citation needed]", undefined], ["wordy", "In order to", "To"]]);
  expect(flags("Previous studies have shown this effect.")).toEqual([["source", "Previous studies have", undefined]]);
  expect(flags("The dataset is non-linear. A nonlinear model. Another nonlinear one.")).toEqual([["mixed", "non-linear", "nonlinear"]]);
  expect(flags("The SDT model. An SDT test.")).toEqual([["short", "SDT", undefined]]);
  expect(flags(`${"red blue ".repeat(23)}end.`)).toHaveLength(1);
});
it("keeps quiet about what is fine", () => {
  expect(flags("I know that that is so. Duran Duran played. Previous studies have shown this \\citep{a}. Our previous work has shown more.")).toEqual([]);
  expect(flags("Signal detection theory (SDT) helps. SDT is old. The UK and the UK. Part III and III.")).toEqual([]);
  expect(flags("\\begin{abstract}\nPrevious studies have shown this.\n\\end{abstract}")).toEqual([]);
  expect(flags("$x$ $x$ and \\texttt{TODO} e.g. Smith. A well-known, long-term plan. In the long term we wait.")).toEqual([]);
});
it("finds sentences that were never finished, and openings with no one in them", () => {
  const said = (s: string) => flags(s).map((f) => f[0]);
  expect(said("Although the effect was small.")).toEqual(["loose"]);
  expect(said("It moved. Which was a surprise to us.")).toEqual(["loose"]);
  expect(said("We then looked closely at the.")).toEqual(["loose"]);
  expect(said("This paragraph stops here with no mark at all")).toEqual(["loose"]);
  expect(said("Using a survey, the results show a change.")).toEqual(["dangling"]);
  // Complete sentences, headings of lists, and words before an equation.
  expect(said("Although it was small, we saw it. Because it rained we stayed inside. Which of them matters is unclear. Using a survey, we found a change.")).toEqual([]);
  expect(said("The period of the swing is then given by\n\\[x\\]")).toEqual([]);
  expect(said("\\begin{itemize}\n\\item One thing with no full stop at the end\n\\end{itemize}")).toEqual([]);
});
it("judges a long sentence by the others in the paper", () => {
  expect(longFor([50, 60])).toBe(45);
  expect(longFor(Array.from({ length: 40 }, (_, i) => 10 + (i % 5)))).toBe(35);
  expect(longFor(Array.from({ length: 40 }, (_, i) => 20 + (i % 25)))).toBeGreaterThan(45);
  expect(weight("one two (three four) five")).toBe(3);
  expect(weight("one two three four; five six")).toBe(5);
});
it("keeps comments out of the author's name", () => {
  const s = wrap("Words.", "\\title{T}\\author{% Ana\nAna Reyes % first\n}\n");
  expect(names(s, parse(s))[0].say).toBe("The title page names Ana Reyes");
});
it("puts a task beside its paragraph and folds its lines away", () => {
  const s = wrap("One.\n\nTwo starts\nhere.\n% TODO: a\n%   > b\n\n\\section{S}\n% AIM: c"), [a, aim] = notes(s);
  expect(a.host).toBe(s.indexOf("Two starts")); expect(s.slice(a.fold!, a.to)).toBe("\n% TODO: a\n%   > b");
  expect(aim.host).toBeNull();
});
it("lists a missing label once", () => {
  const s = wrap("See \\ref{fig:none}."), d = parse(s), miss = (key: string) => ({ kind: "stop" as const, say: `Nothing is labelled “${key}”.`, miss: "label" as const, key, raw: "" });
  const pdf = (keys: string[]) => checks({ text: s, doc: d, notes: [], flags: [], issues: survey(s, d, "main.tex", []).issues, rules: { limit: 0, blind: false }, words: 2, slips: 0, problems: keys.map(miss), press: true, pictures: [], missing: [] }).find((c) => c.name === "PDF");
  expect(pdf(["fig:none"])?.state).toBe("ok");
  expect(pdf(["fig:none", "fig:other"])).toMatchObject({ state: "fix", say: "1 problem" });
});
it("gathers what is left before submitting", () => {
  const s = wrap("Our previous work was good.\n% TODO: finish\n\n\\todo{shown}\n\nSee \\ref{fig:none}.\n\n\\section*{Acknowledgements}\nThanks.", "\\title{T}\\author{Ana Reyes}\n"), d = parse(s);
  const run = (limit: number, blind: boolean) => new Map(checks({ text: s, doc: d, notes: readNotes(s, d), flags: flagsIn("", parse(""), []), issues: survey(s, d, "main.tex", []).issues, rules: { limit, blind }, words: 120, slips: 0, problems: null, press: false, pictures: ["a.png"], missing: [] }).map((c) => [c.name, c]));
  const c = run(100, true);
  expect(c.get("Tasks")).toMatchObject({ state: "look", say: "1 task not done" });
  expect(c.get("Comments that print")?.state).toBe("fix");
  expect(c.get("Citations and cross-references")?.state).toBe("fix");
  expect(c.get("Length")?.say).toBe("20 words over the limit");
  expect(c.get("Pictures")?.say).toContain("1 picture in the folder not used");
  expect(c.get("Blind review")?.points).toHaveLength(3);
  expect(run(0, false).has("Length")).toBe(false);
});
