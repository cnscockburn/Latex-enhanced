/**
 * The paper's diagrams, kept together in one file that the document setup reads:
 *
 *     \ifdiagram{flow}
 *     \begin{tikzpicture}
 *       …
 *     \end{tikzpicture}
 *     \fi
 *
 * `\diagram{flow}` draws one in the paper. It reads the same file again and keeps only the part it was asked for,
 * so anything TikZ can do works there, and any LaTeX program prints it without this app.
 * This reads and changes that file. It is pure: every change is given back, not made.
 */
import { need, slug, unique } from "./elements";
import { closeBrace, END, TAIL, type Doc, type Span } from "./parse";
import { readPlot, type Change } from "./plot";

/** `from` to `to` is the whole of it in the file, and `open` to `close` what it draws. */
export interface Diagram extends Span { name: string; at: Span; open: number; close: number; code: string }
export const isLibrary = (t: string) => /\\ifdiagram\b/.test(t);
/** The start of a new file. `path` is how LaTeX is asked for it again. */
export const blankLibrary = (path: string) => `% The paper’s diagrams. \\diagram{name} in the paper draws one of them.
\\providecommand{\\diagramname}{}
\\providecommand{\\diagramtrim}{\\ifdim\\lastskip>0pt\\unskip\\expandafter\\diagramtrim\\fi}
\\providecommand{\\ifdiagram}[1]{\\def\\diagramhere{#1}\\ifx\\diagramhere\\diagramname\\endlinechar=13 }
\\providecommand{\\diagram}[1]{\\leavevmode\\hbox{\\def\\diagramname{#1}\\endlinechar=-1 \\input{${path.replace(/\.tex$/i, "")}}\\diagramtrim}}`;

/** Every diagram in the file's text, which begins at `off`. */
export function readDiagrams(t: string, off = 0): Map<string, Diagram> {
  const out = new Map<string, Diagram>(), re = /^[ \t]*\\ifdiagram[ \t]*\{([^{}\n]*)\}[ \t]*\n?/gm;
  for (let m; (m = re.exec(t)); ) {
    // LaTeX looks for the matching \fi even in what it leaves out, so the conditions inside are counted.
    const open = m.index + m[0].length, scan = /(?<!\\)%[^\n]*|\\(if[a-zA-Z@]*|fi)(?![a-zA-Z@])|\\./g;
    let depth = 1, end = -1;
    scan.lastIndex = open;
    for (let x; (x = scan.exec(t)); ) {
      if (!x[1] || x[1] === "iff" || x[1] === "ifthenelse") continue;
      if (x[1] === "ifdiagram") break;
      depth += x[1] === "fi" ? -1 : 1;
      if (!depth) { end = x.index; break; }
    }
    if (end < 0) { re.lastIndex = open; continue; }
    const close = open + t.slice(open, end).trimEnd().length, name = m[1].trim(), a = m.index + m[0].indexOf("{") + 1;
    if (name && !out.has(name)) out.set(name, { name, at: { from: off + a, to: off + a + m[1].length }, from: off + m.index, to: off + end + 3, open: off + Math.min(open, close), close: off + close, code: t.slice(Math.min(open, close), close) });
    re.lastIndex = end + 3;
  }
  return out;
}
/** Every place the paper draws this one. */
export function drawsOf(s: string, d: Doc, name: string): Span[] {
  return [...s.slice(d.bodyFrom, d.bodyTo).matchAll(/(?<!\\)%.*|\\diagram[ \t]*\{([^{}\n]*)\}/g)].flatMap((m) => { if (m[1]?.trim() !== name) return []; const to = d.bodyFrom + m.index + m[0].length - 1; return [{ from: to - m[1].length, to }]; });
}
/** Names the paper asks for that the file doesn't have. */
export function lostDiagrams(s: string, d: Doc): string[] {
  if (!d.library) return [];
  return [...new Set([...s.slice(d.bodyFrom, d.bodyTo).matchAll(/(?<!\\)%.*|\\diagram[ \t]*\{([^{}\n]*)\}/g)].flatMap((m) => (m[1] !== undefined && !d.diagrams.has(m[1].trim()) ? [m[1].trim()] : [])))];
}

