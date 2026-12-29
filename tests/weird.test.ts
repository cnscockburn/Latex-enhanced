import { describe, expect, it } from "vitest";
import { readBib, reference } from "../src/bib";
import { blocks, lines } from "../src/blocks";
import { readDiagrams, sketches, strays, unclosed } from "../src/diagrams";
import { compare } from "../src/diff";
import { packed, toWord } from "../src/docx";
import { targets } from "../src/elements";
import { flagsIn, reading } from "../src/flags";
import { leads } from "../src/gather";
import { readTable } from "../src/grid";
import { toMarkdown } from "../src/markdown";
import { readMarkdown } from "../src/mdread";
import { acceptEdit, addNote, readNotes, removeNote } from "../src/notes";
import { parse } from "../src/parse";
import { readTable as pastedTable } from "../src/paste";
import { changesIn } from "../src/passage";
import { planOf, setPoint } from "../src/plan";
import { formula, readPlot } from "../src/plot";
import { takeApart } from "../src/project";
import { names } from "../src/ready";
import sample from "../src/sample.tex?raw";
import { search } from "../src/search";
import { seen } from "../src/seen";
import { countWords, survey } from "../src/survey";
import { readLog } from "../src/texlog";

/** The same odd papers every time, so that a failure can be found again. */
const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const BITS = ["{", "}", "[", "]", "$", "$$", "%", "\\", "\\\\", "&", "#", "^", "_", "~", "\n", "\n\n", "\\begin{", "\\end{", "\\begin{table}", "\\end{figure}", "\\begin{tabular}{", "\\begin{equation}", "\\end{document}", "\\begin{document}", "\\section{", "\\section*", "\\cite{", "\\cite{,}", "\\ref{", "\\label{", "\\caption{", "\\item", "\\verb|", "\\verb", "\\(", "\\[", "\\]", "\\left(", "\\frac{", "\\input{x}", "\\diagram{", "\\footnote{", "\\begin{verbatim}", "\\newcommand{\\a}{\\a}\\a", "\\def\\b#1{\\b{#1}}", "% TODO:", "\n% EDIT:\n%   - a\n%   + b\n", "\n% POINT [table]:", "\n%   |", "\u0000", "\u200b", "\u202e", "é", "e\u0301", "👩‍🔬", "日本", "\ud800", "\t", "\r", "constructor", "\\cite{__proto__}", "\\ref{constructor}", "\\begin{constructor}", "\\toString", "\\textbf{", "\\multicolumn{99999}{c}{", "\\hspace{-9999pt}", "\\iffalse", "\\fi", "\\else", "\\addplot {", "\\begin{axis}["];
const read = (s: string) => {
  const d = parse(s), n = readNotes(s, d), w = seen(s, d);
  return { d, n, w };
};
/** Everything the app works out from a paper, by name. */
const jobs: [string, (s: string, x: ReturnType<typeof read>) => unknown][] = [
  ["read", (s) => read(s)], ["blocks", (s, x) => lines(blocks(s, x.d))], ["structure", (s, x) => survey(s, x.d, "main.tex", [])], ["words", (s, x) => countWords(s, x.d, 0, s)],
  ["plan", (s, x) => planOf(s, x.d).flatMap((q) => q.rows.map((r) => setPoint(s, x.d, r, "a } % b")))], ["flags", (s, x) => flagsIn(s, x.d, x.w)], ["reading", (_, x) => reading(x.d, x.w)], ["names", (s, x) => names(s, x.d)], ["targets", (s, x) => targets(s, x.d)],
  ["find", (s, x) => search(s, x.d, x.w, { find: "a", case: false, whole: false, code: true })], ["diagrams", (s, x) => [sketches(s, x.d), strays(s, x.d), readDiagrams(s), unclosed(s)]],
  ["notes", (s, x) => [x.n.map((k) => [removeNote(s, k), acceptEdit(s, k)]), addNote(s, x.d, s.length >> 1, { kind: "todo", tag: "", text: "a\n%b", by: "" } as Parameters<typeof addNote>[3])]],
  ["Word", (s, x) => packed(toWord(s, x.d, { pics: new Map(), edits: x.n.filter((k) => k.kind === "edit"), tasks: x.n.filter((k) => k.kind === "todo"), track: true, id: "a", when: new Date(0) }).parts)],
  ["Markdown", (s, x) => toMarkdown(s, x.d, { keys: false, long: true, notes: x.n })], ["from Markdown", (s) => readMarkdown(s, { swap: new Map(), notes: true, cite: "natbib", top: "section", name: "a", keys: new Set() })],
  ["references", (s) => readBib(s).map(reference)], ["pasted references", (s) => leads(s)], ["table", (s) => [readTable(s), pastedTable("", s)]], ["graph", (s) => [readPlot(s), formula(s)?.(1)]],
  ["changes", (s) => [compare(sample, s), changesIn("a.tex", sample, s)]], ["files", (s) => takeApart("main.tex", s)], ["log", (s) => readLog(s, ["main.tex"])],
];
/** Says which part gave up or took too long, and on what. */
function run(s: string, most: number, bad: Map<string, string>) {
  let x: ReturnType<typeof read>;
  for (const [name, job] of jobs) {
    const t = performance.now();
    try { if (name === "read") x = read(s); else job(s, x!); } catch (e) { const k = `${name}: ${String((e as Error).stack).split("\n").slice(0, 3).join(" ")}`.slice(0, 300); if (!bad.has(k)) bad.set(k, JSON.stringify(s.slice(0, 300))); if (name === "read") return; continue; }
    const took = performance.now() - t, k = `${name} slow`;
    if (took > most && !bad.has(k)) bad.set(k, `${Math.round(took)} ms for ${s.length} letters: ${JSON.stringify(s.slice(0, 80))}`);
  }
}
/** Macros that each ask for the last one twice over: thirty of them print a thousand million letters. */
const DOUBLED = Array.from({ length: 30 }, (_, i) => `\\newcommand{\\z${String.fromCharCode(97 + (i % 26))}${i > 25 ? "z" : ""}}{${i ? `\\z${String.fromCharCode(97 + ((i - 1) % 26))}${i > 26 ? "z" : ""}`.repeat(2) : "ha"}}`).join("\n");
const report = (bad: Map<string, string>) => [...bad].map(([k, v]) => `${k}\n    ${v}`).join("\n");

