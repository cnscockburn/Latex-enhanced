/**
 * Flags about style: sentences and paragraphs that are correct, but hard to read. It knows only the words, not the LaTeX.
 * Papers need long words, the passive and careful claims, so each is flagged only where it piles up.
 */
import type { Span } from "./parse";

export type Style = "dense" | "passive" | "noun" | "there" | "hedge" | "opening" | "para";
export interface Turn extends Span { rule: Style; say: string; fix?: string }
export const wordsIn = (t: string) => t.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];

const PART = "(?:\\p{L}{2,}ed|made|done|given|taken|shown|seen|found|known|held|kept|built|drawn|chosen|written|driven|thought|brought|taught|sent|set|put|cut|read|run|led|left|lost|met|paid|told|understood|undertaken|begun|broken|grown|hidden|laid|won|split|fed|bound|sought)";
/** Words after “is” that describe something, and don’t say what was done to it. */
const DESCRIBES = /^(?:interested|concerned|related|unrelated|limited|unlimited|supposed|tired|aged|indeed|need|needed|detailed|complicated|sophisticated|advanced|skewed|left|set|embed|speed|biased|unbiased|mixed|fixed|closed|crowded|distributed|correlated|uncorrelated|based|located|composed|involved|dedicated|committed|motivated|worried|pleased|surprised)$/i;
const BE = new RegExp(`(?<![\\p{L}'’-])(?:is|are|was|were|been|being|be)\\s+(?:(?:not|also|then|first|often|never|always|\\p{L}+ly)\\s+)?(${PART})(?![\\p{L}'’-])`, "iu");
const DOES = /\b(?:is|are|was|were|be|been|has|have|had|do|does|did|can|could|will|would|may|might|must|should|shall|shows?|showed|found|made|suggests?|suggested|means|makes|gives|gave|leads|became|remains?|seems?|we|i)\b/iu;
/** Whether the main thing a sentence says is in the passive. */
export function passive(said: string): boolean {
  const m = BE.exec(said); if (!m || DESCRIBES.test(m[1])) return false;
  // “has been measured” and “can be measured” begin a word earlier.
  return !DOES.test(said.slice(0, m.index).replace(/\b(?:has|have|had|can|could|will|would|may|might|must|should|shall)(?:\s+\p{L}+ly|\s+not|\s+also)?\s*$/iu, ""));
}

