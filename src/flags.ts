/**
 * Editing flags: things worth a second look, worked out on this computer from the words a reader sees.
 * They are never written in the paper unless you add one to your tasks. A false alarm is worse than a miss,
 * so each rule only speaks when it is nearly sure.
 */
import type { Doc, Span } from "./parse";
import type { Stretch } from "./seen";
import { THING } from "./seen";

export type Rule = "gap" | "twice" | "source" | "long" | "wordy" | "mixed" | "short" | "again";
export interface Flag extends Span {
  rule: Rule; /** What is wrong with these words. */ say: string; /** The words, for showing and for remembering. */ words: string;
  /** What to write instead, when it is certain. */ fix?: string;
}
/** Each kind of flag: its name, and the kind of task it becomes. */
export const RULES: Record<Rule, { name: string; tag: string }> = {
  gap: { name: "Left to fill in", tag: "expand" }, twice: { name: "Repeated words", tag: "reword" }, source: { name: "Claims with no reference", tag: "source" }, again: { name: "Repeated sentences", tag: "reword" },
  mixed: { name: "Spelt two ways", tag: "reword" }, short: { name: "Abbreviations never spelt out", tag: "expand" }, long: { name: "Long sentences", tag: "reword" }, wordy: { name: "Shorter wording", tag: "reword" },
};
export const LONG = 45;
const WORDY: [RegExp, string][] = [
  [/\bin order to\b/gi, "to"], [/\bdue to the fact that\b/gi, "because"], [/\bdespite the fact that\b/gi, "although"], [/\bin spite of the fact that\b/gi, "although"], [/\bat this point in time\b/gi, "now"], [/\bin the event that\b/gi, "if"],
  [/\bthe (?:vast )?majority of\b/gi, "most"], [/\ba (?:large|great) number of\b/gi, "many"], [/\b(?:has|have) the ability to\b/gi, "can"], [/\bfor the purposes? of\b/gi, "for"], [/\bwith regards? to\b/gi, "about"], [/\bin close proximity to\b/gi, "near"], [/\ba sufficient (?:number|amount) of\b/gi, "enough"],
];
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
const words = (t: string) => t.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? [];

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
  const seenBefore = new Set<string>(), shut = new Map<string, { x: Stretch; a: number; b: number; w: string }[]>(), caps = new Map<string, { x: Stretch; a: number; b: number }[]>(), told = new Set<string>();
  for (const x of body) {
    const t = x.text, inAbs = abs.from <= x.at[0] && x.at[0] < abs.to;
    for (const g of t.matchAll(GAPS)) add(x, g.index, g.index + g[0].length, "gap", "This still needs filling in");
    for (const g of t.matchAll(/(?<![\p{L}\p{N}'’-])(\p{L}+)(\s+)(\1)(?![\p{L}\p{N}'’-])/giu)) if (!PAIRS.has(g[1].toLowerCase()) && g[1].length > 1 && (g[1] === g[3] ? !/^\p{Lu}/u.test(g[1]) : /^\p{Ll}/u.test(g[3]))) add(x, g.index, g.index + g[0].length, "twice", `“${g[3]}” is written twice`, g[1]);
    for (const [re, now] of WORDY) for (const g of t.matchAll(re)) add(x, g.index, g.index + g[0].length, "wordy", `“${now}” says the same`, like(g[0], now));
    for (const g of t.matchAll(/(?<![\p{L}\p{N}-])\p{L}{2,}(?:-\p{L}{3,})?(?![\p{L}\p{N}-])/gu)) { const k = g[0].replace("-", "").toLowerCase(); if (k.length < 6) continue; const l = shut.get(k) ?? []; l.push({ x, a: g.index, b: g.index + g[0].length, w: g[0].toLowerCase() }); shut.set(k, l); }
    for (const g of t.matchAll(/(?<![\p{L}\p{N}-])\p{Lu}{3,6}(?=s?(?![\p{L}\p{N}-]))/gu)) { const l = caps.get(g[0]) ?? []; l.push({ x, a: g.index, b: g.index + g[0].length }); caps.set(g[0], l); }
    for (const g of t.matchAll(/\(([^()]{2,40})\)/g)) for (const w of g[1].match(/\p{Lu}{2,}/gu) ?? []) told.add(w);
    // An abbreviation first, then its words: GP (general practitioner).
    for (const g of t.matchAll(/(\p{Lu}{2,6})s?\s*\(\p{L}+[\s-]\p{L}/gu)) told.add(g[1]);
    if (x.where !== "text") continue;
    for (const { from, to } of sentences(t)) {
      const said = t.slice(from, to), n = words(said).length;
      if (n > LONG) add(x, from, to, "long", `${n} words in one sentence`);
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
