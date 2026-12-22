import { expect, it } from "vitest";
import { parse } from "../src/parse";
import { edits, search, swap, type Ask } from "../src/search";
import { seen } from "../src/seen";

const paper = (body: string, tail = "") => `\\documentclass{article}\n\\title{A Model of Skill}\n\\author{Ann Smith}\n\\begin{document}\n${body}\n\\end{document}\n${tail}`;
const q = (find: string, more: Partial<Ask> = {}): Ask => ({ find, case: false, whole: false, code: false, ...more });
const look = (s: string, a: Ask) => { const d = parse(s); return search(s, d, seen(s, d), a); };
const change = (s: string, a: Ask, to: string) => { let out = s; for (const c of look(s, a).flatMap((h) => edits(h, a, to)).sort((x, y) => y.from - x.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to); return out; };

it("finds the words you see, whatever is written between them", () => {
  const s = paper("The \\emph{skill} decay\nis na\\\"ive, 50\\% of it---and ``quoted'' $skill$ \\cite{skill}. % skill\n\n\\section{Skill again}\nMore\\label{skill}.");
  expect(look(s, q("the skill decay is naïve")).map((h) => s.slice(h.from, h.to))).toEqual(["The \\emph{skill} decay\nis na\\\"ive"]);
  expect(look(s, q("50% of"))).toHaveLength(1);
  expect(look(s, q('"quoted"'))).toHaveLength(1);
  // Not the formula, the citation, the label or the comment.
  expect(look(s, q("skill"))).toHaveLength(2);
  expect(look(s, q("skill", { code: true })).length).toBeGreaterThan(5);
  expect(look(s, q("Skill", { case: true }))).toHaveLength(1);
  expect(look(s, q("ski", { whole: true }))).toHaveLength(0);
});
it("looks inside captions, footnotes, tables, the title and the references", () => {
  const s = paper("\\maketitle\nText.\\footnote{A zebra note.}\n\n\\begin{table}\n\\caption{Every zebra}\n\\begin{tabular}{lr}\n\\toprule\nZebra & 1 \\\\\n\\multicolumn{2}{c}{a zebra, merged} \\\\\n\\end{tabular}\n\\end{table}\n\n\\begin{figure}\n\\includegraphics{zebra}\n\\caption[zebra]{One zebra.}\n\\end{figure}\n\nSee \\cite{k}.\n\\bibliography{r}", "\ue002r.bib\n@article{k, title={The {Zebra} Paper}, author={Zebra, Jo}, year={2020}}\n\ue003");
  expect(look(s, q("zebra")).map((h) => h.where)).toEqual(["note", "caption", "table", "table", "caption", "ref", "ref"]);
  expect(look(s, q("model of")).map((h) => h.where)).toEqual(["title"]);
  expect(change(s, q("zebra paper"), "Horse Paper")).toContain("title={The {Horse Paper}}");
});
it("replaces without breaking commands", () => {
  const s = paper("A \\emph{big} dog. Big dogs, 5\\% off.");
  expect(change(s, q("big dog"), "cat")).toContain("A \\emph{cat}. Cats, 5\\% off.");
  expect(change(s, q("5% off"), "R&D_1")).toContain("R\\&D\\_1.");
  expect(change(s, q("dog"), "")).toContain("A \\emph{big} . Big s,");
  expect(change(s, q("\\emph", { code: true }), "\\textbf")).toContain("\\textbf{big}");
});
it("keeps a capital, unless capitals were asked about", () => {
  const [h] = look(paper("Colour here."), q("colour"));
  expect(swap(h, q("colour"), "color")).toBe("Color");
  expect(swap(h, q("Colour", { case: true }), "color")).toBe("color");
});
it("never touches the marks between files", () => {
  const s = paper("One.\n\\input{word}\ue000word.tex\nA word here.\n\ue001\nLast word.");
  expect(look(s, q("word"))).toHaveLength(2);
  expect(look(s, q("word", { code: true })).map((h) => h.before)).toEqual(["\\input{", "A ", "Last "]);
});
it("every letter comes from where it says", () => {
  const s = paper("Plain words \\textbf{and bold}, with a\nline break.\n\n\\begin{itemize}\n\\item First point\n\\item Second\n\\end{itemize}\n\n\\section{Heading}\nEnd.");
  for (const x of seen(s, parse(s))) { expect(x.at.length).toBe(x.text.length); for (let i = 0; i < x.text.length; i++) if (/[a-z]/i.test(x.text[i])) expect(s.slice(x.at[i], x.to[i])).toBe(x.text[i]); }
});
it("is quick on a long paper", () => {
  const s = paper(Array.from({ length: 1500 }, (_, i) => `Paragraph ${i} has \\emph{some words} in it, and a note\\footnote{Note ${i}.} too.`).join("\n\n")), d = parse(s), t = performance.now();
  expect(search(s, d, seen(s, d), q("some words in"))).toHaveLength(1500);
  expect(performance.now() - t).toBeLessThan(1500);
});