const plain = (t: string) => t.replace(/(?<!\\)%.*/g, (c) => " ".repeat(c.length));
/** What LaTeX has to draw in a figure: diagrams from the file, and drawings written where they stand. */
export function sketches(src: string, d: Doc): { name: string | null; code: string | null; from: number; to: number }[] {
  const out: ReturnType<typeof sketches> = [], t = plain(src);
  for (const m of t.matchAll(/\\diagram[ \t]*\{([^{}\n]*)\}|\\begin\{tikzpicture\}[\s\S]*?\\end\{tikzpicture\}/g)) {
    const to = m.index + m[0].length, x = m[1] === undefined ? null : d.diagrams.get(m[1].trim());
    if (m[1] !== undefined && !d.library) continue;
    out.push({ name: m[1]?.trim() ?? null, code: m[1] === undefined ? src.slice(m.index, to) : x ? x.code : null, from: m.index, to });
  }
  return out;
}
/** All of a figure's drawing as one piece of code, side by side as they are written. `lost` names what the file doesn't have. */
export function sketchOf(src: string, d: Doc): { code: string; name: string; lost: string | null } | null {
  const l = sketches(src, d);
  return l.length ? { code: l.map((x) => x.code ?? "").join("\n\\quad\n").trim(), name: l.map((x) => x.name ?? "").filter(Boolean).join(", "), lost: l.find((x) => x.code === null)?.name ?? null } : null;
}
/** Drawings written in the text, which could move to the file. */
export function strays(s: string, d: Doc): (Span & { obj: number; num: string })[] {
  return d.objs.filter((o) => o.kind === "figure").flatMap((o) => { const src = s.slice(o.from, o.to); return readPlot(src) ? [] : sketches(src, d).filter((x) => x.name === null).map((x) => ({ from: o.from + x.from, to: o.from + x.to, obj: o.from, num: o.num ?? "" })); });
}

