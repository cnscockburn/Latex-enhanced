/**
 * Editing flags: things worth a second look, worked out on this computer from the words a reader sees.
 * They are never written in the paper unless you add one to your tasks. A false alarm is worse than a miss,
 * so each rule only speaks when it is nearly sure.
 */
import type { Doc, Span } from "./parse";
import type { Stretch } from "./seen";
import { THING } from "./seen";
import { turnsIn, wordsIn as words, type Style } from "./writing";

export type Rule = "gap" | "twice" | "loose" | "dangling" | "source" | "long" | "wordy" | "mixed" | "short" | "again" | Style;
export interface Flag extends Span {
  rule: Rule; /** What is wrong with these words. */ say: string; /** The words, for showing and for remembering. */ words: string;
  /** What to write instead, when it is certain. */ fix?: string;
}
/** Each kind of flag: its name, what it finds, and the kind of task it becomes. */
export const RULES: Record<Rule, { name: string; what: string; tag: string }> = {
  gap: { name: "Left to fill in", what: "“TBC”, “??”, “[citation needed]” and similar", tag: "expand" }, twice: { name: "Repeated words", what: "The same word twice in a row", tag: "reword" },
  loose: { name: "Unfinished sentences", what: "Paragraphs that stop without a full stop, and sentences such as “Although it was small.”", tag: "reword" },
  dangling: { name: "Dangling openings", what: "“Using a survey, the results show…”, where the results didn’t use the survey", tag: "reword" },
  source: { name: "Claims with no reference", what: "“Previous studies have shown” with nothing cited", tag: "source" }, again: { name: "Repeated sentences", what: "The same sentence in two places", tag: "reword" },
  mixed: { name: "Spelt two ways", what: "“nonlinear” and “non-linear” in one paper", tag: "reword" }, short: { name: "Abbreviations never spelt out", what: "Capital letters used more than once with no explanation", tag: "expand" },
  long: { name: "Long sentences", what: "Sentences much longer than the others in this paper", tag: "reword" }, wordy: { name: "Shorter wording", what: "“in order to” instead of “to”, and similar", tag: "reword" },
  dense: { name: "Dense sentences", what: "Many abstract nouns in one sentence, such as “implementation” and “assessment”", tag: "reword" }, noun: { name: "Nouns in place of verbs", what: "“performed an analysis of” instead of “analysed”", tag: "reword" },
  passive: { name: "Passive sentences in a row", what: "Three or more that don’t say who did it, or six in a section on methods", tag: "reword" }, there: { name: "“There are” openings", what: "“There are many studies that show” instead of “Many studies show”", tag: "reword" },
  hedge: { name: "Repeated caution", what: "“may possibly”, or three such words in one sentence", tag: "reword" }, opening: { name: "Sentences that begin alike", what: "Three or more in a row with the same first word", tag: "reword" }, para: { name: "Long paragraphs", what: "Over 250 words, and twice as long as the others", tag: "reword" },
};
/** Flags about style: the sentence is correct, and could be easier to read. */
export const STYLE: ReadonlySet<Rule> = new Set<Rule>(["long", "wordy", "dense", "noun", "passive", "there", "hedge", "opening", "para"]);
/** The limit for a paper with too few sentences to judge by. */
export const LONG = 45;
/** How much a sentence asks of its reader, in words. Brackets can be skipped, and a semicolon or colon is a place to pause. */
export function weight(said: string): number {
  const parts = said.replace(/\([^()]*\)/g, " ").split(/[;:]\s/).map((p) => words(p).length), most = Math.max(...parts);
  return Math.round(most + (parts.reduce((a, b) => a + b, 0) - most) / 2);
}
/** Where long begins for one paper: well above its usual sentence, allowing for how much its sentences vary. */
export function longFor(all: number[]): number {
  if (all.length < 20) return LONG;
  const mid = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)], usual = mid(all), spread = 1.48 * mid(all.map((n) => Math.abs(n - usual)));
  return Math.round(Math.min(60, Math.max(35, usual + 2.5 * spread)));
}
const VERB = /\b(?:is|are|was|were|be|been|has|have|had|do|does|did|can|could|will|would|may|might|must|should|shall|\p{L}{3,}ed|show|shows|found|made|led|gave|became|remains?|seems?|suggests?|means|makes|gives|leads|needs?|requires?|occurs?|exists?|holds?|varies|depends)\b/giu;
const FRAGMENT = /^(?:Which (?:is|was|are|were|means|meant|can|could|may|might|has|had|shows|showed|suggests|makes|made|leads|led|gives|gave|in turn|also)\b|Such as\b|Whereas\b|Although\b|Though\b|Because\b|Whilst\b|While\b)/;
const CUT = /\b(?:the|an|and|or|but|because|whose|than|its|their|our|my)[.]$/i;
const DANGLE = /^(?:Using|Comparing|Looking at|Applying|Analysing|Analyzing|Examining|Having \p{L}+ed|(?:After|When|By|While) \p{L}{3,}ing) [^,.]{3,70}, (?:it (?:is|was|has|can|could)|there (?:is|was|are|were)|((?:the|these|our) (?:results?|data|findings|table|figure|effect|difference|differences|evidence)) (?!of|from|in|for))/u;
const WORDY: [RegExp, string][] = [
  [/\bin order to\b/gi, "to"], [/\bdue to the fact that\b/gi, "because"], [/\bdespite the fact that\b/gi, "although"], [/\bin spite of the fact that\b/gi, "although"], [/\bat this point in time\b/gi, "now"], [/\bin the event that\b/gi, "if"],
  [/\bthe (?:vast )?majority of\b/gi, "most"], [/\ba (?:large|great) number of\b/gi, "many"], [/\b(?:has|have) the ability to\b/gi, "can"], [/\bfor the purposes? of\b/gi, "for"], [/\bwith regards? to\b/gi, "about"], [/\bin close proximity to\b/gi, "near"], [/\ba sufficient (?:number|amount) of\b/gi, "enough"],
  [/\bprior to\b/gi, "before"], [/\bsubsequent to\b/gi, "after"], [/\b(?:is|are) able to\b/gi, "can"], [/\bin the absence of\b/gi, "without"], [/\bwith the exception of\b/gi, "except"], [/\beach and every\b/gi, "every"], [/\bend results?\b/gi, "result"], [/\bpast history\b/gi, "history"], [/\babsolutely essential\b/gi, "essential"],
  [/\butili[sz]e\b/gi, "use"], [/\butili[sz]es\b/gi, "uses"], [/\butili[sz]ed\b/gi, "used"], [/\butili[sz]ing\b/gi, "using"],
];
/** Openings that can go. The word after them becomes the first. */
const EMPTY = /\b(?:it (?:is|should be|must be) (?:important|interesting|worth|worthwhile)(?: to)? (?:note|noting|mention|mentioning) that|it (?:should|must) be (?:noted|mentioned|emphasi[sz]ed) that|it is (?:clear|obvious) that|needless to say,) (\p{L}[\p{L}'’-]*)/giu;
const CLAIM = /\b(?:(?:previous|prior|earlier|recent|past|existing|many|several|numerous|some|most|various) (?:studies|research|work|authors|researchers|papers|experiments|scholars) (?:has|have|had|show|suggest|find|found|report|argue|indicate|demonstrate)\w*|(?:studies|research|evidence) (?:has |have )?(?:consistently |repeatedly |often )?(?:show[ns]?|suggests?|suggested|indicates?|found|demonstrated?)|it (?:is|has been) (?:well|widely|generally|commonly) (?:known|accepted|established|believed|recogni[sz]ed)|it has (?:long |often |repeatedly )?been (?:shown|argued|suggested|reported|demonstrated|found))\b/i;
const MINE = /\b(?:our|this|these|the present|my|here|we)\b/i;
const GAPS = /\b(?:TBC|TBD|TODO|FIXME|XXX+|XX+%?)(?![\w])|\?\?+|\[(?:citation needed|citation|cite|ref|refs|reference|insert[^\]]{0,40}|add[^\]]{0,40}|\.\.\.|…|xx+)\]|\blorem ipsum\b/gi;
/** Said twice on purpose, or names. */
const PAIRS = new Set(["that", "had", "is", "her", "very", "so", "no", "bye", "in", "on"]);
const KNOWN = new Set("UK US USA EU UN DNA RNA PDF GPS NASA NATO AIDS HIV TV PC CPU GPU RAM HTML HTTP URL USB PHD BSC MSC MA BBC IBM OK AM PM AD BC CE BCE GMT UTC ISO IEEE ACM ID IQ CEO VAT DOI ISBN COVID ASCII LED FAQ DIY".split(" "));

