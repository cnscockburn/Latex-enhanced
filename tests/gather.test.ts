import { expect, it } from "vitest";
import { readBib } from "../src/bib";
import { asWork, readCite, twin, type Work } from "../src/crossref";
import { addRefs, asEntry, entrySource, type NewRef } from "../src/elements";
import { leads, rekey } from "../src/gather";
import { parse } from "../src/parse";
import { figure, readPics, renamed, setPics, swapped, usesOf } from "../src/pictures";
import { takeApart } from "../src/project";

const ids = (t: string) => leads(t).list.map((l) => (l.kind === "bibtex" ? l.e.key : l.id));
const apply = (t: string, c: { from: number; to: number; insert: string }[]) => [...c].sort((a, b) => b.from - a.from).reduce((s, x) => s.slice(0, x.from) + x.insert + s.slice(x.to), t);

it("finds DOIs however they are written", () => {
  expect(ids("https://doi.org/10.1016/0005-1098(83)90046-8.")).toEqual(["10.1016/0005-1098(83)90046-8"]);
  expect(ids("(see doi:10.1000/ab_c); 10.1000/XYZ, 10.1000/xyz")).toEqual(["10.1000/ab_c", "10.1000/XYZ"]);
  expect(ids("https://onlinelibrary.wiley.com/doi/full/10.1111/cogs.12345?af=R https://x.org/doi/10.1093/a/b1/full")).toEqual(["10.1111/cogs.12345", "10.1093/a/b1"]);
  expect(ids("https://link.springer.com/content/pdf/10.1007/s11-020-1.pdf")).toEqual(["10.1007/s11-020-1"]);
});
it("finds arXiv papers", () => {
  expect(ids("https://arxiv.org/abs/1706.03762v7 arXiv:2005.14165\nhttps://arxiv.org/pdf/hep-th/9901001.pdf 10.48550/arXiv.1412.6980")).toEqual(["1706.03762", "2005.14165", "hep-th/9901001", "1412.6980"]);
  expect(ids("1706.03762")).toEqual(["1706.03762"]);
});
it("knows when a paste is only references", () => {
  for (const t of ["10.1000/a", "https://doi.org/10.1000/a\n doi:10.1000/b,", "@book{k, title={T}}", '@string{j = "J"}\n@book{k, title={T}}']) expect(leads(t).only).toBe(true);
  for (const t of ["As 10.1000/a shows", "https://example.org/page", "version 1706.03762 of it", "plain"]) expect(leads(t).only).toBe(false);
});
it("renames BibTeX, and writes out abbreviations", () => {
  const src = `@string{jml = "J. Mach. Learn."}\n@article{old, title = {A}, journal = jml, year = 2020, month = jan}`, l = leads(src).list[0];
  if (l.kind !== "bibtex") throw new Error();
  expect(rekey(l.src, l.e, "new")).toBe("@article{new, title = {A}, journal = {J. Mach. Learn.}, year = 2020, month = jan}");
});
const arx: Work = readCite({ doi: "10.48550/arxiv.1706.03762", titles: [{ title: "Attention Is All You Need" }], creators: [{ name: "Vaswani, Ashish", familyName: "Vaswani", givenName: "Ashish" }], publicationYear: 2017, types: { resourceTypeGeneral: "Preprint" } });
it("writes an arXiv paper as a full entry", () => {
  expect(entrySource(arx, "v")).toBe("@misc{v,\n  author       = {Vaswani, Ashish},\n  title        = {Attention Is All You Need},\n  year         = {2017},\n  howpublished = {arXiv:1706.03762},\n  doi          = {10.48550/arXiv.1706.03762}\n}");
});
it("notices a work that is there already", () => {
  const bib = (s: string) => new Map(readBib(s).map((entry) => [entry.key, { entry }]));
  expect(twin(arx, bib("@misc{a, title={X}, eprint={1706.03762v2}}"))).toEqual({ key: "a", sure: true });
  expect(twin(arx, bib("@misc{a, title={X}, howpublished={arXiv:1706.03762}}"))?.sure).toBe(true);
  expect(twin(arx, bib("@inproceedings{b, title={Attention is all you need}, author={Ashish Vaswani and Noam Shazeer}, year={2017}}"))).toEqual({ key: "b", sure: false });
  expect(twin(arx, bib("@misc{c, title={Attention is all you need}, author={Smith, A.}}"))).toBeNull();
  expect(twin({ ...asWork(readBib("@misc{d, title={T}}")[0]), doi: "10.1/AB" }, bib("@article{e, title={Other}, doi={https://doi.org/10.1/ab}}"))).toEqual({ key: "e", sure: true });
});
const ref = (key: string): NewRef => ({ key, e: asEntry(arx, key), source: (b) => entrySource(arx, key, b) });
it("gives a paper with no references somewhere to keep them", () => {
  const t = "\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}\n";
  const filed = apply(t, addRefs(t, parse(t), [ref("a"), ref("b")], "refs.bib")), parts = takeApart("m.tex", filed);
  expect(parts.get("m.tex")).toBe(t.replace("\\end", "\n\\bibliographystyle{plain}\n\\bibliography{refs}\n\n\\end"));
  expect(readBib(parts.get("refs.bib")!).map((e) => e.key)).toEqual(["a", "b"]);
  expect([...parse(filed).bib.keys()]).toEqual(["a", "b"]);
  const own = apply(t, addRefs(t, parse(t), [ref("a")], null));
  expect(own).toContain("\\bibitem{a}\nA. Vaswani");
  expect([...parse(own).bib.keys()]).toEqual(["a"]);
  const more = apply(filed, addRefs(filed, parse(filed), [ref("c")], null));
  expect(readBib(takeApart("m.tex", more).get("refs.bib")!).map((e) => e.key)).toEqual(["a", "b", "c"]);
});

