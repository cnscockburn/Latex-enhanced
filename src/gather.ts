/** Finds the works in something pasted: DOIs and links to them, arXiv numbers, and BibTeX entries. */
import { readBib, type Entry } from "./bib";

export type Lead = { kind: "doi" | "arxiv"; id: string } | { kind: "bibtex"; e: Entry; src: string };
const ARXIV = String.raw`(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?`;
const FIND = new RegExp(String.raw`(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/${ARXIV}(?:\.pdf)?|arxiv:\s*${ARXIV}|(https?:\/\/[^\s"<>]*?|doi:\s*)?(10\.\d{4,9}\/[^\s"<>{}|\\^` + "`" + String.raw`]+)`, "gi");

/** A DOI without what was only next to it: a full stop, a bracket, or the end of a publisher's address. */
function trimDoi(s: string, url: string): string {
  let d = s.replace(/[?#].*$/, "").replace(/\\_/g, "_");
  if (url && !/doi\.org\/$/i.test(url)) d = d.replace(/\/(full|abstract|pdf|epdf|pdfdirect|meta|html|full-text|summary)\/?$|(\.full)?\.pdf$|\.full$/i, "");
  for (;;) {
    const t = d.replace(/[.,;:'’”*]+$/, ""), open = t.split("(").length, shut = t.split(")").length, u = (shut > open && t.endsWith(")")) || t.endsWith("]") ? t.slice(0, -1) : t;
    if (u === d) return d;
    d = u;
  }
}
/** The works named in a text, and whether there is anything else in it. */
export function leads(text: string): { list: Lead[]; only: boolean } {
  const list: Lead[] = [], seen = new Set<string>();
  let rest = text;
  if (/^\s*@\w+\s*\{/m.test(text)) {
    const all = readBib(text);
    for (const e of all) list.push({ kind: "bibtex", e, src: text.slice(e.from, e.to) });
    for (const e of [...all].reverse()) rest = rest.slice(0, e.from) + rest.slice(e.to);
    // Abbreviations are used by the entries, not works of their own.
    rest = rest.replace(/^\s*@(?:string|preamble|comment)\b.*$/gim, "");
  }
  const add = (kind: "doi" | "arxiv", id: string) => { const k = kind + id.toLowerCase(); if (!seen.has(k)) { seen.add(k); list.push({ kind, id }); } };
  rest = rest.replace(FIND, (_all, a?: string, b?: string, url?: string, doi?: string) => {
    if (a ?? b) { add("arxiv", (a ?? b)!); return " "; }
    const d = trimDoi(doi!, url ?? ""), own = /^10\.48550\/arxiv\.(.+?)(v\d+)?$/i.exec(d);
    if (own) add("arxiv", own[1]); else add("doi", d);
    return " ";
  });
  rest = rest.replace(new RegExp(`^\\s*${ARXIV}\\s*$`, "gm"), (_all, id: string) => { add("arxiv", id); return ""; });
  return { list, only: !!list.length && !/[\p{L}\p{N}]/u.test(rest) };
}
const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)$/i;
/** An entry as it was pasted, under a new name. Abbreviations defined in the file it came from are written out. */
export function rekey(src: string, e: Entry, key: string): string {
  let out = src;
  for (const [f, s] of Object.entries(e.spans).sort((a, b) => b[1].at - a[1].at)) {
    const bare = src.slice(s.from - e.from, s.to - e.from);
    if (!s.how && !/^\d+$/.test(bare) && !bare.split("#").every((x) => MONTH.test(x.trim()) || /^\s*(["{]|\d+\s*$)/.test(x))) out = `${out.slice(0, s.from - e.from)}{${e.fields[f]}}${out.slice(s.to - e.from)}`;
  }
  return out.replace(/^(@\w+\s*\{\s*)[^,\s}]+/, (_, a: string) => a + key);
}
