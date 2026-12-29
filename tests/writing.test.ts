import { expect, it } from "vitest";
import { flagsIn, reading } from "../src/flags";
import { parse } from "../src/parse";
import { seen } from "../src/seen";
import { passive } from "../src/writing";

const wrap = (s: string) => `\\documentclass{article}\n\\begin{document}\n${s}\n\\end{document}\n`;
const flags = (s: string) => { const t = wrap(s), d = parse(t); return flagsIn(t, d, seen(t, d)).map((f) => [f.rule, f.words, f.fix]); };
const kinds = (s: string) => flags(s).map((f) => f[0]);

it("knows when a sentence doesn’t say who did it", () => {
  for (const s of ["The samples were heated to 40 degrees.", "The effect has been carefully measured.", "Each value can be found by hand."]) expect(passive(s), s).toBe(true);
  for (const s of ["We heated the samples.", "The model is based on this.", "We show that the samples were heated.", "The result is interesting.", "The variables are correlated.", "The method is limited by noise."]) expect(passive(s), s).toBe(false);
});
it("flags the passive only where it piles up", () => {
  const three = "The samples were heated. The water was removed. The mass was recorded.";
  expect(kinds(three)).toEqual(["passive"]);
  expect(kinds("The samples were heated. We removed the water. The mass was recorded.")).toEqual([]);
  expect(kinds(`\\section{Methods}\n${three}`)).toEqual([]);
});
it("puts verbs back in place of nouns", () => {
  expect(flags("We performed an analysis of the data.")).toEqual([["noun", "performed an analysis of", "analysed"]]);
  expect(flags("We conducted a detailed comparison of the two.")).toEqual([["noun", "conducted a detailed comparison of", undefined]]);
  expect(flags("We hope to carry out an assessment of the damage.")).toEqual([["noun", "to carry out an assessment of", "to assess"]]);
  expect(flags("We standardized it and performed an analysis of the data.")[0][2]).toBe("analyzed");
  expect(kinds("The analysis of variance is old. This made the selection of a model hard.")).toEqual(["noun"]);
});
it("shortens openings that say nothing", () => {
  expect(flags("It is important to note that the model fails.")).toEqual([["wordy", "It is important to note that the", "The"]]);
  expect(flags("Prior to this, we utilised a pump.").map((f) => f[2])).toEqual(["Before", "used"]);
  expect(kinds("There are many models that fail here.")).toEqual(["there"]);
  expect(kinds("There are no models that work. We know there are three reasons that matter. There is evidence that it fails.")).toEqual([]);
});
it("flags caution that is said twice, and sentences that begin alike", () => {
  expect(flags("This may possibly be true.")).toEqual([["hedge", "may possibly", undefined]]);
  expect(kinds("The results suggest that this could perhaps be seen elsewhere.")).toEqual(["hedge"]);
  expect(kinds("This might be true. In May we met.")).toEqual([]);
  expect(kinds("This helps. This works. This lasts.")).toEqual(["opening"]);
  expect(kinds("The model helps. The pump works. The data last.")).toEqual([]);
  expect(kinds("We ran. We sat. We slept.")).toEqual([]);
});
it("finds dense sentences and long paragraphs", () => {
  expect(kinds("The implementation of the assessment required coordination, documentation and standardisation of the evaluation in each organisation.")).toEqual(["dense"]);
  expect(kinds("The implementation of the pump took us a week, and we then ran it for a month in the cold.")).toEqual([]);
  const many = Array.from({ length: 30 }, (_, i) => `Pump number ${i} ran in the cold for ${i} days in all.`.replace("Pump", i % 2 ? "Pump" : "Motor")).join(" ");
  expect(kinds(many)).toEqual(["para"]);
});
it("measures the sentences of each section, with those inside it", () => {
  const s = wrap("\\section{One}\nWe ran the pump. We ran the other pump twice.\n\n\\subsection{In}\nThis pump ran for a week.\n\n\\section{Two}\nIt ran well again.");
  const d = parse(s), r = reading(d, seen(s, d));
  expect(r.map((k) => [d.regions[k.region].title, k.lengths.map((l) => l.n), k.usual])).toEqual([["One", [4, 6, 6], 6], ["Two", [4], 4]]);
});
