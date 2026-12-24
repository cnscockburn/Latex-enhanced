import nspell from "nspell";
import gbAff from "../node_modules/dictionary-en-gb/index.aff?raw";
import gbDic from "../node_modules/dictionary-en-gb/index.dic?raw";
import usAff from "../node_modules/dictionary-en/index.aff?raw";
import usDic from "../node_modules/dictionary-en/index.dic?raw";
import { expect, it } from "vitest";
import { certain, SLIPS } from "../src/slips";
import { leaning, Speller, tokens, tongue } from "../src/words";

const gb = nspell(gbAff, gbDic), us = nspell(usAff, usDic), british = new Speller(gb, us), american = new Speller(us, gb);
const wrong = (s: Speller, list: string) => list.split(" ").filter((w) => s.check(w));

it("catches real slips", () => {
  const slips = "teh recieve occured seperate definately accomodate intergrated intergrate recuring misstake untill preceeding dependance enviroment goverment wich neccessary arguement remeber informations evidences";
  expect(wrong(british, slips)).toEqual(slips.split(" ").filter((w) => w !== "dependance" || british.check(w)));
  expect(wrong(american, slips).length).toBeGreaterThan(18);
});
it("knows how papers' words are built", () => {
  const fine = "subtask subtasks metacognitive definitional definitionally entailments accuracies operationalised orthogonalisation detrending naïve preprint dyads unstandardised underpowered misallocation ANOVA LLMs arXiv VanLehn Spearman’s behavioural strata’s estimand";
  expect(wrong(british, fine)).toEqual([]);
});
it("tells British from American", () => {
  expect(["colour", "behavior", "organise", "modeling", "analyze"].map((w) => british.check(w))).toEqual([0, 2, 0, 2, 2]);
  expect(["colour", "behavior", "organise", "modeling", "analyze"].map((w) => american.check(w))).toEqual([2, 0, 2, 0, 0]);
  expect(british.suggest("behavior")[0]).toBe("behaviour");
});
it("suggests the likeliest word first", () => {
  expect(["teh", "recieve", "occured", "seperate", "Seperate"].map((w) => british.suggest(w)[0])).toEqual(["the", "receive", "occurred", "separate", "Separate"]);
});
it("picks out the words worth checking", () => {
  expect(tokens("Pre-trained by Zzyx et al. on H\ufffc and GPT4, see example.org; and/or don’t.").map((t) => t.word)).toEqual(["trained", "by", "et", "al", "on", "and", "see", "and", "or", "don’t"]);
});
it("tells which way a paper already spells", () => {
  expect(leaning("the colour organisation behaviour model".split(" "), british, american)).toBe("british");
  expect(leaning("the color organization behavior analyze labour".split(" "), british, american)).toBe("american");
  expect(leaning("the model works".split(" "), british, american)).toBeNull();
});
it("reads the paper's own language", () => {
  expect(tongue("\\usepackage[british]{babel}")).toBe("british");
  expect(tongue("\\usepackage[french,main=american]{babel}")).toBe("american");
  expect(tongue("\\usepackage[ngerman]{babel}")).toBe("none");
  expect(tongue("% \\usepackage[ngerman]{babel}\n\\usepackage{graphicx}")).toBeNull();
});

it("corrects only what has one answer", () => {
  const book = { correct: (w: string) => ["receive", "occurring", "from", "form", "planning", "planing", "network"].includes(w), suggest: () => [] };
  expect(certain("teh", book)).toBe("the"); expect(certain("Teh", book)).toBe("The"); expect(certain("TEH", book)).toBeNull();
  expect(certain("netwrok", book)).toBe("network"); expect(certain("occuring", book)).toBe("occurring");
  expect(certain("logits", book)).toBeNull(); expect(certain("Netwrok", book)).toBeNull();
});
it("lists only real slips, with real words for them", () => {
  for (const [bad, good] of SLIPS) for (const w of good.split(" ")) { expect(british.check(w) !== 1 || american.check(w) !== 1, w).toBe(true); expect(gb.correct(bad) || us.correct(bad), bad).toBe(false); }
});