// --- the setup LaTeX needs to draw one on its own ---
/** The document setup as it is on screen, with the files it reads written out in it. */
export function prelude(s: string, d: Doc): string {
  let head = s.slice(0, d.bodyFrom).replace(/\\begin\{document\}\s*$/, "");
  if (!/\\documentclass/.test(plain(head))) head = "\\documentclass{article}\n\\usepackage{tikz}\n";
  const put = (t: string, depth: number): string => (depth > 4 ? t : t.replace(/(?<!\\)%.*|\\(?:input|include)\s*\{([^{}]+)\}/g, (m, name?: string) => {
    const f = name && d.tails.find((x) => /\.tex$/i.test(x.path) && x.path.replace(/\.tex$/i, "").endsWith(name.trim().replace(/^\.\//, "").replace(/\.tex$/i, "")));
    if (!f) return m;
    const x = s.slice(f.open, f.close), first = [...d.diagrams.values()].map((g) => g.from).filter((g) => g >= f.open && g < f.close);
    return `\n${isLibrary(x) ? x.slice(0, Math.min(x.length, ...first.map((g) => g - f.open))) : put(x, depth + 1)}\n`;
  }));
  return put(head, 0);
}
const PAGE = "\\makeatletter\\def\\diagrampage{\\hoffset=-1in \\voffset=-1in \\ifdefined\\pagewidth \\pagewidth=\\dimexpr\\wd0+4pt\\relax \\pageheight=\\dimexpr\\ht0+\\dp0+4pt\\relax\\else \\pdfpagewidth=\\dimexpr\\wd0+4pt\\relax \\pdfpageheight=\\dimexpr\\ht0+\\dp0+4pt\\relax\\fi \\shipout\\vbox{\\kern2pt\\hbox{\\kern2pt\\box0}}}\\makeatother";
/** A document that draws each of these on a page of its own, exactly as big as it is. `lines` are where each begins. */
export function sheetOf(head: string, codes: string[]): { source: string; lines: number[] } {
  const tikz = /\\(usepackage|RequirePackage)\s*(\[[^\]]*\])?\s*\{[^}]*\b(tikz|pgfplots|tikz-cd|circuitikz)\b/.test(plain(head)) ? "" : "\\usepackage{tikz}\n", lines: number[] = [];
  // A diagram still being written may need a library the file doesn't load yet.
  const more = lacking(codes.join("\n"), head);
  let source = `${head.trimEnd()}\n${tikz}${more.length ? `\\usetikzlibrary{${more.join(", ")}}\n` : ""}${PAGE}\n\\begin{document}\n`;
  for (const c of codes) { lines.push(source.split("\n").length); source += `\\setbox0\\hbox{${c.trim()}\n\\unskip}\\diagrampage\n`; }
  return { source: `${source}\\end{document}\n`, lines };
}

// --- changing the file ---
/** A name LaTeX and a person can both read. */
export const nameOf = (want: string, d: Doc) => unique(slug(want), d.diagrams);
export const badName = (t: string) => (/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(t) ? null : "Use letters, numbers, spaces and dashes");
/** Takes away the indent that every line shares. */
export function dedent(t: string): string {
  const l = t.replace(/\t/g, "  ").split("\n"), n = Math.min(...l.slice(1).filter((x) => x.trim()).map((x) => /^ */.exec(x)![0].length));
  return l.map((x, i) => (i && Number.isFinite(n) ? x.slice(n) : x)).join("\n").trim();
}
const LIBS: [string, RegExp][] = [
  ["arrows.meta", /\{?\b(Stealth|Latex|Triangle|Circle|Kite|Computer Modern Rightarrow|Straight Barb)\b[^;\n]*[-,\]}]/], ["positioning", /\b(right|left|above|below|above right|above left|below right|below left)\s*=\s*([\d.]+\s*(cm|mm|pt|em|ex)?\s*(and [\d.]+\s*(cm|mm|pt|em|ex)?\s*)?)?of\b/], ["calc", /\(\s*\$/], ["fit", /\bfit\s*=/],
  ["matrix", /\bmatrix of (math )?nodes\b/], ["shapes.geometric", /\b(diamond|ellipse|trapezium|cylinder|regular polygon|star|isosceles triangle)\b/], ["decorations.pathreplacing", /\bbrace\b/], ["decorations.pathmorphing", /\b(snake|zigzag|coil)\b/], ["patterns", /\bpattern\s*=/], ["backgrounds", /\bon background layer\b/], ["trees", /\bgrow cyclic\b/], ["mindmap", /\bmindmap\b/], ["automata", /\b(state|initial|accepting)\b\s*[,\]]/],
];
/** The parts of TikZ this code uses that the paper doesn't load yet. */
export const missingLibs = (code: string, s: string, d: Doc): string[] => lacking(code, prelude(s, d));
function lacking(code: string, head: string): string[] {
  const have = new Set([...plain(head).matchAll(/\\usetikzlibrary\s*\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim())));
  return LIBS.filter(([n, re]) => !have.has(n) && re.test(plain(code))).map(([n]) => n);
}
function libs(code: string, s: string, d: Doc): Change[] {
  const f = d.library, miss = f ? missingLibs(code, s, d) : [];
  if (!f || !miss.length) return [];
  const t = s.slice(f.open, f.close), had = /^[ \t]*\\usetikzlibrary\s*\{([^}]*)/m.exec(t);
  if (had) { const at = f.open + had.index + had[0].length; return [{ from: at, to: at, insert: `${had[1].trim() ? ", " : ""}${miss.join(", ")}` }]; }
  const e = t.indexOf("\n"), at = f.open + (t.startsWith("%") ? (e < 0 ? t.length : e) : 0);
  return [{ from: at, to: at, insert: t.startsWith("%") ? `\n\\usetikzlibrary{${miss.join(", ")}}` : `\\usetikzlibrary{${miss.join(", ")}}\n` }];
}
const entry = (name: string, code: string) => `\\ifdiagram{${name}}\n${code.trim()}\n\\fi`;
/** Puts a diagram in the file. Without one, makes it at `path` and has the document setup read it. */
export function addDiagram(s: string, d: Doc, name: string, code: string, path: string): Change[] {
  const f = d.library;
  if (f) {
    // LaTeX reads nothing after \endinput.
    const all = s.slice(f.open, f.close), stop = /^[ \t]*\\endinput\b/m.exec(all), had = (stop ? all.slice(0, stop.index) : all).trimEnd(), at = f.open + had.length;
    return [...libs(code, s, d), { from: at, to: at, insert: `${had ? "\n\n" : ""}${entry(name, code)}${stop && !had ? "\n" : ""}` }];
  }
  const miss = missingLibs(code, s, d), at = s.lastIndexOf("\n", d.bodyFrom - 1) + 1, head = blankLibrary(path).replace("\n", miss.length ? `\n\\usetikzlibrary{${miss.join(", ")}}\n` : "\n"), pack = need(s, d, ["tikz"]).change;
  return [...(pack ? [pack] : []), { from: at, to: at, insert: `\\input{${path.replace(/\.tex$/i, "")}}\n` }, { from: s.length, to: s.length, insert: `${TAIL}${path}\n${head}\n\n${entry(name, code)}\n\n${END}` }];
}
export const setCode = (s: string, d: Doc, name: string, code: string): Change[] => { const x = d.diagrams.get(name); return x ? [...libs(code, s, d), { from: x.open, to: x.close, insert: code.replace(/\s+$/, "") || "\\begin{tikzpicture}\n\\end{tikzpicture}" }] : []; };
export const renameDiagram = (s: string, d: Doc, name: string, to: string): Change[] => { const x = d.diagrams.get(name); return x ? [...drawsOf(s, d, name), x.at].map((r) => ({ from: r.from, to: r.to, insert: to })) : []; };
export function removeDiagram(s: string, d: Doc, name: string): Change[] {
  const x = d.diagrams.get(name), f = d.library;
  if (!x || !f) return [];
  let { from, to } = x;
  while (to < f.close && /\s/.test(s[to])) to++;
  if (to >= f.close) while (from > f.open && /\s/.test(s[from - 1])) from--;
  return [{ from, to, insert: "" }];
}
/** Moves a drawing out of the text and into the file, leaving its name where it stood. */
export const adopt = (s: string, d: Doc, at: Span, name: string, path: string): Change[] => [{ from: at.from, to: at.to, insert: `\\diagram{${name}}` }, ...addDiagram(s, d, name, dedent(s.slice(at.from, at.to)), path)];
export const figureOf = (name: string, caption = "") => `\\begin{figure}[htbp]\n  \\centering\n  \\diagram{${name}}\n  \\caption{${caption}}\n\\end{figure}`;
/** Whether every bracket, environment and condition is closed. If not, the rest of the file would be read as part of it. */
export function unclosed(code: string): string | null {
  const t = plain(code), open: string[] = [];
  for (const m of t.matchAll(/\\(begin|end)\s*\{([^}]*)\}/g)) { if (m[1] === "begin") open.push(m[2]); else if (open.pop() !== m[2]) return `\\end{${m[2]}} has no \\begin{${m[2]}} before it`; }
  if (open.length) return `\\begin{${open.at(-1)}} has no \\end{${open.at(-1)}}`;
  if (closeBrace(`{${t}}`, 0) !== t.length + 2) return "A bracket isn’t closed";
  const ifs = [...t.matchAll(/\\(if[a-zA-Z@]*|fi)(?![a-zA-Z@])/g)].filter((m) => m[1] !== "iff" && m[1] !== "ifthenelse").reduce((n, m) => (n < 0 ? n : n + (m[1] === "fi" ? -1 : 1)), 0);
  return ifs ? "A condition isn’t closed with \\fi" : null;
}

