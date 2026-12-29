import { describe, expect, it } from "vitest";
import { addPoint, addRef, addThing, dropRow, moveRow, planOf, setPoint, startWriting } from "../src/plan";
import { parse } from "../src/parse";
import { targets } from "../src/elements";
import { readNotes } from "../src/notes";
import type { Change } from "../src/plot";

const paper = String.raw`\documentclass{article}
\begin{document}
\title{T}\maketitle

\begin{abstract}
We time a pendulum. It is slow.
\end{abstract}

\section{Introduction}\label{sec:i}
% AIM: Say why it matters

Clocks need steady swings, e.g. in towers. Huygens knew.
% POINT: Clocks depend on this
% TODO: Cite him

% POINT: Nobody has tested wide angles
% POINT [figure]: Period against angle

The rest is as follows.
\begin{itemize}
\item One

\item Two
\end{itemize}

\section{Results}
Figure~\ref{fig:a} shows it.

The second one.
\begin{equation}
  x = y
\end{equation}
where $x$ is a thing.

\begin{figure}
  \includegraphics{a}
  \caption{The rig}\label{fig:a}
\end{figure}

\begin{quote}
To be.
\end{quote}

\section{Empty}

\end{document}
`;
const apply = (s: string, c: Change[]) => [...c].sort((a, b) => b.from - a.from || b.to - a.to).reduce((t, x) => t.slice(0, x.from) + x.insert + t.slice(x.to), s);
const read = (s: string) => { const d = parse(s); return { d, p: planOf(s, d) }; };
const points = (s: string) => read(s).p.map((q) => q.rows.map((r) => (r.written ? "" : "~") + (r.note?.text ?? r.said)));
/** What LaTeX sees: no comments, and paragraphs parted by one empty line. */
const printed = (s: string) => s.replace(/^[ \t]*%[^\n]*\n/gm, "").replace(/\n{3,}/g, "\n\n");

describe("the plan", () => {
  it("reads sections, points and what goes with them", () => {
    const { p } = read(paper);
    expect(p.map((q) => [q.title, q.aim])).toEqual([["Abstract", ""], ["Introduction", "Say why it matters"], ["Results", ""], ["Empty", ""]]);
    expect(points(paper)).toEqual([["We time a pendulum."], ["Clocks depend on this", "~Nobody has tested wide angles", "The rest is as follows."], ["Figure~\\ref{fig:a} shows it.", "The second one."], []]);
    expect(p[1].rows[0].said).toBe("Clocks need steady swings, e.g. in towers.");
    expect(p[1].rows[1].things.map((t) => [t.sort, t.planned?.text])).toEqual([["figure", "Period against angle"]]);
    expect(p[2].rows.map((r) => r.things.map((t) => t.name))).toEqual([["Figure 1"], ["Equation 1", "Quotation"]]);
  });
  it("hides a point under its paragraph, and shows one still to be written", () => {
    const n = readNotes(paper, parse(paper)).filter((x) => x.kind === "point");
    expect(n.map((x) => [x.text, x.fold !== null, x.host])).toEqual([["Clocks depend on this", true, null], ["Nobody has tested wide angles", false, null], ["Period against angle", false, null]]);
  });
  it("says what a paragraph's point is without changing what prints", () => {
    const { d, p } = read(paper), s = apply(paper, setPoint(paper, d, p[2].rows[1], "It fits")!);
    expect(points(s)[2]).toEqual(["Figure~\\ref{fig:a} shows it.", "It fits"]);
    expect(printed(s)).toBe(printed(paper));
    const again = read(s);
    expect(apply(s, setPoint(s, again.d, again.p[2].rows[1], "")!)).toBe(paper);
  });
  it("adds, writes and removes planned points", () => {
    let { d, p } = read(paper), s = apply(paper, addPoint(paper, d, p[3], null, "Wide swings are slower")!);
    expect(points(s)[3]).toEqual(["~Wide swings are slower"]);
    expect(printed(s)).toBe(printed(paper));
    ({ d, p } = read(s));
    s = apply(s, addThing(p[3].rows[0], "table", "Every angle"));
    ({ d, p } = read(s));
    expect(p[3].rows[0].things[0]).toMatchObject({ sort: "table", name: "Table" });
    const w = startWriting(s, p[3].rows[0]), typed = apply(s, w.changes);
    const done = `${typed.slice(0, w.caret)}They are.${typed.slice(w.caret)}`;
    expect(read(done).p[3].rows).toMatchObject([{ written: true, said: "They are.", note: { text: "Wide swings are slower" } }]);
    expect(read(apply(s, dropRow(s, p[3].rows[0]))).p[3].rows).toEqual([]);
  });
  it("moves a paragraph with what belongs to it, and back", () => {
    for (const [a, i, b, j] of [[1, 0, 1, 2], [1, 2, 1, 0], [2, 1, 1, 0], [1, 0, 3, 0], [1, 1, 2, 2], [2, 0, 2, 2], [1, 0, 1, 3]] as const) {
      const { d, p } = read(paper), r = p[a].rows[i], c = moveRow(paper, d, r, p[b], p[b].rows[j] ?? null)!, want = points(paper).map((x) => [...x]), s = apply(paper, c);
      const [it] = want[a].splice(i, 1); want[b].splice(a === b && j > i ? j - 1 : j, 0, it);
      expect(points(s), `${a}.${i} to ${b}.${j}`).toEqual(want);
      expect(s).not.toMatch(/\n\n\n\n/);
      expect([...s.replace(/\s/g, "")].sort().join("")).toBe([...paper.replace(/\s/g, "")].sort().join(""));
    }
    const { d, p } = read(paper);
    expect(moveRow(paper, d, p[1].rows[0], p[1], p[1].rows[1])).toBeNull();
  });
});