/** Where the sentences of a passage are. */
export function sentences(t: string): Span[] {
  const out: Span[] = [];
  let a = 0;
  for (const m of t.matchAll(/[.!?][)'’”]*\s+(?=[“‘(]?[\p{Lu}\d\ufffc])/gu)) {
    if (/(?:\b(?:e\.g|i\.e|et al|cf|vs|Fig|Figs|Eq|Eqs|Sec|Ref|Dr|Mr|Mrs|Ms|Prof|St|No|approx|ca|pp?|vol|ed|eds)|(?:^|[\s.])\p{Lu})$/u.test(t.slice(Math.max(0, m.index - 12), m.index))) continue;
    const b = m.index + m[0].length; out.push({ from: a, to: b }); a = b;
  }
  out.push({ from: a, to: t.length });
  return out.map(({ from, to }) => { while (from < to && /\s/.test(t[from])) from++; while (to > from && /\s/.test(t[to - 1])) to--; return { from, to }; }).filter((x) => x.to > x.from);
}

export interface Reading { region: number; /** Each sentence: where it is, and how many words it has. */ lengths: { at: number; n: number }[]; /** The usual number of words in one. */ usual: number }
const middle = (l: number[]) => { const s = [...l].sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : Math.round(((s[k - 1] ?? 0) + (s[k] ?? 0)) / 2); };
/** How long the sentences are, section by section. Sections inside another count with it. */
export function reading(d: Doc, all: Stretch[]): Reading[] {
  const by = new Map<number, Reading["lengths"]>();
  for (const x of all) if (x.where === "text" && x.at.length) {
    const path = d.regions[x.region]?.path ?? [0], top = path[1] ?? path[0];
    if (d.wraps.some((w) => /^h[1-3]$/.test(w.style) && w.from <= x.at[0] && x.at[0] < w.to)) continue;
    for (const { from, to } of sentences(x.text)) { const n = words(x.text.slice(from, to)).length; if (n > 3) by.set(top, [...(by.get(top) ?? []), { at: x.at[from], n }]); }
  }
  return [...by].map(([region, l]) => ({ region, lengths: l.sort((a, b) => a.at - b.at), usual: middle(l.map((k) => k.n)) })).sort((a, b) => a.region - b.region);
}

export function flagsIn(s: string, d: Doc, all: Stretch[]): Flag[] {
  const out: Flag[] = [], heads = d.wraps.filter((w) => /^h[1-3]$/.test(w.style)), m = /\\begin\{abstract\}[^]*?\\end\{abstract\}/.exec(s.slice(d.bodyFrom, d.bodyTo)), abs = m ? { from: d.bodyFrom + m.index, to: d.bodyFrom + m.index + m[0].length } : { from: -1, to: -1 };
  const cites = d.objs.filter((o) => o.kind === "cite" || o.kind === "note");
  const body = all.filter((x) => (x.where === "text" || x.where === "caption" || x.where === "note") && x.at.length && !heads.some((h) => h.from <= x.at[0] && x.at[0] < h.to));
  const add = (x: Stretch, a: number, b: number, rule: Rule, say: string, fix?: string) => {
    if (x.odd.some((o) => o.from < b && o.to > a)) return;
    let clean = true;
    for (let i = a + 1; i < b; i++) if (x.at[i] !== x.to[i - 1] && x.at[i] !== x.at[i - 1]) clean = false;
    out.push({ from: x.at[a], to: x.to[b - 1], rule, say, words: x.text.slice(a, b).replaceAll(THING, "…"), ...(clean && fix !== undefined ? { fix } : {}) });
  };
  const like = (was: string, now: string) => (/^\p{Lu}/u.test(was) ? now[0].toUpperCase() + now.slice(1) : now);
  const loads = new Map<string, number>();
  for (const x of body) if (x.where === "text") for (const { from, to } of sentences(x.text)) { const said = x.text.slice(from, to), n = words(said).length; if (n > 3) loads.set(`${x.at[from]}`, weight(said)); }
  const all_ = [...loads.values()], limit = longFor(all_), usual = [...all_].sort((a, b) => a - b)[Math.floor(all_.length / 2)] ?? 0;
  const us = (s.match(/\p{L}(?:iz|yz)(?:ed|es?|ing|ation)\b/gu)?.length ?? 0) > (s.match(/\p{L}(?:is|ys)(?:ed|ing|ation)\b/gu)?.length ?? 0), paras = body.filter((x) => x.where === "text").map((x) => words(x.text).length).filter((n) => n > 20);
  const often = new Map<string, number>(); for (const x of body) for (const w of words(x.text)) often.set(w.toLowerCase(), (often.get(w.toLowerCase()) ?? 0) + 1);
  const terms = new Set([...often].filter(([, n]) => n > 4).map(([w]) => w));
  const seenBefore = new Set<string>(), shut = new Map<string, { x: Stretch; a: number; b: number; w: string }[]>(), caps = new Map<string, { x: Stretch; a: number; b: number }[]>(), told = new Set<string>();
  for (const x of body) {
    const t = x.text, inAbs = abs.from <= x.at[0] && x.at[0] < abs.to;
    for (const g of t.matchAll(GAPS)) add(x, g.index, g.index + g[0].length, "gap", "This still needs filling in");
    for (const g of t.matchAll(/(?<![\p{L}\p{N}'’-])(\p{L}+)(\s+)(\1)(?![\p{L}\p{N}'’-])/giu)) if (!PAIRS.has(g[1].toLowerCase()) && g[1].length > 1 && (g[1] === g[3] ? !/^\p{Lu}/u.test(g[1]) : /^\p{Ll}/u.test(g[3]))) add(x, g.index, g.index + g[0].length, "twice", `“${g[3]}” is written twice`, g[1]);
    for (const [re, now] of WORDY) for (const g of t.matchAll(re)) add(x, g.index, g.index + g[0].length, "wordy", `“${now}” says the same`, like(g[0], now));
    for (const g of t.matchAll(EMPTY)) add(x, g.index, g.index + g[0].length, "wordy", "The sentence says the same without this", like(g[0], g[1]));
    for (const g of t.matchAll(/(?<![\p{L}\p{N}-])\p{L}{2,}(?:-\p{L}{3,})?(?![\p{L}\p{N}-])/gu)) { const k = g[0].replace("-", "").toLowerCase(); if (k.length < 6) continue; const l = shut.get(k) ?? []; l.push({ x, a: g.index, b: g.index + g[0].length, w: g[0].toLowerCase() }); shut.set(k, l); }
    for (const g of t.matchAll(/(?<![\p{L}\p{N}-])\p{Lu}{3,6}(?=s?(?![\p{L}\p{N}-]))/gu)) { const l = caps.get(g[0]) ?? []; l.push({ x, a: g.index, b: g.index + g[0].length }); caps.set(g[0], l); }
    for (const g of t.matchAll(/\(([^()]{2,40})\)/g)) for (const w of g[1].match(/\p{Lu}{2,}/gu) ?? []) told.add(w);
    // An abbreviation first, then its words: GP (general practitioner).
    for (const g of t.matchAll(/(\p{Lu}{2,6})s?\s*\(\p{L}+[\s-]\p{L}/gu)) told.add(g[1]);
    if (x.where !== "text") continue;
    const parts = sentences(t), end = x.to[x.to.length - 1], before = s.slice(s.lastIndexOf("\n", x.at[0] - 1) + 1, x.at[0]), after = s.slice(end);
    // The last words of a list item, or before an equation or a list, often have no full stop.
    if (parts.length && !/\\(?:item|footnote|paragraph|subparagraph)\b/.test(before) && /^(?:[ \t}]*(?:%[^\n]*)?\n)+[ \t]*(?:\n|\\(?:sub)*section|\\end\{(?:document|abstract)|\\chapter)|^\s*$/.test(after)) {
      const p = parts[parts.length - 1], said = t.slice(p.from, p.to);
      if (/[\p{L}\p{N},]$/u.test(said) && words(said).length >= 6 && !d.objs.some((o) => o.block && o.from >= end && !s.slice(end, o.from).replace(/%[^\n]*/g, "").trim())) add(x, p.from, p.to, "loose", said.endsWith(",") ? "The paragraph stops at a comma" : "The paragraph stops without a full stop");
    }
    for (const f of turnsIn(t, parts, { us, terms, usual: paras.length > 3 ? middle(paras) : 0, long: (p) => (loads.get(`${x.at[p.from]}`) ?? 0) > limit, methods: d.regions[x.region]?.path.some((r) => /method|material|procedure|experiment|apparatus|data collection/i.test(d.regions[r].title)) })) add(x, f.from, f.to, f.rule, f.say, f.fix);
    for (const { from, to } of parts) {
      const said = t.slice(from, to), n = words(said).length;
      const load = loads.get(`${x.at[from]}`) ?? n;
      if (load > limit) add(x, from, to, "long", all_.length < 20 ? `${n} words in one sentence` : `${n} words. Most sentences in this paper have about ${usual}`);
      if (n <= 16 && /[.!]$/.test(said) && !said.includes(THING)) {
        if (CUT.test(said) && !/\p{Lu}[.]$/u.test(said)) add(x, from, to, "loose", `Stops at “${words(said).at(-1)}”`);
        else if (FRAGMENT.test(said) && (/^(?:Which|Such as)/.test(said) ? !said.includes(",") : !said.includes(",") && (said.match(VERB)?.length ?? 0) <= 1)) add(x, from, to, "loose", "This reads as part of a sentence. Join it to the one before, or finish it");
      }
      const loose = DANGLE.exec(said);
      if (loose) add(x, from, from + loose[0].length, "dangling", `${loose[1] ? `As written, “${loose[1]}” did this` : "This doesn’t say who did it"}. Name who did, such as “we”`);
      const c = CLAIM.exec(said);
      // The reference may come with the next sentence's words, but it has to be somewhere in the paragraph.
      if (c && !inAbs && !MINE.test(said.slice(0, c.index + c[0].length)) && !cites.some((o) => x.at[from] <= o.from && o.from <= x.to[to - 1] + 2)) add(x, from + c.index, from + c.index + c[0].length, "source", "This claim has no reference");
      if (n >= 8 && !inAbs) { const k = words(said).join(" ").toLowerCase(); if (seenBefore.has(k)) add(x, from, to, "again", "The same sentence is in the paper earlier"); else seenBefore.add(k); }
    }
  }
  for (const list of shut.values()) {
    const a = list.filter((k) => k.w.includes("-")), b = list.filter((k) => !k.w.includes("-"));
    if (!a.length || !b.length) continue;
    const [few, many] = a.length < b.length ? [a, b] : [b, a];
    for (const k of few) add(k.x, k.a, k.b, "mixed", `“${many[0].w}” elsewhere`, like(k.x.text.slice(k.a, k.b), many[0].w));
  }
  for (const [w, list] of caps) if (list.length > 1 && !KNOWN.has(w) && !told.has(w) && !/^[IVXLCDM]+$/.test(w) && list.some((k) => /\p{Ll}/u.test(k.x.text))) add(list[0].x, list[0].a, list[0].b, "short", `“${w}” is used ${list.length} times but never spelt out`);
  const order = Object.keys(RULES);
  return out.filter((f, i) => !out.some((g, j) => j < i && g.rule === f.rule && g.from === f.from)).sort((a, b) => order.indexOf(a.rule) - order.indexOf(b.rule) || a.from - b.from);
}
/** What a flag is remembered by once it has been dismissed. */
export const flagKey = (f: Flag) => `${f.rule}:${f.words.replace(/\s+/g, " ").toLowerCase().slice(0, 120)}`;
