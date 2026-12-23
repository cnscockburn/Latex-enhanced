import raw from "../src/sample.tex?raw";
import { describe, expect, it } from "vitest";
import { closeBrace, parse, regionAt } from "../src/parse";
import { spoken } from "../src/render";

const sample = raw.replace(/\r\n/g, "\n");
const body = (s: string) => `\\begin{document}\n${s}\n\\end{document}\n`;
const at = (s: string, r: { from: number; to: number }) => s.slice(r.from, r.to);

describe("reading a document", () => {
  const d = parse(sample);
  it("finds the whole outline with LaTeX's numbering", () => {
    expect(d.regions.slice(1).map((r) => `${r.num} ${r.title}`)).toEqual([
      "1 Introduction", "2 The exact period", "2.1 From energy to angular speed", "2.2 The period as an integral", "2.2.1 Small amplitudes", "3 Error at larger amplitudes"]);
    expect(d.regions[5].path.filter((p) => p).map((p) => d.regions[p].num)).toEqual(["2", "2.2", "2.2.1"]);
  });
  it("numbers equations, tables and figures and resolves labels", () => {
    expect(d.objs.filter((o) => o.kind === "display").map((o) => o.num)).toEqual(["1", "2", "3"]);
    expect(Object.fromEntries(d.labels)).toMatchObject({ "eq:exact": "2", "tab:period": "1", "fig:period": "1", "sec:exact": "2" });
  });
  it("finds references, title and macros", () => {
    expect(d.bib.get("landau1976")!.label).toBe("Landau and Lifshitz(1976)");
    expect(at(sample, d.fields.get("title")!)).toBe("The Pendulum Beyond Small Angles");
    expect(d.macros).toBe("\\newcommand{\\amp}{\\theta_0}\n");
  });
  it("leaves nothing unrecognised in the sample", () => expect(d.code).toEqual([]));
  it("keeps pieces in range and never partly overlapping", () => {
    const all = [...d.objs.map((o) => ({ from: o.dFrom, to: o.dTo })), ...d.hides, ...d.joins, ...d.wraps.flatMap((w) => [{ from: w.from, to: w.open }, { from: w.close, to: w.to }])].sort((a, b) => a.from - b.from || a.to - b.to);
    all.forEach((r, i) => { expect(r.to).toBeLessThanOrEqual(sample.length); if (i) expect(r.from).toBeGreaterThanOrEqual(all[i - 1].to); });
  });
});

describe("awkward input", () => {
  it("shows unknown commands and environments as code", () => {
    const s = body("Hi \\foo[a]{b} there\n\\begin{mybox}\nLet $x$ be.\n\\end{mybox}");
    const d = parse(s);
    expect(d.code.map((c) => at(s, c))).toEqual(["\\foo[a]{b}", "\\begin{mybox}", "\\end{mybox}"]);
    expect(d.objs.some((o) => o.kind === "math")).toBe(true);
  });
  it("does not let an unclosed dollar swallow the next paragraph", () => {
    const d = parse(body("Costs $5 today\n\nand $x$ here"));
    expect(d.objs.filter((o) => o.kind === "math")).toHaveLength(1);
  });
  it("ignores escaped and commented braces", () => {
    expect(closeBrace("{a \\} b % }\n c} d", 0)).toBe(15);
    expect(closeBrace("{never", 0)).toBe(-1);
  });
  it("flows single newlines but keeps blank lines, comments and items apart", () => {
    const s = body("one\ntwo\n\nthree % note\nfour\n\\begin{itemize}\n\\item a\n\\item b\n\\end{itemize}");
    expect(parse(s).joins.map((j) => s.slice(j.from - 3, j.to + 3))).toEqual(["one\ntwo"]);
  });
  it("numbers only the numbered rows of an align", () => {
    const d = parse(body("\\begin{align}\na &= b \\label{x}\\\\\nc &= d \\nonumber\\\\\ne &= f \\label{y}\n\\end{align}"));
    expect([d.labels.get("x"), d.labels.get("y")]).toEqual(["1", "2"]);
  });
  it("keeps the rest of the document steady while an equation is half-typed", () => {
    const s = body("a $x$ b $\\frac{ c $y$ d");
    const from = s.indexOf("$\\frac");
    const d = parse(s, { from, to: from + 7, kind: "math" });
    expect(d.objs.filter((o) => o.kind === "math").map((o) => at(s, o))).toEqual(["$x$", "$\\frac{", "$y$"]);
  });
  it("copes with every truncation of the sample", () => {
    for (let n = 0; n < sample.length; n += 7) expect(() => parse(sample.slice(0, n))).not.toThrow();
  });
  it("finds the section at a position", () => {
    const d = parse(sample);
    expect(d.regions[regionAt(d, sample.indexOf("Range of validity"))].num).toBe("2.2.1");
  });
});

it("reads maths aloud as it is written", () => {
  const say = (src: string) => { const d = parse(`\\begin{document}\nSee ${src}\n\\end{document}`), o = d.objs.find((x) => x.kind === "math" || x.kind === "display")!; return spoken(o, src); };
  expect(say("$x^2$")).toBe("Inline maths: x^2");
  expect(say("\\(\\phi\\)")).toBe("Inline maths: \\phi");
  expect(say("\\[ a = b \\]")).toMatch(/^Equation[^:]*: a = b$/);
});
