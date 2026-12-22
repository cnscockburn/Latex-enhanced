import { EditorState } from "@codemirror/state";
import { expect, it } from "vitest";
import { add, linked, move, nameFor, pathFor, placeOf, rowsOf, split, supply, takeOut, type Spot } from "../src/arrange";
import { parse } from "../src/parse";
import type { Change } from "../src/plot";
import { assemble, takeApart } from "../src/project";
import { survey } from "../src/survey";

const files: Record<string, string> = { "a.tex": "\\section{One}\\label{s:1}\nText.\n\\input{deep}\n", "deep.tex": "\\subsection{Deep}\nMore.\n", "b.tex": "\\section{Two}\nText, no newline at end" };
const main = "\\documentclass{article}\n\\begin{document}\nHello.\n\n\\input{a}\n\\input{b}\n\n\\section{Here}\nIn main.\n\n\\section{Last}\nAlso in main, see \\ref{s:1} and \\ref{gone}.\n\n\\bibliography{r}\n\\end{document}\n";
const open = async () => (await assemble("main.tex", new TextEncoder().encode(main), { read: async (p) => (files[p] ? new TextEncoder().encode(files[p]) : null) })).doc;
const look = (t: string) => ({ d: parse(t), ...survey(t, parse(t), "main.tex", []) });
const run = (t: string, c: Change[] | string | null) => { if (!Array.isArray(c)) throw new Error(String(c)); return EditorState.create({ doc: t }).update({ changes: c }).state.doc.toString(); };
const names = (t: string) => look(t).sheets.filter((s) => s.kind === "tex").map((s) => `${"-".repeat(s.depth)}${s.title || "top"}${s.part ? "*" : ""}`);
const root = (t: string) => takeApart("main.tex", t).get("main.tex")!;

it("lists files and the sections that have none", async () => expect(names(await open())).toEqual(["top", "One", "-Deep", "Two", "Here*", "Last*"]));
it("moves a file, taking what is inside it", async () => {
  const t = await open(), { d, sheets } = look(t), to = (i: number, row: number, side: Spot["side"]) => run(t, move(t, d, sheets, i, { row, side }));
  const m = to(1, 3, "past");
  expect(names(m)).toEqual(["top", "Two", "One", "-Deep", "Here*", "Last*"]);
  expect(root(m)).toBe(main.replace("\\input{a}\n\\input{b}\n", "\\input{b}\n\\input{a}\n"));
  for (const [p, x] of Object.entries(files)) expect(takeApart("main.tex", m).get(p)).toBe(x);
  expect(names(to(3, 1, "after"))).toEqual(["top", "One", "-Two", "-Deep", "Here*", "Last*"]);
  expect(names(to(2, 5, "past"))).toEqual(["top", "One", "Two", "Here*", "Last*", "-Deep"]);
  expect(move(t, d, sheets, 1, { row: 1, side: "past" })).toBeNull();
  expect(move(t, d, sheets, 1, { row: 2, side: "past" })).toBeNull();
});
it("moves a section of the main file, never past the bibliography", async () => {
  const t = await open(), { d, sheets } = look(t);
  expect(names(run(t, move(t, d, sheets, 5, { row: 1, side: "before" })))).toEqual(["top", "Last*", "One", "-Deep", "Two", "Here*"]);
  const m = root(run(t, move(t, d, sheets, 4, { row: 5, side: "past" })));
  expect(m.indexOf("{Here}")).toBeGreaterThan(m.indexOf("{Last}"));
  expect(m.indexOf("{Here}")).toBeLessThan(m.indexOf("\\bibliography"));
});
it("adds, splits off and takes out files", async () => {
  const t = await open(), { d, sheets } = look(t), n = nameFor("New Part", "main.tex", sheets, new Set(["new-part.tex"]));
  expect(n.path).toBe("new-part-2.tex");
  const made = run(t, add(t, placeOf(t, d, sheets, { row: 1, side: "past" })!, linked(n.arg, n.path, "\\section{New Part}\n")));
  expect(names(made)).toEqual(["top", "One", "-Deep", "New Part", "Two", "Here*", "Last*"]);
  expect(takeApart("main.tex", made).get("new-part-2.tex")).toBe("\\section{New Part}\n");
  expect(root(made)).toBe(main.replace("\\input{a}\n", "\\input{a}\n\\input{new-part-2}\n"));
  const cut = run(t, split(t, sheets[4], "here", "here.tex"));
  expect(names(cut)).toEqual(["top", "One", "-Deep", "Two", "Here", "Last*"]);
  expect(takeApart("main.tex", cut).get("here.tex")).toBe("\\section{Here}\nIn main.\n");
  expect(root(cut)).toBe(main.replace("\\section{Here}\nIn main.\n", "\\input{here}\n"));
  expect(root(run(t, takeOut(sheets[1])))).toBe(main.replace("\\input{a}\n", ""));
  expect(rowsOf(look(run(t, takeOut(sheets[1]))).sheets)).toBe(4);
});
it("fills in a missing file and checks names", () => {
  const t = "\\begin{document}\n% \\input{x}\n\\input{parts/x}\n\\end{document}\n", s = run(t, supply(t, "main.tex", "parts/x.tex", "Hi\n"));
  expect(takeApart("main.tex", s)).toEqual(new Map([["parts/x.tex", "Hi\n"], ["main.tex", t]]));
  expect(pathFor("a/b.tex", "sub/main.tex")).toEqual({ arg: "a/b", path: "sub/a/b.tex" });
  for (const bad of ["../x", "a}b", "", "/x", "a//b"]) expect(pathFor(bad, "main.tex")).toBeNull();
});
it("says what looks wrong", () => {
  const fig = (n: string) => `\\begin{figure}\n\\caption{${n}}\\label{f:${n}}\n\\end{figure}\n`, t = `\\begin{document}\n\\section{A}\nSee \\ref{f:b}, \\ref{f:a}, \\ref{none} % \\ref{hidden}\n${fig("a")}${fig("b")}${fig("c")}${fig("d")}As Figure 4 shows.\n\\end{document}\n`;
  expect(look(t).issues.map((i) => i.text)).toEqual(["Figure 2 is mentioned before Figure 1", "Points to “none”, which doesn’t exist", "Figure 3 is never mentioned", "Figure 4 is mentioned by a typed number, which won’t follow if it moves"]);
});
