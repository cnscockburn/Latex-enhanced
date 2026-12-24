import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { itemLabel, itemSpan, readCite, waysOf, writeCite } from "../src/citeform";
import { extensions } from "../src/editor";
import { modeOf, setMode, type Mode } from "../src/mode";
import { narrow } from "../src/notes";
import { parse } from "../src/parse";
import { compare } from "../src/diff";
import { caption, changesIn, close, plainly, saidBy } from "../src/passage";

const PAPER = "\\documentclass{article}\n\\begin{document}\nThe period is constant for small swings.\n\\end{document}\n";
it("reads a citation and writes it back the same", () => {
  for (const s of ["\\cite{a}", "\\citep[p.~12]{a,b}", "\\citep[see][p. 12]{a}", "\\textcite*{a}"]) { const c = readCite(s); if (c) expect(writeCite(c)).toBe(s); }
  expect(readCite("\\citep[see][p. 12]{a}")).toMatchObject({ cmd: "citep", pre: "see", post: "p. 12", keys: "a" });
  expect(readCite("\\citep[p. 12]{a}")).toMatchObject({ pre: "", post: "p. 12" });
  expect(readCite("not a citation")).toBeNull();
});
it("offers the two ways a citation can read, when there are two", () => {
  expect(waysOf(readCite("\\citep{a}")!, { numeric: false, textual: true })).toEqual(["citep", "citet"]);
  expect(waysOf(readCite("\\textcite{a}")!, { numeric: false, textual: true })).toEqual(["parencite", "textcite"]);
});
it("finds the words, name and year of a typed reference", () => {
  const s = "\\bibitem[Huygens(1673)]{h}\nC. Huygens. 1673.\n", w = itemSpan(s)!, l = itemLabel(s)!;
  expect(s.slice(w.from, w.to)).toBe("C. Huygens. 1673.");
  expect([s.slice(l.who.from, l.who.to), s.slice(l.year.from, l.year.to)]).toEqual(["Huygens", "1673"]);
  expect(itemLabel("\\bibitem{h} C. Huygens.")).toBeNull();
});
it("suggests only the words that differ", () => {
  const from = PAPER.indexOf("The period"), on = { from, to: from + 40 }, d = parse(PAPER), was = PAPER.slice(on.from, on.to), n = narrow(PAPER, d, on, was.replace("constant", "nearly constant"));
  expect(n.on.from).toBeGreaterThanOrEqual(on.from);
  expect([PAPER.slice(n.on.from, n.on.to), n.now]).toEqual(["is", "is nearly"]);
  expect(PAPER.slice(on.from, n.on.from) + n.now + PAPER.slice(n.on.to, on.to)).toBe(was.replace("constant", "nearly constant"));
});
it("changes the words of the paper only in Edit", () => {
  const typed = (m: Mode, userEvent?: string) => { let s = EditorState.create({ doc: PAPER, extensions: extensions() }); s = s.update({ effects: setMode.of(m) }).state; expect(modeOf(s)).toBe(m); return s.update({ changes: { from: PAPER.indexOf("period"), insert: "x" }, userEvent }).state.doc.toString() !== PAPER; };
  for (const e of ["input.type", "input.paste", "delete.backward", "move.drop"]) expect([e, typed("edit", e), typed("review", e), typed("view", e)]).toEqual([e, true, false, false]);
  expect(typed("review")).toBe(true);
});
it("leaves out what wraps a changed passage", () => {
  const text = (t: string, s: -1 | 0 | 1 = 0) => plainly([{ t, s }]).map((x) => x.t).join("");
  expect(text("\\begin{document}\n\\maketitle\nWords.")).toBe("\nWords.");
  expect(text("One.\n% a comment\nTwo.")).toBe("One.\nTwo.");
  expect(text("\\begin{itemize}\n  \\item One\n  \\item Two\n\\end{itemize}")).toBe("\u0001One\u0001Two\n");
  expect(text("\\begin{equation}x\\end{equation}")).toBe("\\begin{equation}x\\end{equation}");
  expect(text("% kept", 1)).toBe("% kept");
});
it("names tasks, edits and notes that came or went", () => {
  expect(saidBy("% TODO(Ana) [source]: Who said so?\n%   | nearly\n% EDIT: Shorter\n%   - very old\n%   + old\n% just this\n")).toEqual([{ name: "Task", text: "Who said so?" }, { name: "Suggested edit", text: "Shorter", was: "very old", now: "old" }, { name: "Comment", text: "just this" }]);
});
it("shows only the paragraph a change is in, and a caption by itself", () => {
  const text = (l: { t: string }[]) => l.map((x) => x.t).join("|");
  expect(text(close([{ t: "\\usepackage{x}\n\\begin{document}\nOne ", s: 0 }, { t: "new", s: 1 }, { t: " two.\n\nNext one.", s: 0 }]))).toBe("One |new| two.");
  expect(text(close([{ t: "Before.\n\nOne ", s: 0 }, { t: "new", s: 1 }]))).toBe("One |new");
  const t = (c: string, w = 8) => `\\begin{table}\n  \\caption{${c}}\n  \\begin{tabular}{lr}\n  One & ${w}\n  \\end{tabular}\n\\end{table}`, of = (a: string, b: string) => caption(compare(a, b)[0].pieces);
  expect(of(t("Words kept by group"), t("Words lost by group"))?.map((x) => [x.t.trim(), x.s])).toEqual([["Words", 0], ["kept", -1], ["lost", 1], ["by group", 0]]);
  expect(of(t("Words kept"), t("Words lost", 9))).toBeNull();
});
it("compares references one by one", () => {
  const a = "@article{a,\n  title = {One},\n  year = {2020}\n}\n", b = "@article{a,\n  title = {One},\n  year = {2020},\n  doi = {10.1/x}\n}\n\n@book{b,\n  title = {Two}\n}\n";
  expect(changesIn("refs.bib", a, b).map((p) => [p.at, p.pieces.map((x) => x.s)])).toEqual([[0, [-1, 1]], [b.indexOf("@book"), [1]]]);
  expect(changesIn("refs.bib", b, a).map((p) => p.pieces.map((x) => x.s))).toEqual([[-1], [-1, 1]]);
  expect(changesIn("refs.bib", a, `\n${a}`)).toEqual([]);
  expect(changesIn("refs.bib", a, `% mine\n${a}`)).toHaveLength(1);
});
