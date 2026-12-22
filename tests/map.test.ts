import { expect, it } from "vitest";
import { countWords, survey, wordCount } from "../src/survey";
import { parse } from "../src/parse";
import { assemble } from "../src/project";

it("finds what is in each file and how the files refer to each other", async () => {
  const files: Record<string, string> = {
    "a.tex": "\\section{One}\\label{s:one}\nThree words here, see \\ref{s:two} and \\cite{k}.\n\\input{deep}\n",
    "deep.tex": "\\subsection{Deep}\nBack to \\ref{s:one}. % \\ref{s:two}\n", "b.tex": "\\section{Two}\\label{s:two}\nSelf \\ref{s:two}, \\cref{s:one,s:none}.\n", "r.bib": "@book{k, title={T}, year={1999}}\n",
  };
  const main = "\\documentclass{article}\n\\begin{document}\nHello.\n\\input{a}\n\\input{b}\n\\input{lost}\n\\bibliography{r}\n\\end{document}\n";
  const read = async (p: string) => (files[p] ? new TextEncoder().encode(files[p]) : null), p = await assemble("main.tex", new TextEncoder().encode(main), { read });
  const { sheets, threads, cites } = survey(p.doc, parse(p.doc), "main.tex", p.missing);
  expect(sheets.map((s) => [s.path, s.kind, s.depth, s.title])).toEqual([["main.tex", "tex", 0, ""], ["a.tex", "tex", 0, "One"], ["deep.tex", "tex", 1, "Deep"], ["b.tex", "tex", 0, "Two"], ["r.bib", "bib", 0, "References"], ["lost.tex", "missing", 0, "Not found"]]);
  expect(threads.map((t) => `${t.a}>${t.b}`)).toEqual(["1>3", "2>1", "3>1"]);
  expect(cites.map((c) => c.sheet)).toEqual([1]);
  expect(sheets[4].works).toBe(1);
});
it("counts the abstract, the references and a section apart", () => {
  const t = "\\documentclass{article}\n\\begin{document}\n\\begin{abstract}\nOne two three.\n\\end{abstract}\n\\section{Four}\nFive six.\n\\subsection{Seven}\nEight.\n\\section{Nine}\nTen.\n\\begin{thebibliography}{9}\n\\bibitem{k} Eleven twelve.\n\\end{thebibliography}\n\\end{document}\n", d = parse(t);
  expect(countWords(t, d, 1, "")).toMatchObject({ abstract: 3, body: 7, section: 5 });
  expect(countWords(t, d, 3, "").section).toBe(2);
  expect(countWords(t, d, 0, "").refs).toBeGreaterThan(1);
});
it("counts words, not commands", () => expect(wordCount("\\emph{Two words} \\cite{abc} % not these\n\\begin{itemize}\\item human-made\\end{itemize}")).toBe(3));
