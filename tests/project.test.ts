import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { readBib, reference } from "../src/bib";
import { assemble, takeApart } from "../src/project";
import { parse } from "../src/parse";

const enc = (s: string) => new TextEncoder().encode(s);
const folder = (f: Record<string, string>) => ({ read: async (p: string) => (p in f ? enc(f[p]) : null) });
const files: Record<string, string> = {
  "main.tex": "\\documentclass{IEEEtran}\n\\input{macros}\n\\addbibresource{refs.bib}\n\\usepackage[style=ieee]{biblatex}\n\\begin{document}\n\\title{A\\\\ B}\n\\author{X}\n\\maketitle\n\\input{one}\n% \\input{never}\n\\include{sub/two}\n\\input{gone}\n\\printbibliography\n\\end{document}\n",
  "macros.tex": "\\newcommand{\\PE}{\\ensuremath{\\mathrm{PE}}}\n\\newcommand{\\class}[1]{\\textbf{#1}}",
  "one.tex": "\\section{One}\n\\label{sec:one}\nText \\PE{} is \\class{big}~\\cite{b}.\n\n",
  "sub/two.tex": "\\section{Two}\n\\subsection{In}\\label{sec:in}\n\\input{sub/deep}\nSee \\ref{sec:in}, \\cite{a,b}.",
  "sub/deep.tex": "",
  "refs.bib": "@article{a, author={Abels, Axel and Lenaerts, Tom}, title={On {LLM} 5% things}, journal=\"J\", year=2025}\n@book{b, author={Jane van Dyke}, title={B}, year={1999}}\n",
};
const build = () => assemble("main.tex", enc(files["main.tex"]), folder(files));

describe("a paper in several files", () => {
  it("gives every file back exactly", async () => {
    const p = await build();
    expect(Object.fromEntries(takeApart("main.tex", p.doc))).toEqual(files);
    expect(p.missing).toEqual(["gone.tex"]);
  });
  it("reads as one document, with numbering and references across files", async () => {
    const p = await build(), d = parse(p.doc);
    expect(d.regions.slice(1).map((r) => `${r.mark} ${r.title}`)).toEqual(["I One", "II Two", "A In"]);
    expect(d.labels.get("sec:in")).toBe("II-A");
    expect(d.numeric && d.cited).toEqual(["b", "a"]);
    expect(d.files.map((f) => f.path)).toEqual(["one.tex", "sub/two.tex", "sub/deep.tex"].filter((x) => d.files.some((f) => f.path === x)));
    expect(p.doc.slice(d.fields.get("title")!.from, d.fields.get("title")!.to)).toBe("A\\\\ B");
    expect(d.code.map((c) => p.doc.slice(c.from, c.to))).toEqual(["\\input{gone}"]);
    expect(d.objs.filter((o) => o.kind === "macro")).toHaveLength(1);
  });
  it("puts an edit in the file it was made in", async () => {
    const p = await build(), at = p.doc.indexOf("See \\ref");
    const out = takeApart("main.tex", p.doc.slice(0, at) + "Now " + p.doc.slice(at));
    expect(out.get("sub/two.tex")).toContain("Now See");
    for (const k of Object.keys(files)) if (k !== "sub/two.tex") expect(out.get(k)).toBe(files[k]);
  });
  it("keeps file edges whole whatever is typed or deleted", async () => {
    const { extensions, model } = await import("../src/editor");
    const p = await build();
    let state = EditorState.create({ doc: p.doc, extensions: [model, extensions()[0]] }), seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    for (let i = 0; i < 1500; i++) {
      const a = rnd(state.doc.length), b = Math.min(state.doc.length, a + rnd(60));
      state = state.update({ changes: { from: a, to: rnd(2) ? b : a, insert: rnd(3) ? "ab\n" : "" }, userEvent: rnd(2) ? "delete" : "input" }).state;
      if (i % 50) continue;
      const t = state.doc.toString(), open = (t.match(/[\ue000\ue002]/g) ?? []).length, shut = (t.match(/[\ue001\ue003]/g) ?? []).length;
      expect(open).toBe(shut);
      expect([...takeApart("main.tex", t).keys()].every((k) => k in files)).toBe(true);
    }
  });
});
it("lays out bibliography entries", () => {
  const [a, b] = readBib(files["refs.bib"]);
  expect(reference(a)).toBe("A. Abels and T. Lenaerts, “On {LLM} 5% things,” \\emph{J}, 2025.");
  expect(reference(b)).toBe("J. van Dyke, \\emph{B}, 1999.");
  expect(files["refs.bib"].slice(b.from, b.to)).toMatch(/^@book\{b,.*\}$/);
});
