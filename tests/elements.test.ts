import { describe, expect, it } from "vitest";
import { citeCommand, defineStatement, entrySource, keyFor, need, refSource, slug, targets, twoColumns } from "../src/elements";
import { addCol, addRow, align, blankTable, dropCol, dropRow, fill, readGrid, setCell } from "../src/grid";
import { addSeries, blankGraph, dropSeries, pairsOf, readPairs, readPlot, setLegend, setPairs, seriesOption } from "../src/plot";
import { parse } from "../src/parse";
import { readBib } from "../src/bib";
import { readWork } from "../src/crossref";

const T = "\\begin{table}\n  \\caption{Hi}\n  \\begin{tabular}{@{}lp{0.2\\textwidth}r@{}}\n    \\toprule\n    A & B & C \\\\\n    \\midrule\n    1 & {x & y} & $a \\& b$ \\\\[2pt]\n    \\addlinespace\n    2 & & 3 \\\\\n    \\bottomrule\n  \\end{tabular}\n\\end{table}";
const show = (s: string) => readGrid(s)!.rows.map((r) => r.cells.map((c) => s.slice(c.from, c.to)));
describe("tables", () => {
  it("reads cells", () => { expect(show(T)).toEqual([["A", "B", "C"], ["1", "{x & y}", "$a \\& b$"], ["2", "", "3"]]); const g = readGrid(T)!; expect([g.head, g.cols.map((c) => c.al).join("")]).toEqual([true, "lpr"]); });
  it("changes only what it must", () => {
    expect(setCell(T, 2, 1, "new")).toBe(T.replace("2 & & 3", "2 & new & 3"));
    expect(dropRow(addRow(T, 1), 2)).toBe(T); expect(show(addRow(T, 0))[1]).toEqual(["", "", ""]); expect(addRow(T, 0).indexOf("\\midrule")).toBeLessThan(addRow(T, 0).indexOf(" &  & "));
    expect(dropCol(addCol(T, 0), 1)).toBe(T); expect(dropCol(addCol(T, 2), 3)).toBe(T);
    expect(show(dropCol(T, 0))).toEqual([["B", "C"], ["{x & y}", "$a \\& b$"], ["", "3"]]);
    expect(align(T, 0, "c")).toBe(T.replace("@{}lp", "@{}cp")); expect(align(T, 1, "c")).toBe(T);
  });
  it("keeps to code for tables it can't show", () => { for (const x of ["\\multicolumn{2}{c}{x} & 1 \\\\", "a & b & c % note\n\\\\"]) expect(readGrid(T.replace("2 & & 3 \\\\", x))).toBeNull(); });
  it("grows to take pasted cells", () => { const s = fill(blankTable(2, 2), 0, 0, [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]); expect(show(s)).toEqual([["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]); expect(readGrid(s)!.head).toBe(true); });
});

const paper = (body: string, setup = "") => `\\documentclass{article}\n\\usepackage{amsmath}\n${setup}\n\\begin{document}\n${body}\n\\end{document}\n`;
describe("setup", () => {
  it("adds a package once, before hyperref", () => {
    const s = paper("x", "\\usepackage[hidelinks]{hyperref}"), d = parse(s), { change, added } = need(s, d, ["amsmath", "booktabs", "hyperref"]);
    expect(added).toEqual(["booktabs"]);
    const next = s.slice(0, change!.from) + change!.insert + s.slice(change!.to);
    expect(next).toContain("\\usepackage{amsmath}\n\\usepackage{booktabs}\n\\usepackage[hidelinks]{hyperref}");
    expect(need(next, parse(next), ["booktabs"]).change).toBeNull();
    expect(need("Just text", parse("Just text"), ["booktabs"]).change).toBeNull();
  });
  it("defines a theorem only if it must", () => { const s = paper("x"); expect(defineStatement(s, parse(s), "theorem", "Theorem")!.insert).toBe("\\newtheorem{theorem}{Theorem}\n"); const t = paper("x", "\\newtheorem{theorem}{Theorem}"); expect(defineStatement(t, parse(t), "theorem", "Theorem")).toBeNull(); });
  it("knows two-column papers", () => { const at = (c: string) => { const s = `\\documentclass${c}\n\\begin{document}\n\\end{document}`; return twoColumns(s, parse(s)); }; expect([at("[journal]{IEEEtran}"), at("[twocolumn]{article}"), at("{article}")]).toEqual([true, true, false]); });
});

describe("cross-references", () => {
  const s = paper("\\section{The First of Many}\n\\section{Two}\\label{s:2}\n\\begin{equation}\n x=y\n\\end{equation}\n\\[ y \\]\n\\begin{figure}\n\\caption{A \\emph{big} result}\n\\end{figure}\n\\begin{table}\\caption{T}\\label{tab:t}\\end{table}");
  it("offers labelled and unlabelled things", () => {
    const t = targets(s, parse(s));
    expect(t.map((x) => [x.kind, x.num, x.label ?? x.fresh!.label])).toEqual([["Section", "1", "sec:first-many"], ["Section", "2", "s:2"], ["Equation", "1", "eq:two"], ["Figure", "1", "fig:big-result"], ["Table", "1", "tab:t"]]);
    let n = s;
    for (const x of [...t].reverse()) if (x.fresh) n = `${n.slice(0, x.fresh.at)}\\label{${x.fresh.label}}${n.slice(x.fresh.at)}`;
    const d = parse(n);
    expect(["sec:first-many", "eq:two", "fig:big-result"].map((k) => `${d.names.get(k)} ${d.labels.get(k)}`)).toEqual(["Section 1", "Equation 1", "Figure 1"]);
  });
  it("fits the sentence", () => {
    const at = (b: string, kind = "Figure", c = false) => { const r = refSource({ kind }, "k", b, c); return b.slice(0, b.length - r.cut) + r.insert; };
    expect([at("see "), at("see Figure "), at("in ", "Equation"), at("in ", "Table", true), at("Done. ", "Table", true), at("Section~", "Section")]).toEqual(["see Figure~\\ref{k}", "see Figure~\\ref{k}", "in equation~\\eqref{k}", "in \\cref{k}", "Done. \\Cref{k}", "Section~\\ref{k}"]);
  });
  it("leaves the kind out only when it has just been said", () => {
    const at = (b: string) => { const r = refSource({ kind: "Section" }, "k", b, false); return b.slice(0, b.length - r.cut) + r.insert; };
    expect(at("As Huygens showed and ")).toBe("As Huygens showed and Section~\\ref{k}");
    expect(at("Sections~\\ref{a} and ")).toBe("Sections~\\ref{a} and~\\ref{k}");
  });
  it("makes short labels", () => expect(slug("The $x$ of Élan \\& the Many Other Things")).toBe("elan-many-other"));
});

describe("new references", () => {
  const w = readWork({ DOI: "10.1/a_b", type: "journal-article", title: ["The R&D of 5% things"], author: [{ family: "Müller", given: "Ann" }, { name: "Health and Safety Board" }], issued: { "date-parts": [[2020]] }, "container-title": ["Nature"], page: "1-9", volume: "3" });
  it("writes an entry that reads back the same", () => {
    const key = keyFor(w, new Set(["muller2020r"])), src = entrySource(w, key, "@book{a,\n  title  = {x},\n  year   = {1}\n}"), e = readBib(src)[0];
    expect(key).toBe("muller2020r2"); expect(e.type).toBe("article");
    expect(e.fields).toMatchObject({ title: "The R\\&D of 5\\% things", author: "Müller, Ann and {Health and Safety Board}", doi: "10.1/a_b", pages: "1--9", journal: "Nature" });
  });
  it("uses the paper's own command", () => { const s = paper("\\citep{a} \\citep{b} \\citet{c}"); expect(citeCommand(s, parse(s))).toBe("\\citep"); });
});

describe("graphs", () => {
  it("edits points, names and lines", () => {
    const pts = (s: string, k = 0) => pairsOf(s, readPlot(s)!.series[k]).map((p) => `${p.x},${p.y}`).join(" ");
    expect(pts(setPairs(blankGraph, 0, readPairs("0\t0\n1, 1.50\n2 4\n3 9\n4")))).toBe("0,0 1,1.50 2,4 3,9");
    expect(pts(setPairs(blankGraph, 0, readPairs("0 0\n1 1")))).toBe("0,0 1,1"); expect(pts(setPairs(blankGraph, 0, readPairs("2 4\n3 9")))).toBe("2,4 3,9"); expect(pts(setPairs(blankGraph, 0, readPairs("-1 1\n0 0\n1 1\n2 4\n3 9\n4 16")))).toBe("-1,1 0,0 1,1 2,4 3,9 4,16");
    const two = setLegend(addSeries(setLegend(blankGraph, 0, "One"), false), 1, "Two"), p = readPlot(two)!;
    expect(p.series.map((q) => [q.name, q.coords])).toEqual([["One", true], ["Two", false]]);
    expect(dropSeries(two, 1)).toBe(setLegend(blankGraph, 0, "One"));
    const m = seriesOption(blankGraph, 0, "only marks", ""); expect(readPlot(m)!.series[0].marks).toBe(true); expect(m).toContain("\\addplot[only marks] coordinates");
    expect(readPlot(seriesOption(m, 0, "only marks", null))!.series[0].marks).toBe(false);
  });
});
