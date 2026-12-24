/** Draws a changed passage as it reads in the paper, with what went struck out and what came underlined. */
import { readBib, reference, type Entry } from "./bib";
import { decode, modeOf } from "./bibtext";
import { compare, type Passage, type Piece } from "./diff";
import { under } from "./git";
import { closeBrace, type Doc } from "./parse";
import { el, richText } from "./render";

const CODE = /\\(begin|end|usepackage|documentclass|includegraphics|(re)?newcommand|def|bibliography|input|include|label|toprule|midrule|hline)\b|(?<!\\)&|^\s*%/m;
/** Environments whose contents aren't words. Around anything else, \begin and \end only matter if they changed. */
const MATHS = "equation|align|gather|multline|eqnarray|displaymath|flalign|alignat", OWN = `${MATHS}|figure|table|tabular[xy]?|longtable|array|tikzpicture|axis|verbatim|lstlisting|minted|thebibliography|filecontents`;
const WRAP = new RegExp(String.raw`[ \t]*(?:\\(?:begin|end)\{(?!(?:${OWN})\*?\})[a-zA-Z*]+\}(?:\[[^\]\n]*\])?|\\label\{[^}\n]*\}|\\(?:input|include)\{[^}\n]*\}|\\(?:bibliography|bibliographystyle|addbibresource)\{[^}\n]*\}|\\(?:printbibliography|maketitle|centering|noindent|appendix|tableofcontents|newpage|clearpage)\b)[ \t]*`, "g");
const SUM = new RegExp(String.raw`\\begin\{((?:${MATHS})\*?)\}[\s\S]*?\\end\{\1\}|\\\[[\s\S]*?\\\]`, "g"), ONE = new RegExp(String.raw`^\s*(?:${SUM.source})[.,;]?\s*$`);
/** An unchanged heading line, with its label. */
const HEAD = /^\s*\\(?:chapter|(?:sub){0,2}section)\*?\{(?:[^{}\n]|\{[^{}\n]*\})*\}[ \t]*(?:\n?[ \t]*\\label\{[^}\n]*\})?[ \t]*\n/;
const POINT = "\u0001", NOTES = /^\s*(?:%[^\n]*(?:\n\s*|$))+$/;

/** The passage without what wraps it, points of a list marked, and unchanged comments left out. */
export function plainly(list: Piece[]): Piece[] {
  return list.map((x) => {
    let t = x.t;
    if (!x.s) t = t.replace(/(^|\n)[ \t]*%[^\n]*/g, "$1").replace(WRAP, "").replace(/\n\s*\n/g, "\n");
    if (!NOTES.test(t)) t = t.replace(/[ \t]*\n?[ \t]*\\item\b[ \t]*/g, POINT);
    return { ...x, t };
  }).filter((x) => x.t);
}
/** What a comment line that came or went says, as the app names it. */
export function saidBy(t: string): { name: string; text: string; was?: string; now?: string }[] {
  const out: { name: string; text: string; was?: string; now?: string }[] = [];
  for (const l of t.split("\n")) {
    const m = /^\s*%+\s?(\s*)(.*)$/.exec(l), last = out.at(-1);
    if (!m || !m[2].trim()) continue;
    const head = /^(TODO|EDIT|NOTE|AIM|DONE)\b[^:]*:\s*(.*)$/.exec(m[2]), under = /^([-+>|])(?:\([^)]*\))?\s*(.*)$/.exec(m[2]);
    if (head) out.push({ name: { TODO: "Task", DONE: "Task", EDIT: "Suggested edit", NOTE: "Note", AIM: "Aim" }[head[1]]!, text: head[2] });
    else if (under && m[1]) { if (under[1] === ">") out.push({ name: "Reply", text: under[2] }); else if (last && under[1] === "-") last.was = under[2]; else if (last && under[1] === "+") last.now = under[2]; }
    else out.push({ name: "Comment", text: m[2] });
  }
  return out;
}
export interface Drawn { code: boolean; nodes: (Node | string)[]; /** The part of the paper it is in. */ where: Node | null }
const tag = (s: Piece["s"], ...x: (Node | string)[]) => el(s < 0 ? "del" : s ? "ins" : "span", "", ...x);

