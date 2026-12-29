import { describe, expect, it } from "vitest";
import { parse } from "../src/parse";
import type { Change } from "../src/plot";
import { addInside, dropSection, renameSection, setAim, shiftSection, titleOf } from "../src/sections";

const wrap = (b: string) => `\\documentclass{article}\n\\begin{document}\n${b}\n\\end{document}\n`;
const run = (s: string, c: Change[] | null) => { if (!c) return null; let o = s; for (const x of [...c].sort((a, b) => b.from - a.from)) o = o.slice(0, x.from) + x.insert + o.slice(x.to); return o; };
const body = (s: string | null) => s?.split("\\begin{document}\n")[1].split("\n\\end{document}")[0];
const s = wrap("\\section{One}\\label{sec:one}\nText.\n\n\\subsection{A}\nIn A.\n\n\\subsection{B}\nIn B.\n\n\\section{Two}\n\n\\section{Three}\nEnd.\n\n\\bibliography{x}"), d = parse(s), at = (t: string) => d.regions.findIndex((r) => r.title === t);

describe("sections", () => {
  it("makes a typed title safe", () => {
    expect(titleOf("Costs & 50% of $x_1$, a_b")).toBe("Costs \\& 50\\% of $x_1$, a\\_b");
    expect(titleOf("Ends in }")).toBe("Ends in"); expect(titleOf("One $")).toBe("One \\$"); expect(titleOf("a\\")).toBe("a"); expect(titleOf("\\emph{Big}")).toBe("\\emph{Big}");
    for (const t of ["{", "}{", "\\{", "$$$", "a\\\\", "%", "\\}", "^"]) { const x = wrap(`\\section{${titleOf(t)}}\nWords.`); expect(parse(x).regions.length, t).toBe(2); }
  });
  it("renames one, and keeps its label", () => { expect(body(run(s, renameSection(s, d, at("One"), "First")))).toMatch(/^\\section\{First\}\\label\{sec:one\}/); expect(renameSection(s, d, at("One"), "One")).toBeNull(); expect(renameSection(s, d, at("One"), "  ")).toBeNull(); });
  it("writes, changes and takes out an aim", () => {
    const a = run(s, setAim(s, d, at("One"), "Say why"))!; expect(body(a)).toMatch(/^.*\\label\{sec:one\}\n% AIM: Say why\nText\./);
    const b = run(a, setAim(a, parse(a), 1, "Say how"))!; expect(b).toContain("% AIM: Say how\n"); expect(run(b, setAim(b, parse(b), 1, ""))).toBe(s);
  });
  it("adds a smaller one at the end of another", () => {
    expect(body(run(s, addInside(s, d, at("One"), "C", "sec:c")))).toContain("In B.\n\n\\subsection{C}\\label{sec:c}\n\n\\section{Two}");
    expect(body(run(s, addInside(s, d, at("Three"), "C", "sec:c")))).toContain("End.\n\n\\subsection{C}\\label{sec:c}\n\n\\bibliography");
    expect(body(run(s, addInside(s, d, at("A"), "C", "sec:c")))).toContain("In A.\n\n\\subsubsection{C}\\label{sec:c}\n\n\\subsection{B}");
  });
  it("puts one before or after its neighbour, and back again", () => {
    const up = run(s, shiftSection(s, d, at("B"), -1))!; expect(body(up)).toContain("Text.\n\n\\subsection{B}\nIn B.\n\n\\subsection{A}\nIn A.\n\n\\section{Two}");
    expect(run(up, shiftSection(up, parse(up), 2, 1))).toBe(s);
    expect(shiftSection(s, d, at("A"), -1)).toBeNull(); expect(shiftSection(s, d, at("B"), 1)).toBeNull();
  });
  it("takes one out", () => expect(body(run(s, dropSection(s, d, at("Two"))))).toContain("In B.\n\n\\section{Three}"));
  it("never reaches past the end of its file", () => {
    const f = wrap("\\input{a}\ue000a.tex\n\\section{One}\nIn a.\n\ue001\n\n\\input{b}\ue000b.tex\n\\section{Two}\nIn b.\n\ue001"), e = parse(f), c = run(f, addInside(f, e, 1, "Sub", "sec:s"))!;
    expect(c).toContain("In a.\n\n\\subsection{Sub}\\label{sec:s}\n\n\ue001"); expect(shiftSection(f, e, 1, 1)).toBeNull();
    const g = run(f, dropSection(f, e, 2))!; expect(g.match(/[\ue000\ue001]/g)!.length).toBe(4);
  });
});
