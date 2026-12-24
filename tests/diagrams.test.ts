import { describe, expect, it } from "vitest";
import { addDiagram, adopt, dedent, drawsOf, lostDiagrams, missingLibs, prelude, readDiagrams, removeDiagram, renameDiagram, setCode, sheetOf, sketches, STARTS, strays, unclosed } from "../src/diagrams";
import { checks } from "../src/ready";
import { parse, TAIL } from "../src/parse";
import { takeApart } from "../src/project";
import type { Change } from "../src/plot";

const apply = (s: string, c: Change[]) => [...c].sort((a, b) => b.from - a.from || b.to - a.to).reduce((t, x) => t.slice(0, x.from) + x.insert + t.slice(x.to), s);
const paper = String.raw`\documentclass{article}
\begin{document}
\section{One}
\begin{figure}
  \centering
  \begin{tikzpicture}
    \node (a) {A};
    \node (b) [right=of a] {B};
  \end{tikzpicture}
  \caption{Two letters}
\end{figure}
% \diagram{no}
\end{document}
`;
const with_ = (s: string, name: string, code: string) => apply(s, addDiagram(s, parse(s), name, code, "diagrams.tex"));

describe("the diagram file", () => {
  it("counts the conditions inside a diagram, as LaTeX does", () => {
    const t = "\\ifdiagram{a}\n\\ifnum1<2 x\\fi $p \\iff q$ % \\fi\n\\fi\n\n\\ifdiagram{b c}\ny\n\\fi", m = readDiagrams(t);
    expect([...m.values()].map((x) => [x.name, t.slice(x.open, x.close)])).toEqual([["a", "\\ifnum1<2 x\\fi $p \\iff q$ % \\fi"], ["b c", "y"]]);
  });
  it("is made with the first diagram, and read by the document setup", () => {
    const s = with_(paper, "flow", STARTS[0][1]), d = parse(s), files = takeApart("main.tex", s);
    expect([...files.keys()].sort()).toEqual(["diagrams.tex", "main.tex"]);
    expect(files.get("main.tex")).toContain("\\usepackage{tikz}\n\\input{diagrams}\n\\begin{document}");
    expect(files.get("diagrams.tex")).toMatch(/^% The paper.*\n\\usetikzlibrary\{positioning\}\n\\providecommand/);
    expect([...d.diagrams.keys()]).toEqual(["flow"]);
    expect(d.defs.has("diagram")).toBe(false);
    expect(s.split(TAIL).length).toBe(2);
  });
  it("adds, changes, renames and removes", () => {
    let s = with_(paper, "flow", "x");
    s = with_(s, "tree", "y");
    s = s.replace("\\section{One}", "\\section{One}\n\\diagram{flow}\n\nand \\diagram{gone}");
    expect(drawsOf(s, parse(s), "flow").length).toBe(1);
    expect(lostDiagrams(s, parse(s))).toEqual(["gone"]);
    s = apply(s, renameDiagram(s, parse(s), "flow", "steps"));
    expect([...parse(s).diagrams.keys()]).toEqual(["steps", "tree"]);
    expect(s).toContain("\\diagram{steps}");
    s = apply(s, setCode(s, parse(s), "tree", "\\begin{tikzpicture}\n  \\node [diamond] {};\n\\end{tikzpicture}\n"));
    expect(s).toContain("\\usetikzlibrary{shapes.geometric}");
    s = apply(s, removeDiagram(s, parse(s), "steps"));
    expect([...parse(s).diagrams.keys()]).toEqual(["tree"]);
    s = apply(s, removeDiagram(s, parse(s), "tree"));
    expect(parse(s).library).not.toBeNull();
    expect([...parse(with_(s, "new", "z")).diagrams.keys()]).toEqual(["new"]);
  });
  it("draws one as a figure in the paper", () => {
    const s = with_(paper.replace("% \\diagram{no}", "\\begin{figure}\\diagram{flow}\\caption{C}\\end{figure}"), "flow", "CODE"), d = parse(s), f = d.objs.filter((o) => o.kind === "figure");
    expect(f.map((o) => sketches(s.slice(o.from, o.to), d).map((x) => x.name))).toEqual([[null], ["flow"]]);
    expect(sketches("\\diagram{flow}", d)[0].code).toBe("CODE");
  });
  it("takes in a drawing from the text", () => {
    const d = parse(paper), [x] = strays(paper, d), s = apply(paper, adopt(paper, d, x, "letters", "diagrams.tex")), n = parse(s);
    expect(s).toContain("\\centering\n  \\diagram{letters}\n  \\caption{Two letters}");
    const g = n.diagrams.get("letters")!;
    expect(s.slice(g.open, g.close)).toBe("\\begin{tikzpicture}\n  \\node (a) {A};\n  \\node (b) [right=of a] {B};\n\\end{tikzpicture}");
    expect(strays(s, n)).toEqual([]);
  });
  it("makes a document that draws them from what is on screen", () => {
    const s = with_(paper, "flow", STARTS[0][1]), head = prelude(s, parse(s)), { source, lines } = sheetOf(head, ["one", "two"]);
    expect(head).not.toMatch(/^\\input|\\begin\{document\}|\\ifdiagram\{flow\}/m);
    expect(head).toContain("\\usetikzlibrary{positioning}");
    expect(source.split("\n")[lines[1] - 1]).toBe("\\setbox0\\hbox{two");
  });
  it("notices code that would spoil the rest of the file", () => {
    expect(STARTS.map(([, c]) => unclosed(c))).toEqual([null, null, null, null]);
    expect(unclosed("\\begin{tikzpicture}")).toBe("\\begin{tikzpicture} has no \\end{tikzpicture}");
    expect(unclosed("{")).toBe("A bracket isn’t closed");
    expect(unclosed("\\ifnum1<2")).toBe("A condition isn’t closed with \\fi");
    const d = parse(paper);
    expect(STARTS.map(([, c]) => missingLibs(c, paper, d))).toEqual([["positioning"], [], [], []]);
    expect(dedent("a\n    b\n  c")).toBe("a\n  b\nc");
  });
  it("loads the libraries a diagram needs while it is being written", () => {
    const { source, lines } = sheetOf("\\documentclass{article}\n\\usepackage{tikz}", ["\\begin{tikzpicture}\n\\node (b) [right=of a] {x};\n\\end{tikzpicture}"]);
    expect(source).toMatch(/\\usetikzlibrary\{[^}]*positioning/);
    expect(source.split("\n")[lines[0] - 1]).toContain("\\begin{tikzpicture}");
  });
  it("adds after the last diagram, and before the end of the file's reading", () => {
    const one = with_(paper, "a", "x"), two = takeApart("main.tex", with_(one, "b", "y")).get("diagrams.tex")!;
    expect(two).toContain("\\ifdiagram{a}\nx\n\\fi\n\n\\ifdiagram{b}\ny\n\\fi\n");
    const stop = one.replace("x\n\\fi\n", "x\n\\fi\n\n\\endinput\n"), three = takeApart("main.tex", with_(stop, "b", "y")).get("diagrams.tex")!;
    expect(stop).not.toBe(one);
    expect(three.indexOf("{b}")).toBeLessThan(three.indexOf("\\endinput"));
  });
  it("is checked before the paper is sent, as LaTeX prints nothing for one it can't find", () => {
    const say = (s: string) => checks({ text: s, doc: parse(s), notes: [], flags: [], issues: [], rules: { limit: 0, blind: false }, words: 2, slips: 0, problems: null, press: false, pictures: [], missing: [] }).find((c) => c.name === "Diagrams");
    const s = with_(paper, "flow", "x").replace("Two letters}\n", "Two letters}\n  \\diagram{flow}\n");
    expect(say(paper)).toBeUndefined();
    expect(say(s)?.state).toBe("ok");
    expect(say(s.replace("\\diagram{flow}", "\\diagram{gone}"))?.points[0].say).toBe("gone isn’t in diagrams.tex");
  });
});