export function drawPassage(p: Passage, path: string, text: string, doc: Doc, whole = false): Drawn {
  const olds = p.pieces.filter((x) => x.s <= 0).map((x) => x.t).join(""), news = p.pieces.filter((x) => x.s >= 0).map((x) => x.t).join(""), tex = /\.tex$/i.test(path);
  if (/\.bib$/i.test(path)) { const b = entries(olds, news, doc); if (b) return { code: false, nodes: b, where: null }; }
  if (!tex) return raw(p.pieces, whole, null);
  const abstract = /\\begin\{abstract\}/.test(news || olds), top = p.pieces[0], head = top && !top.s ? HEAD.exec(top.t)?.[0].length ?? 0 : 0;
  // A heading straight above a paragraph is named over it, so the paragraph still reads as prose.
  const near = abstract ? "Abstract" : under(text, p.at + head), where = near ? richText(near, doc) : null;
  if (head) p = { at: p.at + head, pieces: [{ ...top, t: top.t.slice(head) }, ...p.pieces.slice(1)].filter((x) => x.t) };
  if (!whole) p = { at: p.at, pieces: close(p.pieces) };
  // An equation is easier to compare whole.
  const clean = (t: string) => t.replace(WRAP, "").replace(/(^|\n)[ \t]*%[^\n]*/g, "$1").trim(), a = clean(p.pieces.filter((x) => x.s <= 0).map((x) => x.t).join("")), b = clean(p.pieces.filter((x) => x.s >= 0).map((x) => x.t).join(""));
  if (a !== b && (a || b) && [a, b].every((t) => !t || ONE.test(t))) return { code: false, where, nodes: [...(a ? [el("div", "v-sum", tag(-1, richText(a, doc)))] : []), ...(b ? [el("div", "v-sum", tag(1, richText(b, doc)))] : [])] };
  const cap = caption(p.pieces), list = plainly(cap ?? p.pieces), held = list.map((x) => (x.s ? (NOTES.test(x.t) ? "" : x.t) : x.t.replace(SUM, ""))).join("");
  if (CODE.test(held)) return raw(p.pieces, whole, where, /\\begin\{(figure|table|tabular|tikzpicture|axis)/.exec(news || olds)?.[1]);
  let begun = false;
  const draw = (x: Piece, first: boolean, last: boolean): (Node | string)[] => {
    let t = x.t;
    if (x.s && NOTES.test(t)) { const said = saidBy(t); return said.length ? [el("span", "v-said", ...said.map((n) => el("span", "", `${n.name} ${x.s < 0 ? "removed" : "added"}: `, ...(n.was !== undefined || n.now !== undefined ? [...(n.was ? [tag(-1, richText(n.was, doc)), " "] : []), ...(n.now ? [tag(1, richText(n.now, doc))] : [])] : [n.text]))))] : []; }
    // Long stretches that didn't change are cut short, keeping the words beside the change.
    if (!whole && !x.s && t.length > 260) { const l = t.slice(0, 110).replace(/\S*$/, ""), r = t.slice(-110).replace(/^\S*/, ""); t = `${first ? "" : l}… ${last ? "" : r}`; if ((t.match(/(?<!\\)\$/g)?.length ?? 0) % 2 || /\\[a-z]*\s*…|\{[^}]*…/.test(t)) t = x.t; }
    const parts = (x.s ? t.trim() : t).split(POINT).map((w, i) => { const body = richText(w, doc), shown: Node = x.s && w.trim() && !body.textContent!.trim() ? document.createTextNode(w) : body, dot = i ? el("span", `v-item${begun ? "" : " first"}`) : null; if (i || w.trim()) begun = true; return dot ? [dot, shown] : [shown]; });
    // The space beside a change isn't part of it.
    return x.s ? [/^\s/.test(t) ? " " : "", tag(x.s, ...parts.flat()), /\s$/.test(t) ? " " : ""].filter(Boolean) : [tag(0, ...parts.flat())];
  };
  const nodes = list.flatMap((x, i) => draw(x, i === 0, i === list.length - 1));
  const is = (n: Node | string, name: string) => typeof n !== "string" && n.nodeName === name;
  // A space between the old words and the new, so they never read as one.
  for (let i = nodes.length - 1; i > 0; i--) if (is(nodes[i], "INS") && is(nodes[i - 1], "DEL")) nodes.splice(i, 0, " ");
  if (cap) nodes.unshift(el("span", "v-kind", "Caption: "));
  return { code: false, nodes, where };
}
/** Only the caption, if nothing else in a figure or table changed. */
export function caption(list: Piece[]): Piece[] | null {
  const of = (side: 1 | -1) => {
    const t = list.filter((x) => x.s !== -side).map((x) => x.t).join(""), m = /\\caption\*?(?:\[[^\]]*\])?\{/.exec(t);
    if (!m || !/\\begin\{(figure|table)/.test(t)) return null;
    const from = m.index + m[0].length, to = closeBrace(t, from - 1) - 1;
    return to < from ? null : { words: t.slice(from, to), rest: (t.slice(0, from) + t.slice(to)).replace(/\s+/g, " ") };
  };
  const a = of(-1), b = of(1);
  if (!a || !b || a.rest !== b.rest) return null;
  const all = compare(a.words, b.words);
  return all.length === 1 ? all[0].pieces : null;
}
/** The unchanged text around a change, no further than its own paragraph, and none of the setup before the paper. */
export function close(list: Piece[]): Piece[] {
  const first = list.findIndex((x) => x.s), last = list.findLastIndex((x) => x.s);
  return list.map((x, i) => {
    if (x.s) return x;
    let t = x.t;
    if (i < first) t = t.replace(/^[\s\S]*\\begin\{document\}[ \t]*\n?/, "").replace(/^[\s\S]*\n[ \t]*\n(?=\s*\S)/, "");
    if (i > last) t = t.replace(/(\S[^\n]*|^)\n[ \t]*\n[\s\S]*$/, "$1");
    return { ...x, t };
  }).filter((x) => x.t);
}
/** Source that has no words to show, cut to the lines around each change. */
function raw(list: Piece[], whole: boolean, where: Node | null, kind?: string): Drawn {
  const near = (t: string, first: boolean, last: boolean) => { const l = t.split("\n"); return whole || l.length < 7 ? t : `${first ? "" : `${l.slice(0, 2).join("\n")}\n`}…${last ? "" : `\n${l.slice(-2).join("\n")}`}`; };
  const named = kind && { figure: "Figure", table: "Table", tabular: "Table", tikzpicture: "Drawing", axis: "Graph" }[kind];
  return { code: true, where, nodes: [...(named ? [el("span", "v-kind", named)] : []), ...list.map((x, i) => tag(x.s, x.s ? x.t : near(x.t, i === 0, i === list.length - 1)))] };
}
const NAMED: Record<string, string> = { doi: "DOI", url: "Link", journal: "Journal", journaltitle: "Journal", booktitle: "Book", howpublished: "Published" };
/** What changed between two versions of a file: references one by one, anything else by paragraph. */
export function changesIn(path: string, a: string, b: string): Passage[] {
  if (a === b || !/\.bib$/i.test(path)) return compare(a, b);
  const x = readBib(a), y = readBib(b), only = (l: Entry[]) => new Set(l.map((e) => e.key)).size === l.length;
  const rest = (s: string, l: Entry[]) => l.reduceRight((t, e) => t.slice(0, e.from) + t.slice(e.to), s).replace(/\s+/g, "");
  if (!only(x) || !only(y) || rest(a, x) !== rest(b, y)) return compare(a, b);
  const src = (s: string, e: Entry) => s.slice(e.from, e.to), was = new Map(x.map((e) => [e.key, src(a, e)])), here = new Set(y.map((e) => e.key));
  return [
    ...x.filter((e) => !here.has(e.key)).map((e): Passage => ({ at: 0, pieces: [{ t: src(a, e), s: -1 }] })),
    ...y.flatMap((e): Passage[] => { const old = was.get(e.key), now = src(b, e); return old === undefined ? [{ at: e.from, pieces: [{ t: now, s: 1 }] }] : compare(old, now).length ? [{ at: e.from, pieces: [{ t: old, s: -1 }, { t: now, s: 1 }] }] : []; }),
  ];
}
/** References as they print, or the details that changed in one. */
function entries(olds: string, news: string, doc: Doc): Node[] | null {
  const a = readBib(olds), b = readBib(news);
  if ((olds.trim() && !a.length) || (news.trim() && !b.length)) return null;
  const say = (e: Entry, f: string) => decode(e.fields[f] ?? "", modeOf(f)).text;
  return [...a.filter((e) => !b.some((k) => k.key === e.key)).map((e) => el("p", "", tag(-1, richText(reference(e), doc)))), ...b.flatMap((e) => {
    const was = a.find((k) => k.key === e.key);
    if (!was) return [el("p", "", tag(1, richText(reference(e), doc)))];
    const fields = [...new Set([...Object.keys(was.fields), ...Object.keys(e.fields)])].filter((f) => was.fields[f] !== e.fields[f]);
    return fields.length ? [el("p", "", richText(reference(e), doc), ...fields.map((f) => el("span", "v-said", `${NAMED[f] ?? f[0].toUpperCase() + f.slice(1)}: `, ...(say(was, f) ? [tag(-1, say(was, f)), " "] : []), ...(say(e, f) ? [tag(1, say(e, f))] : []))))] : [];
  })];
}
/** The name of a part of the paper over what changed in it, said once for changes that follow each other. */
export function headed(): (d: Drawn) => (Node | string)[] {
  let last: string | null = null;
  return (d) => { const name = d.where?.textContent ?? "", fresh = name !== last; last = name; return fresh && d.where && name ? [el("span", "v-where", d.where), ...d.nodes] : d.nodes; };
}
