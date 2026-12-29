/** Changes to a paper's sections: what they are called, what they are for, and the smaller ones inside them. Pure: every change is given back, not made. */
import { changeNote, readNotes, removeNote } from "./notes";
import type { Doc } from "./parse";
import type { Change } from "./plot";
import { sectionsEnd } from "./survey";

const MARKS = /[\ue000-\ue003]/, ORDER = ["chapter", "section", "subsection", "subsubsection"];
const lineStart = (s: string, i: number) => s.lastIndexOf("\n", i - 1) + 1, lineEnd = (s: string, i: number) => { const e = s.indexOf("\n", i); return e < 0 ? s.length : e; };
const flat = (t: string) => t.replace(/[\ue000-\ue003]/g, "").replace(/\s+/g, " ").trim();
const headOf = (d: Doc, region: number) => d.wraps.find((w) => w.region === region && /^h[1-3]$/.test(w.style));
const command = (s: string, d: Doc, region: number) => /^\\([a-z]+)/.exec(s.slice(d.regions[region].from))?.[1] ?? "section";

/** Words someone typed as a title, made safe to put in one. Maths and commands are left as they are. */
export function titleOf(typed: string): string {
  let t = flat(typed), deep = 0, open = false, out = "";
  for (const c of t.replace(/\\[^a-zA-Z]/g, "")) { if (c === "{") deep++; else if (c === "}" && --deep < 0) break; }
  if (deep) t = flat(t.replace(/(?<!\\)[{}]/g, ""));
  if ((t.replace(/\\./g, "").match(/\$/g) ?? []).length % 2) t = t.replace(/(?<!\\)\$/g, "\\$");
  if (/(?:^|[^\\])(?:\\\\)*\\$/.test(t)) t = t.slice(0, -1);
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === "\\") { out += c + (t[++i] ?? ""); continue; }
    if (c === "$") open = !open;
    out += /[%#&]/.test(c) || (!open && c === "_") ? `\\${c}` : !open && c === "^" ? "\\^{}" : c;
  }
  return out;
}
export function renameSection(s: string, d: Doc, region: number, typed: string): Change[] | null {
  const h = headOf(d, region), t = titleOf(typed);
  return h && t && t !== s.slice(h.open, h.close) ? [{ from: h.open, to: h.close, insert: t }] : null;
}
export const aimOf = (s: string, d: Doc, region: number) => readNotes(s, d).find((n) => n.kind === "aim" && n.region === region) ?? null;
/** Says what a section is for, or changes it. With no words, takes it out. */
export function setAim(s: string, d: Doc, region: number, typed: string): Change[] | null {
  const h = headOf(d, region), n = aimOf(s, d, region), t = flat(typed);
  if (n) return t === n.text ? null : t ? changeNote(s, n, { text: t }) : [removeNote(s, n)];
  if (!h || !t) return null;
  const at = lineEnd(s, h.to);
  return [{ from: at, to: at, insert: `\n% AIM: ${t}` }];
}
/** Where a section stops, with the smaller ones inside it: before the next one as large, and never past the end of its own file. */
export function endOf(s: string, d: Doc, region: number): number {
  const r = d.regions[region], next = d.regions.find((x) => x.from > r.from && x.level <= r.level), home = (f: { open: number; close: number }) => f.open <= r.from && r.from < f.close;
  let at = next ? lineStart(s, next.from) : sectionsEnd(s, r.from, d.bodyTo);
  for (const f of d.files) if (home(f)) at = Math.min(at, f.close);
  for (const f of d.files) if (!home(f) && f.from <= at && at < f.to) at = Math.min(at, lineStart(s, f.from));
  while (at > r.from && /[ \t\n]/.test(s[at - 1])) at--;
  return at;
}
/** A smaller section at the end of another. Null if there is no smaller kind. */
export function addInside(s: string, d: Doc, region: number, typed: string, label: string): Change[] | null {
  const cmd = ORDER[ORDER.indexOf(command(s, d, region)) + 1], t = titleOf(typed);
  if (!region || !cmd || !t) return null;
  const at = endOf(s, d, region), after = s.slice(at, at + 40);
  return [{ from: at, to: at, insert: `\n\n\\${cmd}{${t}}\\label{${label}}${/^\n[ \t]*\n/.test(after) ? "" : "\n"}` }];
}
export const canHold = (s: string, d: Doc, region: number) => region > 0 && ORDER.indexOf(command(s, d, region)) < 3;
/** The section beside this one, as large and inside the same one. */
function beside(d: Doc, region: number, by: number): number | null {
  const r = d.regions[region], up = (n: number) => d.regions[n].path.at(-2) ?? 0, all = d.regions.map((_, n) => n).filter((n) => n && d.regions[n].level === r.level && up(n) === up(region));
  return all[all.indexOf(region) + by] ?? null;
}
/** Puts a section before the one above it, or after the one below. */
export function shiftSection(s: string, d: Doc, region: number, by: 1 | -1): Change[] | null {
  const other = beside(d, region, by);
  if (other === null) return null;
  const [a, b] = by < 0 ? [other, region] : [region, other], a0 = lineStart(s, d.regions[a].from), a1 = endOf(s, d, a), b0 = lineStart(s, d.regions[b].from), b1 = endOf(s, d, b);
  // Between two files there is no one place to put it.
  if (a1 > b0 || s.slice(a1, b0).trim() || MARKS.test(s.slice(a0, b1))) return null;
  return [{ from: a0, to: a0, insert: `${s.slice(b0, b1)}\n\n` }, { from: a1, to: b1, insert: "" }];
}
/** Takes out a section and all it holds. */
export function dropSection(s: string, d: Doc, region: number): Change[] | null {
  const from = lineStart(s, d.regions[region].from), end = endOf(s, d, region);
  if (!region || MARKS.test(s.slice(from, end))) return null;
  let to = end; while (to < d.bodyTo && /[ \t\n]/.test(s[to])) to++;
  return [{ from, to: to < s.length && !MARKS.test(s[to]) ? lineStart(s, to) : end, insert: "" }];
}