const ABSTRACT = /^\p{L}{4,}(?:tion|sion|ment|ance|ence|ity|ness|ism)s?$/iu;
const PLAIN = new Set("section equation question position figure sentence science sentences document comment element experiment moment difference reference evidence distance instance section sections equations experiments differences references elements".split(" "));
const HEDGE = /\b(?:may|might|could|perhaps|possibly|probably|potentially|presumably|arguably|seems?|seemed|appears? to|appeared to|suggests?|suggested|likely|somewhat|tends? to|tended to)\b/giu;
const STACKED = /\b(?:may|might|could) (?:possibly|potentially|perhaps|conceivably|probably)\b|\b(?:seems?|appears?|seemed|appeared) (?:to (?:possibly|potentially|perhaps) |likely |possibly |potentially )/giu;
/** Nouns made from a verb: the verb in the past, as it is said now, and as it is after “to”. */
const NOUNS: Record<string, [string, string]> = {
  analysis: ["analysed", "analyse"], comparison: ["compared", "compare"], assessment: ["assessed", "assess"], investigation: ["investigated", "investigate"], examination: ["examined", "examine"], evaluation: ["evaluated", "evaluate"],
  measurement: ["measured", "measure"], measurements: ["measured", "measure"], calculation: ["calculated", "calculate"], estimation: ["estimated", "estimate"], simulation: ["simulated", "simulate"], description: ["described", "describe"], review: ["reviewed", "review"], observation: ["observed", "observe"], observations: ["observed", "observe"], replication: ["replicated", "replicate"], classification: ["classified", "classify"], selection: ["selected", "select"],
};
const NOUN = new RegExp(`\\b(performed|conducted|undertook|made|carried out|provided|gave|(?:to |will |can |could |should |must |we |they )(?:perform|conduct|undertake|make|carry out|provide|give)) (?:(?:an?|the) )?(\\p{L}+ )?(${Object.keys(NOUNS).join("|")}) of (?=\\p{L}|\\ufffc)`, "giu");
const DONE = new RegExp(`\\b(${Object.keys(NOUNS).join("|")}) of [^.,;]{3,60}? (?:was|were) (?:then |also )?(?:performed|conducted|undertaken|carried out|made)\\b`, "giu");
const COUNT = ["", "", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** `parts` is where its sentences are, and `usual` how many words this paper has in a paragraph. */
export function turnsIn(t: string, parts: Span[], o: { /** Where the passive is usual, such as a section on methods. */ methods?: boolean; /** Spelt “analyze”. */ us?: boolean; long: (p: Span) => boolean; /** Words this paper uses often enough to be its own terms. */ terms?: ReadonlySet<string>; usual?: number }): Turn[] {
  const out: Turn[] = [], say = parts.map((p) => t.slice(p.from, p.to)), spelt = (w: string) => (o.us ? w.replace("analys", "analyz") : w);
  parts.forEach((p, i) => {
    const said = say[i], all = wordsIn(said), heavy = [...new Set(all.filter((w) => ABSTRACT.test(w) && !PLAIN.has(w.toLowerCase()) && !o.terms?.has(w.toLowerCase())).map((w) => w.toLowerCase()))];
    if (!o.long(p) && all.length >= 14 && heavy.length >= 5 && heavy.length / all.length >= 0.2) out.push({ ...p, rule: "dense", say: `${heavy.length} abstract nouns in ${all.length} words, such as “${heavy[0]}” and “${heavy[1]}”. Use verbs for some of them` });
    const there = /^(?:However, |Moreover, |In addition, |Also, )?There (?:are|were|have been) (?!no\b|not\b|also\b)((?:\p{L}+ ){1,4}?\p{L}+s)(?: \ufffc)? (?:that|which|who) (?=\p{L})/u.exec(said);
    if (there && !/\b(?:reasons|ways|times|signs|chances|cases|grounds|fears|claims|reports|doubts)$/.test(there[1])) out.push({ from: p.from, to: p.from + there[0].trimEnd().length, rule: "there", say: `Start with “${there[1][0].toUpperCase()}${there[1].slice(1)}” and leave out “there are”` });
    STACKED.lastIndex = 0; const two = STACKED.exec(said), hedges = said.match(HEDGE) ?? [];
    if (two) out.push({ from: p.from + two.index, to: p.from + two.index + two[0].trimEnd().length, rule: "hedge", say: "Both words say it is uncertain. One is enough" });
    else if (hedges.length >= 3) out.push({ ...p, rule: "hedge", say: `“${hedges.slice(0, 3).join("”, “")}” in one sentence. One or two may be enough` });
  });
  for (const m of t.matchAll(NOUN)) {
    const [past, now] = NOUNS[m[3].toLowerCase()], lead = /^(to|will|can|could|should|must|we|they) /i.exec(m[1])?.[0] ?? "", verb = spelt(lead ? now : past), cap = (w: string) => (/^\p{Lu}/u.test(m[0]) ? w[0].toUpperCase() + w.slice(1) : w);
    out.push({ from: m.index, to: m.index + m[0].trimEnd().length, rule: "noun", say: `“${verb}” says the same`, ...(m[2] ? {} : { fix: cap(lead + verb) }) });
  }
  for (const m of t.matchAll(DONE)) if (!out.some((f) => f.rule === "noun" && f.from < m.index + m[0].length && f.to > m.index)) out.push({ from: m.index, to: m.index + m[0].length, rule: "noun", say: `Say what was ${spelt(NOUNS[m[1].toLowerCase()][0])}, without “${m[1].toLowerCase()} of”` });
  /** Runs of sentences one after another that share something. */
  const run = (key: (i: number) => string | null, least: (k: string) => number, tell: (n: number, k: string) => Omit<Turn, "from" | "to">, to: (i: number) => number) => {
    for (let i = 0; i < parts.length; ) { const k = key(i); let j = i + 1; while (k !== null && j < parts.length && key(j) === k) j++; if (k !== null && j - i >= least(k)) out.push({ from: parts[i].from, to: to(i), ...tell(j - i, k) }); i = j; }
  };
  run((i) => (passive(say[i]) ? "" : null), () => (o.methods ? 6 : 3), (n) => ({ rule: "passive", say: `${COUNT[n] ?? n} sentences in a row don’t say who did it. Name who did in some of them, such as “we”` }), (i) => parts[i].to);
  run((i) => { const w = wordsIn(say[i].split(/[,;:]/)[0]).slice(0, 2); // “Table 1 …, Table 2 …” is a list, and meant to be alike.
    return w.length < 2 || say[i][0] === "\ufffc" || /^\S+\s*(?:\ufffc|\d)/.test(say[i]) ? null : /^(?:the|an?|in|for|it|if|to|at|on|as|with)$/i.test(w[0]) ? w.join(" ") : w[0]; }, (k) => (/^(?:We|I|They|He|She)$/.test(k) ? 4 : 3), (n, k) => ({ rule: "opening", say: `${COUNT[n] ?? n} sentences in a row begin with “${k}”` }), (i) => parts[i].to);
  const n = wordsIn(t).length;
  if (parts.length > 4 && n > Math.max(250, 2 * (o.usual ?? 0))) out.push({ ...parts[0], rule: "para", say: `This paragraph has ${n} words. See if it can be divided` });
  return out;
}
