/**
 * A .bib field as ordinary words, and back again.
 *
 * What you see has no brackets or accent commands, but each letter remembers
 * where it is written, so an edit changes only that part of the file: the
 * brackets in “Human-{AI} Teams” survive a change to “Teams”.
 */
import type { Entry } from "./bib";

/** names: one person per line. raw: addresses and identifiers, as they are. */
export type Mode = "text" | "names" | "raw";
export const modeOf = (field: string): Mode => (/^(author|editor|translator)$/.test(field) ? "names" : /^(doi|url|eprint|isbn|issn|file)$/.test(field) ? "raw" : "text");

const MARK: Record<string, string> = { '"': "\u0308", "'": "\u0301", "`": "\u0300", "^": "\u0302", "~": "\u0303", "=": "\u0304", ".": "\u0307", c: "\u0327", v: "\u030c", u: "\u0306", H: "\u030b", k: "\u0328", r: "\u030a", d: "\u0323", b: "\u0331" };
const LETTER: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", i: "ı", textbackslash: "\\" };

export interface Plain { text: string; at: [number, number][] }
export function decode(s: string, mode: Mode): Plain {
  const at: [number, number][] = [];
  let text = "", i = 0, depth = 0;
  const put = (t: string, n: number) => { text += t; for (let k = 0; k < t.length; k++) at.push([i, i + n]); i += n; };
  while (i < s.length) {
    const rest = s.slice(i, i + 40);
    let m: RegExpExecArray | null;
    if ((m = /^\\([&%$#_{}])/.exec(rest))) put(m[1], 2);
    else if (mode === "raw") put(s[i], 1);
    else if (s[i] === "{") { depth++; i++; } else if (s[i] === "}") { depth--; i++; }
    else if (mode === "names" && !depth && (m = /^\s+and(\s+|$)/i.exec(rest))) put("\n", m[0].length);
    else if ((m = /^\s+/.exec(rest))) put(" ", m[0].length);
    else if (s[i] === "~") put(" ", 1);
    else if (s[i] === "$") { let e = i + 1; while (e < s.length && (s[e] !== "$" || s[e - 1] === "\\")) e++; e = Math.min(e + 1, s.length); while (i < e) put(s[i], 1); }
    else if ((m = /^\\(["'`^~=.])\s*(?:\{\\?([a-zA-Z])\}|\\?([a-zA-Z]))/.exec(rest) ?? /^\\([cvuHkrdb])(?:\s*\{\\?([a-zA-Z])\}|\s+([a-zA-Z]))/.exec(rest))) put(((m[2] ?? m[3]) + MARK[m[1]]).normalize("NFC"), m[0].length);
    else if ((m = /^\\([a-zA-Z]+)(\{\}|\s+|(?![a-zA-Z]))/.exec(rest)) && LETTER[m[1]]) put(LETTER[m[1]], m[0].length);
    else if ((m = /^---?/.exec(rest))) put(m[0].length === 3 ? "—" : "–", m[0].length);
    else if (rest.startsWith("``")) put("“", 2); else if (rest.startsWith("''")) put("”", 2);
    else put(s[i], 1);
  }
  return { text, at };
}

export function balanced(s: string): boolean {
  let d = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === "\\") { if (++i >= s.length) return false; } else if (s[i] === "{") d++; else if (s[i] === "}" && --d < 0) return false; }
  return d === 0;
}
export function encode(t: string, mode: Mode, how: string): string {
  if (mode === "raw") return t.replace(/[{}\\\s"]+/g, "");
  // Pasted LaTeX stays LaTeX.
  let s = /\\[a-zA-Z"'`^]|\$[^$]+\$|\{[^{}]+\}/.test(t) && balanced(t) ? t : t.replace(/[\\&%$#_{}]/g, (c) => (c === "\\" ? "\\textbackslash{}" : `\\${c}`)).replaceAll("—", "---").replaceAll("–", "--").replaceAll("’", "'");
  s = s.replace(/\s*\r?\n\s*/g, mode === "names" ? " and " : " ");
  return how === '"' ? s.replace(/(?<![\\{])"/g, '{"}') : s;
}

/** The field's source after its words become `want`. Null if that would break the file. */
export function retype(src: string, want: string, mode: Mode, how: string): string | null {
  const { text, at } = decode(src, mode);
  let a = 0, b = 0;
  while (a < text.length && a < want.length && text[a] === want[a]) a++;
  while (b < text.length - a && b < want.length - a && text.at(-1 - b) === want.at(-1 - b)) b++;
  const cut = at.slice(a, text.length - b), pos = a ? at[a - 1][1] : at.length ? at[0][0] : src.length && balanced(src) && /^\{+\}+$/.test(src) ? src.length / 2 : 0;
  let out = "", p = 0;
  const ins = encode(want.slice(a, want.length - b), mode, how);
  out += src.slice(0, pos) + ins; p = pos;
  for (const [f, t] of cut) { if (f < p) continue; out += src.slice(p, f); p = t; }
  out += src.slice(p);
  if (cut.length) out = out.replace(/(?<![\\\w"'`^~=.])\{\}/g, "");
  return balanced(out) ? out : null;
}

export interface Edit { from: number; to: number; insert: string }
/** The change to a whole .bib text that gives an entry's field these words. An empty `want` on a missing field changes nothing. */
export function setField(bib: string, e: Entry, field: string, want: string): Edit | null {
  const f = e.spans[field], mode = modeOf(field);
  if (!f) {
    const value = encode(want, mode, "{");
    if (!value || !balanced(value)) return null;
    const all = Object.entries(e.spans).sort((a, b) => a[1].at - b[1].at), last = all.at(-1);
    if (!last) return { from: e.to - 1, to: e.to - 1, insert: `${/,\s*$/.test(bib.slice(e.from, e.to - 1)) ? "" : ","}\n  ${field} = {${value}}\n` };
    // Laid out like its neighbours, with the equals signs in line.
    const [name, l] = last, lead = /(^|\n)([ \t]*)$/.exec(bib.slice(e.from, l.at)), gap = /^\s*/.exec(bib.slice(l.at + name.length, l.from))![0].length;
    const comma = /^\s*,/.exec(bib.slice(l.end, e.to))?.[0].length;
    const line = `${lead ? `\n${lead[2]}` : " "}${lead ? field.padEnd(name.length + gap - 1) : field} = {${value}}`;
    return comma ? { from: l.end + comma, to: l.end + comma, insert: `${line},` } : { from: l.end, to: l.end, insert: `,${line}` };
  }
  const src = bib.slice(f.from, f.to);
  if (!f.how) { const v = encode(want, mode, "{"); return balanced(v) ? { from: f.from, to: f.to, insert: `{${v}}` } : null; }
  const next = retype(src, want, mode, f.how);
  if (next === null || next === src) return null;
  let a = 0, b = 0;
  while (a < src.length && a < next.length && src[a] === next[a]) a++;
  while (b < src.length - a && b < next.length - a && src.at(-1 - b) === next.at(-1 - b)) b++;
  return { from: f.from + a, to: f.to - b, insert: next.slice(a, next.length - b) };
}
/** Takes out a field and the line it is on. */
export function dropField(bib: string, e: Entry, field: string): Edit | null {
  const f = e.spans[field];
  if (!f) return null;
  const lead = /\s*$/.exec(bib.slice(e.from, f.at))![0].length, comma = /^\s*,/.exec(bib.slice(f.end, e.to))?.[0].length ?? 0;
  return { from: f.at - lead, to: f.end + comma, insert: "" };
}
/** A field as words. */
export function wordsOf(bib: string, e: Entry, field: string): string {
  const f = e.spans[field];
  return f ? decode(f.how ? bib.slice(f.from, f.to) : e.fields[field], modeOf(field)).text : "";
}