/** What a new diagram can start from. */
export const STARTS: [name: string, code: string][] = [
  ["Boxes and arrows", "\\begin{tikzpicture}[box/.style={draw, rounded corners, inner sep=6pt}, node distance=10mm]\n  \\node (a) [box] {First};\n  \\node (b) [box, right=of a] {Second};\n  \\node (c) [box, right=of b] {Third};\n  \\draw[->] (a) -- (b);\n  \\draw[->] (b) -- (c);\n\\end{tikzpicture}"],
  ["Tree", "\\begin{tikzpicture}[level distance=14mm, sibling distance=24mm]\n  \\node {Whole}\n    child { node {Part one} }\n    child { node {Part two} }\n    child { node {Part three} };\n\\end{tikzpicture}"],
  ["Cycle", "\\begin{tikzpicture}\n  \\foreach \\name/\\angle in {Plan/90, Collect/330, Revise/210}\n    \\node (\\name) at (\\angle:18mm) {\\name};\n  \\draw[->] (Plan) to[bend left=30] (Collect);\n  \\draw[->] (Collect) to[bend left=30] (Revise);\n  \\draw[->] (Revise) to[bend left=30] (Plan);\n\\end{tikzpicture}"],
  ["Axes", "\\begin{tikzpicture}\n  \\draw[->] (0,0) -- (5,0) node[right] {$x$};\n  \\draw[->] (0,0) -- (0,3) node[above] {$y$};\n  \\draw[thick] (0,0.4) .. controls (2,0.6) and (3,2.4) .. (4.6,2.6);\n\\end{tikzpicture}"],
];