describe("who wrote it", () => {
  const at = (author: string) => { const s = `\\documentclass{article}\n\\begin{document}\n\\title{T}\n${author}\n\\maketitle\n\nFirst words here.\n\n\\section{A}\n\nMore.\n\\end{document}\n`, d = parse(s); return planOf(s, d).flatMap((q) => q.rows.map((r) => r.said)); };
  it("is not a paragraph, on one line or several", () => {
    for (const a of ["\\author{Ann}", "\\author{\\IEEEauthorblockN{Ann}\n\\IEEEauthorblockA{Leeds}\n\\thanks{Funded}}", "\\author[1]{Ann\n\\and Bo}"]) expect(at(a)).toEqual(["First words here.", "More."]);
  });
  it("does not swallow the paper when a brace is missing", () => expect(at("\\author{Ann")).toContain("More."));
});

describe("referring to something", () => {
  const doc = (body: string, setup = "") => `\\documentclass{article}\n${setup}\\begin{document}\n${body}\n\n\\begin{table}\n\\caption{Times}\n\\end{table}\n\\end{document}\n`;
  const add = (body: string, setup = "") => { const s = doc(body, setup), d = parse(s), c = addRef(s, d, planOf(s, d)[0].rows[0], targets(s, d).find((t) => t.kind === "Table")!); return c && apply(s, c.changes); };
  it("goes before the full stop, and gives the thing a label", () => {
    const out = add("It is slow.")!;
    expect(out).toContain("It is slow (see Table~\\ref{tab:times}).\n"); expect(out).toContain("\\caption{Times}\\label{tab:times}");
  });
  it("goes in the words, not in a comment or a point below them", () => {
    expect(add("It is slow. % why?\n% POINT: Slow\n% TODO: Check")!).toContain("It is slow (see Table~\\ref{tab:times}). % why?\n% POINT: Slow\n");
  });
  it("uses the paper's own command", () => expect(add("It is slow", "\\usepackage{cleveref}\n")!).toContain("slow (see \\cref{tab:times})\n"));
  it("leaves lists alone", () => expect(add("\\begin{itemize}\n\\item One\n\\end{itemize}")).toBe(null));
  it("keeps a sentence ending in a citation or maths whole", () => { expect(add("It is slow \\cite{a}.")!).toContain("\\cite{a} (see"); expect(add("It is $x$.")!).toContain("$x$ (see"); });
});
