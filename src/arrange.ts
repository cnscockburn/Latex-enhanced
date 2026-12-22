/** Moving, adding and taking out the parts of a paper, as changes to its text. */
import { slug, unique } from "./elements";
import { IN, OUT, type Doc } from "./parse";
import type { Change } from "./plot";
import { join } from "./project";
import { sectionsEnd, type Sheet } from "./survey";

/** Beside a row: before it, just under its heading row, or past everything inside it. */
export interface Spot { row: number; side: "before" | "after" | "past" }
const blanks = (t: string, i: number) => { const m = /^(?:[ \t]*\n)+/.exec(t.slice(i)); return i + (m ? m[0].length : 0); };
export const rowsOf = (sheets: Sheet[]) => sheets.filter((s) => s.kind === "tex").length;

/** Where in the text a spot is. Null if nothing can go there. */
export function placeOf(text: string, d: Doc, sheets: Sheet[], { row, side }: Spot, airy = false): number | null {
  const s = sheets[row], next = sheets[row + 1], kid = next?.kind === "tex" && next.depth > s.depth;
  if (!s || s.kind !== "tex") return null;
  if (!row) return side === "before" ? null : next?.kind === "tex" ? (next.block?.from ?? null) : sectionsEnd(text, d.bodyFrom, d.bodyTo);
  if (!s.block) return null;
  return side === "before" ? s.block.from : side === "after" && kid ? (next.block?.from ?? null) : airy || s.part ? blanks(text, s.block.to) : s.block.to;
}
/** Lines to put at a place, with space around a section that has no file. */
function lines(text: string, at: number, what: string, airy: boolean): string {
  const before = text.slice(0, at), start = !before || before.endsWith("\n") ? "" : "\n", gap = airy && !/\n[ \t]*\n$/.test(before) ? "\n" : "";
  return start + gap + (what.endsWith("\n") ? what : `${what}\n`) + (airy && !/\n[ \t]*\n$/.test(what) ? "\n" : "");
}
export function move(text: string, d: Doc, sheets: Sheet[], i: number, spot: Spot): Change[] | string | null {
  const b = sheets[i]?.block, at = placeOf(text, d, sheets, spot, sheets[i]?.part);
  if (!b || at === null) return null;
  const to = sheets[i].part ? blanks(text, b.to) : b.to;
  if (at >= b.from && at <= blanks(text, b.to)) return null;
  if (/\\include\s*\{/.test(text.slice(b.from, b.to).split(IN)[0]) && d.files.some((f) => f.open <= at && at <= f.close)) return "A file brought in with \\include can only sit in the main file";
  return [{ from: b.from, to, insert: "" }, { from: at, to: at, insert: lines(text, at, text.slice(b.from, to), sheets[i].part) }];
}
export const linked = (arg: string, path: string, body: string) => `\\input{${arg}}${IN}${path}\n${body}\n${OUT}\n`;
export const add = (text: string, at: number, what: string, airy = false): Change[] => [{ from: at, to: at, insert: lines(text, at, what, airy) }];
export const takeOut = (s: Sheet): Change[] | null => (s.block && !s.part ? [{ from: s.block.from, to: s.block.to, insert: "" }] : null);
/** Gives a section of the main file a file of its own. */
export function split(text: string, s: Sheet, arg: string, path: string): Change[] | null {
  if (!s.block || !s.part) return null;
  const end = s.block.from + text.slice(s.block.from, s.block.to).trimEnd().length, nl = text[end] === "\n" ? end + 1 : end;
  return [{ from: s.block.from, to: s.block.from, insert: `\\input{${arg}}${IN}${path}\n` }, { from: nl, to: nl, insert: `${nl === end ? "\n" : ""}\n${OUT}\n` }];
}
/** Fills in a file the paper asks for but doesn't have. */
export function supply(text: string, root: string, path: string, body: string): Change[] | null {
  const base = root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "";
  for (const m of text.matchAll(/(?<!\\)%.*|\\(?:input|include)\s*\{([^}#\\]+)\}/g)) {
    if (!m[1]) continue;
    const at = m.index + m[0].length, name = join(base, m[1].trim());
    if (text[at] !== IN && (name === path || `${name}.tex` === path)) return [{ from: at, to: at, insert: `${IN}${path}\n${body}\n${OUT}` }];
  }
  return null;
}
/** The heading command used around a spot, so a new section is like its neighbours. */
export function headingAt(text: string, d: Doc, sheets: Sheet[], { row }: Spot): string {
  const s = sheets[row]?.region ? sheets[row] : sheets.find((x) => x.region && !x.depth), r = s && d.regions[s.region];
  return (r && /^\\(\w+)/.exec(text.slice(r.from))?.[1]) || "section";
}
/** What a new file should be called: next to the others, after its title. */
export function nameFor(title: string, root: string, sheets: Sheet[], taken: Set<string>): { arg: string; path: string } {
  const base = root.includes("/") ? root.slice(0, root.lastIndexOf("/") + 1) : "", dirs = sheets.slice(1).filter((s) => s.kind === "tex" && !s.part).map((s) => s.path.slice(base.length)).map((p) => p.slice(0, p.lastIndexOf("/") + 1));
  const dir = dirs.sort((a, b) => dirs.filter((x) => x === b).length - dirs.filter((x) => x === a).length)[0] ?? "";
  const arg = unique(dir + slug(title), { has: (k) => taken.has(`${base}${k}.tex`) });
  return { arg, path: `${base}${arg}.tex` };
}
/** A name someone typed, as a path. Null if it can't be one. */
export function pathFor(typed: string, root: string): { arg: string; path: string } | null {
  const base = root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "", arg = typed.trim().replaceAll("\\", "/").replace(/\.tex$/i, "");
  return /^[\w-][\w. -]*(\/[\w-][\w. -]*)*$/.test(arg) ? { arg, path: `${join(base, arg)}.tex` } : null;
}
