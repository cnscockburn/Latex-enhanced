import { expect, test } from "vitest";
import { fromItem, toMarkdown } from "../src/markdown";
import { readMarkdown, type ReadOptions } from "../src/mdread";
import { readNotes } from "../src/notes";
import { parse } from "../src/parse";
import { fill, fillable } from "../src/templates";
import raw from "../src/sample.tex?raw";

const sample = raw.replaceAll("\r\n", "\n"), o = { keys: true, long: false, notes: [] };
const paper = (body: string, head = "") => `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;
const md = (body: string, x = {}) => { const s = paper(body); return toMarkdown(s, parse(s), { ...o, ...x }); };
const how: ReadOptions = { notes: true, cite: "natbib", top: "section", name: "notes", keys: new Set(["huygens1673"]), swap: new Map() };
const read = (t: string) => readMarkdown(t, how);

test("the sample paper as Markdown", () => {
  const r = toMarkdown(sample, parse(sample), o);
  expect(r.text).toMatch(/^---\ntitle: The Pendulum Beyond Small Angles\nbibliography: refs\.bib\n/);
  expect(r.text).toContain("\n# Introduction\n\nFor a pendulum of length $\\ell$");
  expect(r.text).toContain("[@huygens1673]");
  // The paper's own commands are written out, since nothing else knows them.
  expect(r.text).not.toContain("\\amp");
  expect(r.pics).toMatchObject([{ path: "figures/period.png", name: null, num: "Figure 1" }]);
  expect(r.bib!.n).toBe(2);
});
test("lines are short, or whole paragraphs", () => {
  const t = Array(40).fill("word").join(" ");
  expect(md(t).text.trim().split("\n").every((l) => l.length <= 72)).toBe(true);
  expect(md(t, { long: true }).text).toContain(t);
});
test("citations as they print", () => { expect(toMarkdown(sample, parse(sample), { ...o, keys: false }).text).toContain("(Huygens 1673)"); });
test("signs that mean something in Markdown stay as words", () => {
  const back = read(md("A * star, a\\_b, \\#1 and 5\\% [x].").text).body;
  expect(back.trim()).toBe("A * star, a\\_b, \\#1 and 5\\% [x].");
});
test("struck-out, underlined and linked words are words, and come back the same", () => {
  const s = paper("Some \\sout{old} and \\underline{new} words, see \\hyperref[sec:a]{the start}."), d = parse(s), r = toMarkdown(s, d, o).text;
  expect(r).toContain("Some ~~old~~ and <u>new</u> words, see the start.");
  expect(r).not.toContain("hyperref");
  expect(read(r).body).toContain("Some \\sout{old} and \\underline{new} words");
});
test("tasks go only when asked for", () => {
  const s = paper("Words here.\n% TODO: Check this."), d = parse(s);
  expect(toMarkdown(s, d, o).text).not.toContain("Check this");
  expect(toMarkdown(s, d, { ...o, notes: readNotes(s, d) }).text).toMatch(/<!--[^>]*Check this/);
});
test("a reference written in the paper becomes an entry", () => { expect(fromItem("a", "Ruiz(2020)", "A. Ruiz. A title. 2020.")).toMatch(/^@\w+\{a,/); });

test("a paper written as Markdown comes back the same", () => {
  const d = parse(sample), back = read(toMarkdown(sample, d, o).text);
  expect(back.title).toBe("The Pendulum Beyond Small Angles");
  expect(back.abstract).toMatch(/^Every introductory course/);
  const again = `\\documentclass{article}\n\\usepackage{amsmath,booktabs,natbib}\n\\begin{document}\n${back.body}\n\\end{document}\n`, e = parse(again);
  expect(e.regions.map((r) => r.title).filter(Boolean)).toEqual(d.regions.map((r) => r.title).filter(Boolean));
  for (const k of ["equation", "table", "cite"]) expect([k, e.objs.filter((x) => x.kind === k).length]).toEqual([k, d.objs.filter((x) => x.kind === k).length]);
});
test("ordinary Markdown becomes ordinary LaTeX", () => {
  expect(read("Costs $5 and $6, 50% & #1, *em*, **bold** and `a_b%c`.").body.trim()).toBe("Costs \\$5 and \\$6, 50\\% \\& \\#1, \\emph{em}, \\textbf{bold} and \\texttt{a\\_b\\%c}.");
  expect(read("- one\n- two\n  1. in").body).toMatch(/\\begin\{itemize\}\s+\\item one\s+\\item two\s+\\begin\{enumerate\}\s+\\item in/);
  expect(read("Say [@huygens1673, p. 3].").body).toContain("\\citep[p.~3]{huygens1673}");
  expect(read("A.[^n]\n\n[^n]: Aside.").body).toContain("A.\\footnote{Aside.}");
  expect(read("$$\na = b\n$$ {#eq:one}\n\nSee [(1)](#eq:one).").body).toMatch(/\\begin\{equation\}\\label\{eq:one\}[\s\S]*\\eqref\{eq:one\}/);
  expect(read("| A | B |\n|:--|--:|\n| a \\| b | 2 |\n\nTable: Words {#tbl:x}").body).toMatch(/\\caption\{Words\}[\s\S]*\\begin\{tabular\}\{lr\}[\s\S]*a (\||\\textbar(\{\})?) b & 2/);
});
test("LaTeX among the words is kept, unless it reads files or changes commands", () => {
  expect(read("See \\cref{a} and \\textsc{b}.").body.trim()).toBe("See \\cref{a} and \\textsc{b}.");
  for (const t of ["\\input{/etc/passwd}", "\\immediate\\write18{x}", "^^5cinput{x}", "$\\input{x}$", "$$\n\\def\\a{x}\n$$", "`\\input{x}`{=latex}", "```{=latex}\n\\input{x}\n```"]) {
    const r = read(t); expect([t, /\\(input|write|immediate|def)(?![a-z])|\^\^/.test(r.body)]).toEqual([t, false]);
  }
  expect(read("\\input{x}").lost).toHaveLength(1);
});
test("emoji are left out and listed", () => { const r = read("Done 🎉 now."); expect(r.body).not.toMatch(/🎉/); expect(r.lost.map((l) => l.what)).toEqual(["Emoji"]); });
test("every piece of the Markdown knows what it became", () => {
  const t = "# One\n\nWords.\n\n- a\n- b\n", r = read(t);
  for (const p of r.pieces) { expect(p.from).toBeLessThan(p.to); expect(p.at).toBeLessThanOrEqual(p.end); expect(p.end).toBeLessThanOrEqual(r.body.length); }
  expect(r.pieces.map((p) => t.slice(p.from, p.to).trim()).join("\n")).toContain("Words.");
});
test("each author keeps their own affiliation", () => {
  const front = (y: string) => { const r = read(`---\ntitle: T\n${y}\n---\n\nWords.\n`); return { a: r.authors, w: r.whose, p: r.places, r }; };
  const one = front("author:\n  - name: Ana Ruiz\n    affiliation: University of X\n  - Ben Lee");
  expect([one.a, one.w, one.p]).toEqual([["Ana Ruiz", "Ben Lee"], ["University of X", ""], ["University of X"]]);
  expect(front("authors:\n  - name: Ana\n    affiliation: 2\n  - name: Ben\n    affiliation: 1\naffiliations:\n  - name: X\n    index: 1\n  - name: Y\n    index: 2").w).toEqual(["Y", "X"]);
  const nest = front("author:\n  - name: Ana\n    affiliations:\n      - name: X\n  - name: Ben\n    affiliations:\n      - name: Y");
  expect([nest.a, nest.w]).toEqual([["Ana", "Ben"], ["X", "Y"]]);
  expect(front("author: [Ana, Ben]\ninstitute: X").w).toEqual([]);
  const made = (id: string, whose: string[]) => fill(fillable.find((t) => t.id === id)!, { ...one.r, whose, date: "", cites: false, bib: "" }).files.get("main.tex")!;
  expect(made("classic", one.w)).toContain("\\author{Ana Ruiz\\\\ University of X \\and Ben Lee}");
  expect(made("classic", [])).toContain("\\author{Ana Ruiz and Ben Lee\\\\ University of X}");
  expect(made("essay", one.w)).toContain("\\author{Ana Ruiz and Ben Lee\\\\ University of X (Ana Ruiz)}");
  expect(made("elsevier", one.w)).toContain("\\author[1]{Ana Ruiz}\n\\author{Ben Lee}\n\\affiliation[1]{organization={University of X}}");
});
test("every format can be filled in", () => {
  for (const t of fillable) {
    const f = fill(t, { title: "A title", authors: ["Ana Ruiz", "Ben Lee"], places: ["University of X"], date: "", abstract: "Short.", keywords: "", body: "\\section{Start}\n\nWORDS \\citep{a}.\n", packages: ["booktabs"], cites: true, bib: "@book{a, title={T}}\n" }), all = [...f.files.values()].join("\n");
    expect([t.id, all.includes("A title"), all.includes("Ana Ruiz"), all.split("WORDS").length, all.includes("%%"), [...f.files.keys()].some((k) => k.endsWith(".bib"))]).toEqual([t.id, true, true, 2, false, true]);
    expect([t.id, parse(f.files.get("main.tex")!).bodyFrom > 0]).toEqual([t.id, true]);
  }
});
