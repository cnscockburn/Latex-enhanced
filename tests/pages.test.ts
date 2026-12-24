import { expect, it } from "vitest";
import { styles, withoutNotes, zip } from "../src/bundle";
import { assemble, carry, startOf, whereIs } from "../src/project";
import { lineAt, placeOf, readLinks } from "../src/synctex";
import { engineOf, readLog } from "../src/texlog";

const log = String.raw`This is pdfTeX, Version 3.14 (MiKTeX 25.12)
(./main.tex
LaTeX2e <2025-11-01>
(C:\Users\a b\MiKTeX\tex/latex/base\article.cls
Document Class: article 2025/01/22 v1.4n Standard LaTeX document class
(C:\Users\a b\MiKTeX\tex/latex/base\size11.clo))
No file main.aux.
./main.tex:7: Undefined control sequence.
l.7 ...he first paragraph, and it says \undefinedthing
                                                   something wrong here
The control sequence at the end of the top line

LaTeX Warning: Citation 'nobody' on page 1 undefined on input line 9.


LaTeX Warning: Reference 'nothing' on page 1 undefined on input line 9.

(./chapters/two.tex
./chapters/two.tex:7: LaTeX Error: \begin{itemize} on input line 5 ended by \end{enumerate}.

See the LaTeX manual or LaTeX Companion for explanation.
Type  H <return>  for immediate help.
 ...                                              
                                                  
l.7 \end{enumerate}
                   
Overfull \hbox (20.0pt too wide) in paragraph at lines 2--3
[]\OT1/cmr/m/n/10.95 some ( words (

)
Overfull \hbox (1.2pt too wide) in paragraph at lines 11--14
[]\OT1/cmr/m/n/10.95 x

./main.tex:11: Missing $ inserted.
<inserted text> 
                $
l.11 x_
       2 is maths
./main.tex:11: Missing $ inserted.
<inserted text> 
                $
l.11 
     
Overfull \hbox (304.7pt too wide) in paragraph at lines 11--14
[]\OT1/cmr/m/n/10.95 x

[1] )
Output written on main.pdf (1 page, 80753 bytes).`;
it("says what went wrong, and where", () => {
  expect(readLog(log, ["main.tex", "chapters/two.tex"]).map((p) => [p.kind, p.path, p.line, p.say.slice(0, 40)])).toEqual([
    ["stop", "main.tex", 7, "LaTeX doesn’t know \\undefinedthing. Chec"], ["stop", "chapters/two.tex", 7, "“itemize” is begun, but “enumerate” is e"], ["stop", "main.tex", 11, "“_” only works in maths. Put it between "],
    ["gap", "main.tex", 9, "No reference is called “nobody”"], ["gap", "main.tex", 9, "Nothing is labelled “nothing”"],
    ["look", "chapters/two.tex", 2, "A line sticks out 7 mm into the margin."], ["look", "main.tex", 11, "A line sticks out 105 mm into the margin"],
  ]);
  const need = readLog("(./main.tex\n./main.tex:2: LaTeX Error: File `nosuch.sty' not found.\n\nType X to quit or <RETURN> to proceed,\nor enter new name. (Default extension: sty)\n\nEnter file name: \n./main.tex:3: Emergency stop.\n<read *> \n         \nl.3 \\begin\n          {document}^^M\n./main.tex:3:  ==> Fatal error occurred, no output PDF file produced!\n", ["main.tex"]);
  expect(need.map((p) => [p.kind, p.pack])).toEqual([["need", "nosuch"]]);
});
it("keeps its place when the words of a line have brackets in them", () => {
  const t = "(./main.tex (./a.tex\nUnderfull \\hbox (badness 3209) in paragraph at lines 2--3\n \\T1/x/m/n/10 1) The im-ple-mented) (\n []\n\n\nLaTeX Warning: Reference `k' on page 1 undefined on input line 3.\n\n";
  expect(readLog(t, ["main.tex", "a.tex"])[0]).toMatchObject({ path: "a.tex", line: 3, miss: "label" });
  // And if it does lose it, the key says where it was.
  expect(readLog(t.replace("(./a.tex", ""), ["main.tex", "a.tex"], new Map([["main.tex", "x"], ["a.tex", "\n\nsee \\ref{k}"]]))[0].path).toBe("a.tex");
});
it("says plainly when a paper never ends", () => {
  expect(readLog("(./main.tex\n./main.tex:3: TeX capacity exceeded, sorry [main memory size=5000000].\nl.3 \\a\n", ["main.tex"])[0]).toMatchObject({ kind: "stop", line: 3, say: "Something here never ends. A command may use itself, or a file may include itself." });
});
it("chooses the program a paper is written for", () => {
  expect(["\\usepackage{amsmath}", "\\usepackage{fontspec}", "% !TEX program = lualatex\n", "% \\usepackage{fontspec}", "\\usepackage{luacode}"].map(engineOf)).toEqual(["pdflatex", "xelatex", "lualatex", "pdflatex", "lualatex"]);
});
const files: Record<string, string> = { "main.tex": "\\documentclass{article}\n\\begin{document}\nOne.\n\\input{two}\nThree.\n\\bibliography{r}\n\\end{document}\n", "two.tex": "Two a.\nTwo b.\n", "r.bib": "@a{k}\n" };
it("finds any line of any file in the joined text, and back", async () => {
  const enc = new TextEncoder(), { doc } = await assemble("main.tex", enc.encode(files["main.tex"]), { read: async (p) => (files[p] ? enc.encode(files[p]) : null) });
  for (const [p, t] of Object.entries(files)) t.trimEnd().split("\n").forEach((l, i) => { const at = startOf("main.tex", doc, p, i + 1)!; expect(doc.slice(at, at + l.length), `${p}:${i + 1}`).toBe(l); expect(whereIs("main.tex", doc, at)).toMatchObject({ path: p, line: i + 1 }); });
});
it("follows a line through edits", () => {
  expect([carry("a\nb\nc", "a\nb\nc", 3), carry("a\nb\nc", "x\na\nb\nc", 3), carry("a\nb\nc", "a\nB\nc", 2), carry("a\nb\nc\nd", "a\nd", 4), carry("a\nb\nc", "a\nb\nc\nd", 1)]).toEqual([3, 4, 2, 2, 1]);
});
it("links the page with the text", () => {
  const u = 65782, s = `SyncTeX Version:1\nInput:1:C:\\p\\.\\main.tex\nInput:2:C:\\tex\\article.cls\nOutput:pdf\nMagnification:1000\nUnit:1\nX Offset:0\nY Offset:0\nContent:\n!9\n{1\n[1,9:0,0:9,9,0\n(1,5:${100 * u},${200 * u}:${300 * u},9,0\nx1,5:${100 * u},${200 * u}\nx1,5:${300 * u},${200 * u}\n)\nx1,5:${100 * u},${214 * u}\nx1,8:${100 * u},${300 * u}\nx2,3:${100 * u},${250 * u}\n]\n}1\n{2\nx1,20:${90 * u},${90 * u}\n}2\n`;
  const l = readLinks(s, (p) => (p.endsWith("main.tex") ? "main.tex" : null));
  expect(lineAt(l, 1, 250, 196)).toEqual({ path: "main.tex", line: 5 });
  expect(lineAt(l, 1, 250, 298)?.line).toBe(8);
  expect([placeOf(l, "main.tex", 5, 0)?.y, placeOf(l, "main.tex", 5, 0.9)?.y, placeOf(l, "main.tex", 19)?.page, placeOf(l, "none.tex", 1)]).toEqual([200, 214, 2, null].map((x) => (typeof x === "number" && x > 9 ? expect.closeTo(x, 1) : x)));
});
it("packs the files to send, without private notes", async () => {
  const doc = "One.\n% NOTE: rude\nTwo. % TODO: check\nThree.\n", at = (t: string) => ({ from: doc.indexOf(t), to: doc.indexOf(t) + t.length });
  expect(withoutNotes(doc, [at("% TODO: check"), at("% NOTE: rude")])).toBe("One.\nTwo. %\nThree.\n");
  expect(styles("\\documentclass[a]{my}\n\\usepackage{x, y}\n%\\usepackage{z}\n\\bibliographystyle{b}")).toEqual(["my.cls", "x.sty", "y.sty", "b.bst"]);
  const b = await zip([["a/é.tex", new TextEncoder().encode("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")], ["b", new Uint8Array([1, 2])]]);
  expect([b[0], b[1], new DataView(b.buffer).getUint16(b.length - 12, true)]).toEqual([0x50, 0x4b, 2]);
});
