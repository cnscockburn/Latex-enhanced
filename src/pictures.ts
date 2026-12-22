/** Where the paper's pictures are mentioned, and pictures set side by side. */
import type { Change } from "./plot";
import { join } from "./project";

export interface Mention { from: number; to: number; name: string }
export const stemOf = (p: string) => p.replace(/\.(pdf|png|jpe?g|svg|eps)$/i, "");
/** Every picture the paper asks for, leaving out commented lines. */
export function mentions(text: string): Mention[] {
  return [...text.matchAll(/(?<!\\)%.*|\\includegraphics\*?\s*(?:\[[^\]]*\])?\{([^}]+)\}/g)].flatMap((m) => {
    if (m[1] === undefined) return [];
    const name = m[1].trim(), from = m.index + m[0].length - 1 - m[1].length + m[1].indexOf(name);
    return [{ from, to: from + name.length, name }];
  });
}
/** Whether a name in the paper means this file. `dirs` are the folders \graphicspath adds. */
export const means = (name: string, path: string, dirs: string[]) => ["", ...dirs].some((d) => stemOf(join("", `${d}/${name}`)) === stemOf(path));
/** The mentions of a file, whichever of its formats they name. */
export const usesOf = (text: string, path: string, dirs: string[]) => mentions(text).filter((m) => means(m.name, path, dirs));
/** Gives a file a new name wherever it is mentioned. Folders and endings stay as they were written. */
export const renamed = (text: string, path: string, name: string, dirs: string[]): Change[] =>
  usesOf(text, path, dirs).map((m) => { const at = m.from + m.name.lastIndexOf("/") + 1; return { from: at, to: m.from + stemOf(m.name).length, insert: name }; });
/** Puts another picture wherever a name is used. */
export const swapped = (text: string, from: string, to: string, dirs: string[]): Change[] => usesOf(text, from, dirs).map((m) => ({ from: m.from, to: m.to, insert: to }));
/** A file name from what someone typed. */
export const fileStem = (t: string) => t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "");

export interface Pic { from: number; to: number; name: string; opts: string }
const PIC = /(?<!\\)%.*|\\includegraphics\*?\s*(?:\[([^\]]*)\])?\{([^}]*)\}/g;
/** The pictures of a figure that has only pictures side by side, or null if it is laid out some other way. */
export function readPics(s: string): Pic[] | null {
  if (/\\begin\{(subfigure|minipage|tabular\*?|tikzpicture|overpic)\}|\\(subfloat|subfigure|subcaptionbox)\b|(?<!\\)%.*\\includegraphics/.test(s)) return null;
  const list = [...s.matchAll(PIC)].filter((m) => m[2] !== undefined).map((m) => ({ from: m.index, to: m.index + m[0].length, name: m[2].trim(), opts: m[1] ?? "" }));
  if (!list.length) return null;
  for (let i = 1; i < list.length; i++) if (!/^(\s|%[ \t]*\n|\\hfill|\\hfil|\\qquad|\\quad|\\hspace\*?\{[^}]*\}|\\[,;: ]|~|\\\\(\[[^\]]*\])?|\\par|\{\})*$/.test(s.slice(list[i - 1].to, list[i].from))) return null;
  return list;
}
const WIDTH = /(^|,)\s*width\s*=\s*[^,]*/;
/** The figure with these pictures, sharing the width evenly. Anything else asked of a picture, such as a crop, stays with it. */
export function setPics(s: string, want: Pick<Pic, "name" | "opts">[]): string {
  const had = readPics(s);
  if (!had || !want.length) return s;
  const n = want.length, across = n === 4 ? 2 : Math.min(n, 3), unit = /\\(?:text|column|line)width/.exec(had[0].opts)?.[0] ?? "\\linewidth", share = [0.8, 0.48, 0.32][across - 1];
  const lead = /(?:^|\n)([ \t]*)$/.exec(s.slice(0, had[0].from))?.[1] ?? "  ";
  const one = (p: Pick<Pic, "name" | "opts">) => { const rest = p.opts.replace(WIDTH, "").replace(/^\s*,\s*/, "").trim(); return `\\includegraphics[width=${share}${unit}${rest ? `, ${rest}` : ""}]{${p.name}}`; };
  const body = want.map((p, i) => one(p) + (i === n - 1 ? "" : (i + 1) % across ? "\\hfill" : "\\\\[6pt]")).join(`\n${lead}`);
  return s.slice(0, had[0].from) + body + s.slice(had.at(-1)!.to);
}
/** A new figure. */
export function figure(names: string[], caption: string): string {
  const one = `\\begin{figure}\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{${names[0]}}\n  \\caption{${caption}}\n\\end{figure}`;
  return names.length > 1 ? setPics(one, names.map((name) => ({ name, opts: "" }))) : one;
}
