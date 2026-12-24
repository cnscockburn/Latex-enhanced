import { expect, test } from "vitest";
import { blocks, lines, type Bit } from "../src/blocks";
import { parse } from "../src/parse";
import raw from "../src/sample.tex?raw";

const sample = raw.replaceAll("\r\n", "\n");
const say = (l: Bit[]): string => l.map((b) => (b.k === "text" || b.k === "ref" || b.k === "code" ? b.t : b.k === "cite" ? b.before + b.t + b.after : b.k === "math" ? "$" : b.k === "br" ? "/" : `[${say(b.bits)}]`)).join("");
const of = (body: string, head = "") => { const s = `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`; return { s, b: blocks(s, parse(s)) }; };

test("the sample paper reads in order", () => {
  const b = blocks(sample, parse(sample));
  expect(b.map((x) => x.k + (x.k === "head" ? x.num : x.k === "para" && x.item ? "." : "")).join(" ")).toBe("title para para head1 para head2 para para. para. head2.1 para eq head2.2 para eq para head2.2.1 para eq para head3 para table figure refs");
  const p = b.filter((x) => x.k === "para").map((x) => say(x.bits));
  expect(p[2]).toBe("For a pendulum of length $ released from rest at an angle $, the textbook period is $. The result rests on replacing $ with $, which is excellent for a clock but poor for a playground swing. Huygens met the same difficulty in the seventeenth century, and curved the cheeks of his pendulum clock to remove it (Huygens 1673).");
  expect(p.find((x) => x.startsWith("Range"))).toContain("Range of validity. At 30° the first");
  const t = b.find((x) => x.k === "table")!;
  expect(t.k === "table" && [t.num, say(t.cap!), t.label, t.rows.map((r) => r.head).join(), t.cells[1].map(say)]).toEqual(["1", "Period relative to $", "tab:period", "true,false,false,false,false", ["30°", "1.0174", "1.0171"]]);
});
test("every letter knows where it is written", () => {
  for (const l of lines(blocks(sample, parse(sample)))) for (let i = 0; i < l.text.length; i++) {
    if (l.at[i] >= 0 && l.to[i] - l.at[i] === 1 && /[\p{L}\d]/u.test(l.text[i])) expect(sample[l.at[i]]).toBe(l.text[i]);
    if (i && l.at[i] >= 0 && l.at[i - 1] >= 0) expect(l.at[i]).toBeGreaterThanOrEqual(l.at[i - 1]);
  }
});
test("lists, quotations, notes and comments", () => {
  const { b } = of("One\\footnote{Aside \\emph{here}.} two\n% TODO: no\n\n\\begin{itemize}\n\\item A\n\n  more\n\\item B\n  \\begin{enumerate}\n  \\item C\n  \\end{enumerate}\n\\end{itemize}\n\\begin{quote}\nQ --- r\n\\end{quote}\nlast  \\textbf{bold \\emph{both}} \\url{http://x.y/a_b}");
  expect(b.map((x) => x.k === "para" && `${x.look}${x.item ? `${x.item.depth}${x.item.n}${x.item.first ? "" : "+"}` : ""}|${say(x.bits)}`)).toEqual(["|One[Aside here.] two", "10|A", "10+|more", "10|B", "21|C", "quote|Q — r", "|last bold both http://x.y/a_b"]);
});
test("theorems, listings and merged cells", () => {
  const { b } = of("\\begin{theorem}[Euler]\\label{t}\nWords.\n\\end{theorem}\n\\begin{verbatim}\na  b\n  c\n\\end{verbatim}\n\\begin{tabular}{lcr}\n\\hline\n\\multicolumn{2}{c}{Both} & X \\\\ \\hline\n% no\n1 & \\& & 3\\\\\n\\end{tabular}", "\\newtheorem{theorem}{Theorem}\n");
  expect(b[0].k === "para" && say(b[0].bits)).toBe("Theorem 1 (Euler). Words.");
  expect(b[1]).toMatchObject({ k: "code", t: "a  b\n  c", listing: true });
  expect(b[2].k === "table" && b[2].rows.map((r) => r.cells.map((c) => c.wide + c.al))).toEqual([["2c", "1r"], ["1l", "1c", "1r"]]);
  expect(b[2].k === "table" && b[2].cells[1].map(say)).toEqual(["1", "&", "3"]);
});
