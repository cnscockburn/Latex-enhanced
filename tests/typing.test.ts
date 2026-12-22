import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { extensions, model } from "../src/editor";
import { pasted, spec, typed } from "../src/typing";

const wrap = (s: string) => `\\documentclass{article}\n\\begin{document}\n\nBefore.\n\n${s}\n\nAfter.\n\\end{document}\n`;
/** Types into “¦” one letter at a time and gives back the paragraph, with ¦ where the cursor ends. `[$seed]` is the maths box opening. */
function type(start: string, keys: string): string {
  const src = wrap(start), at = src.indexOf("¦");
  let s = EditorState.create({ doc: src.replace("¦", ""), selection: { anchor: at }, extensions: extensions() });
  for (const c of keys) {
    const t = typed(s, c);
    if (t?.maths !== undefined) s = s.update({ changes: { from: t.from, to: t.to, insert: `[$${t.maths}]` }, selection: { anchor: t.from + t.maths.length + 3 } }).state;
    else if (t) s = s.update(spec(t)).state;
    else s = s.update(s.replaceSelection(c), { userEvent: "input.type" }).state;
  }
  const h = s.selection.main.head, all = `${s.sliceDoc(0, h)}¦${s.sliceDoc(h)}`;
  return all.slice(all.indexOf("Before.") + 9, all.indexOf("\n\nAfter."));
}
it("keeps ordinary characters ordinary", () => {
  expect(type("We saw ¦", "5% of R&D, item #2")).toBe("We saw 5\\% of R\\&D, item \\#2¦");
  expect(type("¦", "file_name and p < 0.05 or a|b")).toBe("file\\_name and p $<$ 0.05 or a\\textbar{}b¦");
  expect(type("¦", "a >= b -> c wait... ok")).toBe("a $\\geq$ b $\\to$ c wait\\ldots{} ok¦");
  expect(type("¦", "~20 of them, see p.~3")).toBe("$\\sim$20 of them, see p.~3¦");
});
it("curls quotes, and leaves apostrophes", () => {
  expect(type("¦", `He said "it's 'odd'" ("yes")`)).toBe("He said ``it's `odd'\\,'' (``yes'')¦");
  expect(type("“Old” style ¦", `"new"`)).toBe("“Old” style “new”¦");
  expect(type("\\emph{¦}", `"a"`)).toBe("\\emph{``a''¦}");
});
it("leaves LaTeX alone", () => {
  expect(type("¦", "\\% \\& \\label{a_b} \\cite{x_1}")).toBe("\\% \\& \\label{a_b} \\cite{x_1}¦");
  expect(type("$a¦b$", "_^&")).toBe("$a_^&¦b$");
  expect(type("\\begin{tabular}{ll}\na ¦", "& b_1")).toBe("\\begin{tabular}{ll}\na & b_1¦");
  expect(type("\\url{http://x.org/¦}", "a_b%20#c")).toBe("\\url{http://x.org/a_b%20#c¦}");
  expect(type("\\includegraphics[width=¦", '"a_b"')).toBe('\\includegraphics[width="a_b"¦');
  expect(type("Text % a note ¦", '5% & "x"')).toBe('Text % a note 5% & "x"¦');
  expect(type("\\begin{verbatim}\n¦\n\\end{verbatim}", 'a_b & "c"')).toBe('\\begin{verbatim}\na_b & "c"¦\n\\end{verbatim}');
});
it("makes headings, lists and quotations", () => {
  expect(type("¦", "# One & two")).toBe("\\section{One \\& two¦}");
  expect(type("¦", "### Deep")).toBe("\\subsubsection{Deep¦}");
  expect(type("¦Existing words", "## ")).toBe("\\subsection{¦Existing words}");
  expect(type("¦", "#1 choice")).toBe("\\#1 choice¦");
  expect(type("Mid ¦", "# x")).toBe("Mid \\# x¦");
  expect(type("¦", "- one")).toBe("\\begin{itemize}\n  \\item one¦\n\\end{itemize}");
  expect(type("¦", "1. one")).toBe("\\begin{enumerate}\n  \\item one¦\n\\end{enumerate}");
  expect(type("¦", "> said")).toBe("\\begin{quote}\nsaid¦\n\\end{quote}");
  expect(type("Line one\n-¦", " not a list")).toBe("Line one\n- not a list¦");
  expect(type("\\begin{itemize}\n  \\item a\n  \\item ¦\n\\end{itemize}", "- b")).toBe("\\begin{itemize}\n  \\item a\n  \\begin{itemize}\n    \\item b¦\n  \\end{itemize}\n\\end{itemize}");
});
it("styles words as they are closed", () => {
  expect(type("¦", "**bold** and *slant* and `code`.")).toBe("\\textbf{bold} and \\emph{slant} and \\texttt{code}.¦");
  expect(type("¦", "3 * 4 * 5, p* and q*")).toBe("3 * 4 * 5, p* and q*¦");
});
it("opens the maths box for maths, not for money or file names", () => {
  expect(type("¦", "so $")).toBe("so [$]¦");
  expect(type("¦", "when x_")).toBe("when [$x_]¦");
  expect(type("¦", "about 10^")).toBe("about [$10^]¦");
  expect(type("¦", "US$5")).toBe("US\\$5¦");
});
it("lets two percent signs start a note", () => {
  expect(type("Text¦", "%% 5% check")).toBe("Text% NOTE: 5% check¦");
  expect(type("¦", "%%check")).toBe("% NOTE: check¦");
});
it("never joins the paper onto a note", () => {
  const src = wrap("% NOTE: private\nPublic"), at = src.indexOf("Public"), s = EditorState.create({ doc: src, extensions: extensions() });
  expect(s.update({ changes: { from: at - 1, to: at }, userEvent: "delete.backward" }).state.doc.toString()).toBe(src);
  const cut = s.update({ changes: { from: src.indexOf("Before"), to: src.indexOf("vate") }, userEvent: "delete.selection" }).state.doc.toString();
  expect(cut).toContain("% NOTE: vate\nPublic");
});
it("makes pasted words safe, and leaves pasted LaTeX", () => {
  expect(pasted('R&D rose 5% ("a_b")')).toBe("R\\&D rose 5\\% (``a\\_b'')");
  expect(pasted("costs $5 and $6")).toBe("costs \\$5 and \\$6");
  for (const t of ["\\emph{x} 5\\%", "let $x_1$ be", "% a comment", "@article{k,\n}", "Plain words."]) expect(pasted(t)).toBeNull();
  expect(EditorState.create({ doc: "x", extensions: [model] }).doc.length).toBe(1);
});