const PAPER = "\\includegraphics[width=1cm]{figures/a.pdf}\n% \\includegraphics{figures/a}\n\\includegraphics{a}\\includegraphics{figures/a-b.png} \\includegraphics*{ figures/a }";
it("renames a picture everywhere, and nothing else", () => {
  expect(usesOf(PAPER, "figures/a.png", ["figures/"])).toHaveLength(3);
  expect(usesOf(PAPER, "figures/a.png", [])).toHaveLength(2);
  expect(apply(PAPER, renamed(PAPER, "figures/a.pdf", "new", ["./figures/"]))).toBe(PAPER.replace("{figures/a.pdf}", "{figures/new.pdf}").replace("{a}", "{new}").replace("{ figures/a }", "{ figures/new }"));
  expect(apply(PAPER, swapped(PAPER, "figures/a-b.png", "x/y.jpg", []))).toBe(PAPER.replace("figures/a-b.png", "x/y.jpg"));
});
it("sets pictures side by side and back again", () => {
  const two = figure(["a.pdf", "b.png"], "Both");
  expect(two).toBe("\\begin{figure}\n  \\centering\n  \\includegraphics[width=0.48\\linewidth]{a.pdf}\\hfill\n  \\includegraphics[width=0.48\\linewidth]{b.png}\n  \\caption{Both}\n\\end{figure}");
  expect(readPics(two)!.map((p) => p.name)).toEqual(["a.pdf", "b.png"]);
  expect(setPics(two, [readPics(two)![1]])).toBe(figure(["b.png"], "Both"));
  expect(setPics(two, ["a", "b", "c", "d"].map((name) => ({ name, opts: "" })))).toContain("{b}\\\\[6pt]\n  \\includegraphics");
  const crop = "\\includegraphics[trim=1 2 3 4, clip, width=\\textwidth]{p}";
  expect(setPics(crop, [...readPics(crop)!, { name: "q", opts: "" }])).toBe("\\includegraphics[width=0.48\\textwidth, trim=1 2 3 4, clip]{p}\\hfill\n\\includegraphics[width=0.48\\textwidth]{q}");
  for (const odd of ["\\begin{subfigure}{1cm}\\includegraphics{a}\\end{subfigure}", "\\includegraphics{a} and \\includegraphics{b}", "no pictures"]) expect(readPics(odd)).toBeNull();
});