describe("a paper that is broken", () => {
  it("is still read, whatever was typed into it", () => {
    const r = dice(7), bad = new Map<string, string>(), body = sample.replaceAll("\r\n", "\n");
    for (let i = 0; i < 90; i++) {
      let s = body;
      for (let k = 1 + Math.floor(r() * 5); k--; ) { const a = Math.floor(r() * s.length), n = r() < 0.4 ? Math.floor(r() * 60) : 0; s = s.slice(0, a) + BITS[Math.floor(r() * BITS.length)] + s.slice(a + n); }
      if (r() < 0.1) s = s.slice(0, Math.floor(r() * s.length));
      run(s, 3000, bad);
    }
    expect(report(bad)).toBe("");
  }, 60000);
  it("is still read when it is nothing but odd pieces", () => {
    const r = dice(11), bad = new Map<string, string>();
    for (let i = 0; i < 500; i++) {
      const s = Array.from({ length: 1 + Math.floor(r() * 14) }, () => (r() < 0.25 ? "word " : BITS[Math.floor(r() * BITS.length)])).join("");
      run(i % 2 ? s : `\\documentclass{article}\n\\begin{document}\n${s}\n\\end{document}\n`, 3000, bad);
    }
    expect(report(bad)).toBe("");
  }, 60000);
  it("doesn’t hold the app up when one thing is repeated thousands of times", () => {
    const bad = new Map<string, string>(), n = 1200;
    for (const b of [...BITS, "\\begin{itemize}\\item ", "\\textbf{a ", "$x$ ", "a, ", "a. ", "\\section{a}\n", "\\cite{a} ", "\\begin{a}\\end{b}", "| a ", "* ", "> ", "@a{", "- a\n", "((", "1+", "`", "**a ", "[a](", "\\begin{center}\n"]) run(`\\begin{document}\n${b.repeat(n)}\n\\end{document}`, 3000, bad);
    run(`${DOUBLED}\n\\begin{document}\nSo \\zdz and $\\zdz$.\n\\end{document}`, 3000, bad);
    run("\\newcommand{\\a}{\\b\\b}\n\\newcommand{\\b}{\\a\\a}\n\\newcommand{\\d}[1]{#1#1}\n\\begin{document}\nSo \\a, " + "\\d{".repeat(60) + "x" + "}".repeat(60) + " and $" + "\\d{".repeat(60) + "x" + "}".repeat(60) + "$.\n\\end{document}", 3000, bad);
    expect(report(bad)).toBe("");
  }, 120000);
});
