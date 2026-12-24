/**
 * Reads a .tex document into the pieces the editor draws.
 *
 * It never changes the text. Anything it does not recognise is reported as
 * `code`, so the editor can show it as written instead of hiding it.
 */
import { isLibrary, readDiagrams, type Diagram } from "./diagrams";
import { readBib, shortNames, sortKey, yearOf, type Entry } from "./bib";

/**
 * A paper in several files is edited as one text. Private-use characters mark
 * where each file starts and ends; `project.ts` puts them in and takes them out.
 */
export const IN = "\ue000", OUT = "\ue001", TAIL = "\ue002", END = "\ue003";

export type ObjKind =
  | "math" | "display" | "cite" | "ref" | "figure" | "table"
  | "title" | "preamble" | "refs" | "note" | "macro";

export interface Span { from: number; to: number }

/** Something drawn as a whole and edited in the right column. */
export interface Obj extends Span {
  kind: ObjKind;
  /** Range the drawing replaces: whole lines when `block` is true. */
  dFrom: number;
  dTo: number;
  block: boolean;
  region: number;
  /** Equation, figure or table number. */
  num?: string;
  /** Citation or reference keys. */
  keys?: string[];
}

export type WrapStyle = "em" | "bf" | "tt" | "sc" | "ul" | "so" | "sup" | "sub" | "link" | "url" | "plain" | "h1" | "h2" | "h3" | "h4";

/** Text you type directly, whose surrounding command is hidden. */
export interface Wrap extends Span {
  style: WrapStyle;
  open: number;
  close: number;
  region: number;
  /** What \ref prints, and what the heading itself shows. */
  num?: string;
  mark?: string;
  label?: string;
}

/** One of the paper's other files, inside the whole text. Same shape as a Wrap: the ends are protected. */
export interface FileSpan extends Span { open: number; close: number; path: string }
export interface Def extends Span { nargs: number; opt?: string; body: string }
export interface Ref extends Span { label: string; bodyFrom: number; entry?: Entry }

/** Source that is hidden, or shown as different characters. */
export interface Hide extends Span {
  text?: string;
  bullet?: string;
  cls?: string;
  depth?: number;
  block?: boolean;
}

export interface Region extends Span {
  title: string;
  level: number;
  num: string;
  mark: string;
  /** Regions whose headings stay lit while this one is being edited. */
  path: number[];
}

export interface Doc {
  objs: Obj[];
  wraps: Wrap[];
  hides: Hide[];
  code: Span[];
  comments: Span[];
  /** Newlines inside a paragraph, drawn as a space. */
  joins: Span[];
  /** Blank lines, by line start. */
  gaps: number[];
  lines: { pos: number; cls: string }[];
  regions: Region[];
  labels: Map<string, string>;
  /** “Section”, “Figure” and so on, for \cref. */
  names: Map<string, string>;
  bib: Map<string, Ref>;
  /** Keys in the order the reference list prints them. */
  cited: string[];
  /** Citations print as [1] rather than (Smith 2020). */
  numeric: boolean;
  /** \cite reads “Smith (2020)”. */
  textual: boolean;
  defs: Map<string, Def>;
  files: FileSpan[];
  /** Files kept after the end of the document: bibliographies and preamble inputs. */
  tails: FileSpan[];
  /** The file of diagrams, if the paper has one, and what is in it. */
  library: FileSpan | null;
  diagrams: Map<string, Diagram>;
  graphics: string[];
  roman: boolean;
  fields: Map<string, Span>;
  macros: string;
  bodyFrom: number;
  bodyTo: number;
}

/** A range being edited in the right column: kept whole even while it is half-typed. */
export interface Hole extends Span { kind: ObjKind }

const MATH_ENV = /^(equation|align|gather|multline|eqnarray|displaymath|math|flalign|alignat)\*?$/;
const HEADS: Record<string, number> = { chapter: 1, section: 1, subsection: 2, subsubsection: 3, paragraph: 4 };
const STYLES: Record<string, WrapStyle> = { emph: "em", textit: "em", textbf: "bf", texttt: "tt", textsc: "sc", underline: "ul" };
Object.assign(STYLES, { textsl: "em", uline: "ul", sout: "so", textsuperscript: "sup", textsubscript: "sub", textsf: "plain", textrm: "plain", textnormal: "plain", textup: "plain", textmd: "plain", text: "plain", mbox: "plain", num: "plain" });
const ACCENTS: Record<string, string> = { "'": "\u0301", "`": "\u0300", "^": "\u0302", '"': "\u0308", "~": "\u0303", "=": "\u0304", ".": "\u0307", c: "\u0327", v: "\u030c", H: "\u030b", u: "\u0306", k: "\u0328", r: "\u030a", d: "\u0323", b: "\u0331" };
/** Set-up and spacing: nothing to read, so nothing is shown. The number is how many arguments follow. */
const SILENT: Record<string, number> = {
  noindent: 0, indent: 0, centering: 0, raggedright: 0, raggedleft: 0, newpage: 0, clearpage: 0, cleardoublepage: 0, pagebreak: 0, linebreak: 0, bigskip: 0, medskip: 0, smallskip: 0, par: 0, hfill: 0, vfill: 0,
  sloppy: 0, fussy: 0, balance: 0, flushbottom: 0, raggedbottom: 0, FloatBarrier: 0, protect: 0, xspace: 0, relax: 0, tableofcontents: 0, listoffigures: 0, listoftables: 0, frontmatter: 0, mainmatter: 0, backmatter: 0,
  tiny: 0, scriptsize: 0, footnotesize: 0, small: 0, normalsize: 0, large: 0, Large: 0, LARGE: 0, huge: 0, Huge: 0, bfseries: 0, itshape: 0, normalfont: 0, selectfont: 0, singlespacing: 0, doublespacing: 0, onehalfspacing: 0,
  onecolumn: 0, twocolumn: 0, IEEEpeerreviewmaketitle: 0, IEEEoverridecommandlockouts: 0, makeatletter: 0, makeatother: 0, linenumbers: 0,
  vspace: 1, hspace: 1, vskip: 0, pagestyle: 1, thispagestyle: 1, pagenumbering: 1, bibliographystyle: 1, addbibresource: 1, graphicspath: 1, markright: 1, phantomsection: 0, enlargethispage: 1, color: 1,
  markboth: 2, setlength: 2, addtolength: 2, setcounter: 2, addtocounter: 2, addcontentsline: 3, renewcommand: 2, newcommand: 2, numberwithin: 2,
};
const THEOREMS = ["theorem", "lemma", "corollary", "proposition", "definition", "remark", "example", "conjecture", "claim"];
const roman = (n: number) => { let r = ""; for (const [v, t] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]] as const) while (n >= v) { r += t; n -= v; } return r; };
const letter = (n: number) => String.fromCharCode(64 + Math.max(1, Math.min(n, 26)));
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const SYMBOLS: Record<string, string> = {
  "%": "%", "&": "&", _: "_", "#": "#", $: "$", "{": "{", "}": "}", ",": "\u2009", " ": " ",
  ldots: "…", dots: "…", LaTeX: "LaTeX", TeX: "TeX", textendash: "–", textemdash: "—", S: "§", P: "¶", copyright: "©",
  "-": "", "/": "", "@": "", ";": "\u2005", ":": "\u2005", "!": "", quad: "\u2003", qquad: "\u2003\u2003", newline: "↵", textbackslash: "\\", textasciitilde: "~", textasciicircum: "^", textless: "<", textgreater: ">", textbar: "|",
  textquoteright: "’", textquoteleft: "‘", textquotedblleft: "“", textquotedblright: "”", textregistered: "®", texttrademark: "™", textdegree: "°", degree: "°", textperiodcentered: "·", textbullet: "•", pounds: "£", euro: "€", texteuro: "€",
  ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", i: "ı", j: "ȷ", dag: "†", ddag: "‡", slash: "/", BibTeX: "BibTeX", eg: "e.g.", ie: "i.e.",
};

/** Index just past the brace group opening at `i`, or -1 if it never closes. */
export function closeBrace(s: string, i: number, end = s.length, open = "{", shut = "}"): number {
  if (s[i] !== open) return -1;
  let depth = 0;
  for (; i < end; i++) {
    const c = s[i];
    if (c === "\\") i++;
    else if (c === "%") { while (i < end && s[i] !== "\n") i++; }
    else if (c === open) depth++;
    else if (c === shut && --depth === 0) return i + 1;
  }
  return -1;
}

function findEnd(s: string, name: string, from: number, end: number): [number, number] | null {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<!\\\\)%.*|\\\\(begin|end)\\{${esc}\\}`, "g");
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(s); m && m.index < end; m = re.exec(s)) {
    if (m[1] === "begin") depth++;
    else if (m[1] === "end" && --depth === 0) return [m.index, m.index + m[0].length];
  }
  return null;
}

/** Reads \newcommand and \def, for macros used in the text and in maths. */
function readDefs(s: string, at: number, d: Doc) {
  for (const m of s.matchAll(/^[ \t]*\\(re|provide)?(newcommand|def|DeclareMathOperator|DeclareRobustCommand)\b\*?/gm)) {
    let j = m.index + m[0].length, name = "", nargs = 0, opt: string | undefined;
    if (m[2] === "def") {
      const h = /^\s*\\([a-zA-Z]+)([^{\n]*)/.exec(s.slice(j, j + 200));
      if (!h) continue;
      name = h[1]; nargs = h[2].split("#").length - 1; j += h[0].length;
    } else {
      const h = /^\s*(?:\{\s*\\([a-zA-Z]+)\s*\}|\\([a-zA-Z]+))\s*(?:\[(\d)\])?/.exec(s.slice(j, j + 200));
      if (!h) continue;
      name = h[1] ?? h[2]; nargs = Number(h[3] ?? 0); j += h[0].length;
      if (s[j] === "[") { const n = closeBrace(s, j, s.length, "[", "]"); if (n < 0) continue; opt = s.slice(j + 1, n - 1); j = n; }
      while (/\s/.test(s[j] ?? "")) j++;
    }
    const e = closeBrace(s, j);
    if (e < 0) continue;
    if (m[2] !== "DeclareMathOperator") d.defs.set(name, { from: at + m.index + m[0].search(/\\/), to: at + e, nargs, opt, body: s.slice(j + 1, e - 1) });
    d.macros += s.slice(m.index, e) + "\n";
  }
}
/** A macro written out in full, or null if its arguments aren't all there. */
export function expand(src: string, d: Doc): string | null {
  const m = /^\\([a-zA-Z]+)/.exec(src), def = m && d.defs.get(m[1]);
  if (!def) return null;
  let i = m[0].length;
  const args: string[] = [];
  if (def.opt !== undefined) { if (src[i] === "[") { const n = closeBrace(src, i, src.length, "[", "]"); args.push(src.slice(i + 1, n - 1)); i = n; } else args.push(def.opt); }
  while (args.length < def.nargs) { const n = closeBrace(src, i); if (n < 0) return null; args.push(src.slice(i + 1, n - 1)); i = n; }
  const out = def.body.replace(/#(\d)/g, (_, k) => args[Number(k) - 1] ?? "");
  return out.length > 20000 ? null : out;
}
let deep = 0, spent = 0;
/** Reads what a macro stands for. Macros can ask for each other without end, so after a few it is `or` instead. */
export function unfold<T>(read: () => T, or: () => T): T {
  if (!deep) spent = 0;
  if (deep > 5 || ++spent > 200) return or();
  deep++;
  try { return read(); } finally { deep--; }
}

const CITE = /(?<!\\)%.*|\\(?:no|paren|text|auto|foot|super|full|smart)?[cC]ite[a-zA-Z]*\*?((?:\[[^\]]*\])*)\{([^}]*)\}/g;

/** `base` supplies macros and labels when reading a fragment, such as a caption. */
export function parse(s: string, hole?: Hole, base?: Doc): Doc {
  const d: Doc = {
    objs: [], wraps: [], hides: [], code: [], comments: [], joins: [], gaps: [], lines: [],
    regions: [{ from: 0, to: s.length, title: "", level: 0, num: "", mark: "", path: [0] }],
    labels: new Map(), names: new Map(), bib: new Map(), cited: [], numeric: false, textual: false, defs: base?.defs ?? new Map(), files: [], tails: [], library: base?.library ?? null, diagrams: base?.diagrams ?? new Map(), graphics: [], roman: false,
    fields: new Map(), macros: base?.macros ?? "", bodyFrom: 0, bodyTo: s.length,
  };
  const tailAt = s.indexOf(TAIL), mainEnd = tailAt < 0 ? s.length : tailAt;
  let cur = "", curName = "Section", appendix = false, titled = false, titleHere = false, shift = 0;
  const theorems = new Map<string, { name: string; counter: string; within: string; star: boolean }>(), tally = new Map<string, number>();
  const label = (key: string, num: string, name: string) => { d.labels.set(key, num); d.names.set(key, name); };
  const count = [0, 0, 0, 0, 0];
  let eq = 0, fig = 0, tab = 0, region = 0, bibN = 0, notes = 0;
  const newlines: number[] = [];
  const hardStart = new Set<number>();
  const hardEnd = new Set<number>();

  const lineStart = (i: number) => s.lastIndexOf("\n", i - 1) + 1;
  const lineEnd = (i: number) => { const e = s.indexOf("\n", i); return e < 0 ? s.length : e; };
  /** Widens a range to whole lines if only spaces surround it. */
  const whole = (from: number, to: number): Span | null => {
    const a = lineStart(from), b = lineEnd(to);
    return s.slice(a, from).trim() || s.slice(to, b).trim() ? null : { from: a, to: b };
  };
  const hard = (from: number, to: number) => { hardStart.add(lineStart(from)); hardEnd.add(lineEnd(to)); };

  function obj(kind: ObjKind, from: number, to: number, wantBlock: boolean, more: Partial<Obj> = {}) {
    const w = wantBlock ? whole(from, to) : null;
    if (w) hard(from, to);
    d.objs.push({ kind, from, to, dFrom: w ? w.from : from, dTo: w ? w.to : to, block: !!w, region, ...more });
  }
  function hideLine(from: number, to: number) {
    const w = whole(from, to);
    if (w) { hard(from, to); d.hides.push({ ...w, block: true }); } else d.hides.push({ from, to });
  }
  const labelsIn = (from: number, to: number, num: string, name: string) => {
    for (const m of s.slice(from, to).matchAll(/\\label\{([^}]*)\}/g)) label(m[1], num, name);
  };
  function display(from: number, to: number, env: string) {
    let num: string | undefined;
    if (env && !env.endsWith("*") && env !== "displaymath" && env !== "math") {
      const src = s.slice(from, to);
      const rows = /^(align|gather|eqnarray|flalign|alignat)/.test(env)
        ? src.replace(/\\begin\{(\w*matrix|cases|aligned|split|array)\}[\s\S]*?\\end\{\1\}/g, "").split("\\\\") : [src];
      const first = eq + 1;
      for (const r of rows) {
        if (/\\(nonumber|notag)\b/.test(r) || !r.replace(/\\(begin|end)\{[^}]*\}/g, "").trim()) continue;
        eq++;
        labelsIn2(r, String(eq));
      }
      if (eq >= first) num = eq > first ? `${first}–${eq}` : `${eq}`;
    }
    obj("display", from, to, true, { num });
  }
  function labelsIn2(src: string, num: string) {
    for (const m of src.matchAll(/\\label\{([^}]*)\}/g)) label(m[1], num, "Equation");
  }
  function float(kind: "figure" | "table", from: number, to: number) {
    const has = /\\caption/.test(s.slice(from, to));
    const n = has ? (kind === "figure" ? ++fig : ++tab) : 0, num = has ? (d.roman && kind === "table" ? roman(n) : String(n)) : undefined;
    if (num) labelsIn(from, to, num, cap(kind));
    obj(kind, from, to, true, { num });
  }

  function text(i: number, end: number, list: { kind: string; n: number; depth: number } | null) {
    while (i < end) {
      if (hole && i === hole.from && hole.to > hole.from) {
        const src = s.slice(hole.from, hole.to);
        if (hole.kind === "display") display(hole.from, hole.to, /^\s*\\begin\{([^}]*)/.exec(src)?.[1] ?? "");
        else if (hole.kind === "figure" || hole.kind === "table") float(hole.kind, hole.from, hole.to);
        else obj(hole.kind, hole.from, hole.to, false, hole.kind === "note" ? { num: String(++notes) }
          : { keys: /\{([^}]*)\}?\s*$/.exec(src)?.[1].split(",").map((k) => k.trim()) ?? [] });
        i = hole.to;
        continue;
      }
      const c = s[i];
      if (c === "\n") { newlines.push(i); i++; continue; }
      if (c === "%") {
        const e = Math.min(lineEnd(i), end);
        d.comments.push({ from: i, to: e });
        hardEnd.add(e);
        if (!s.slice(lineStart(i), i).trim()) hardStart.add(lineStart(i));
        i = e;
        continue;
      }
      if (c === "$") {
        const dbl = s[i + 1] === "$", mark = dbl ? "$$" : "$";
        let j = i + mark.length;
        while (j < end && !s.startsWith(mark, j) && !/^\n[ \t]*\n/.test(s.slice(j, j + 40))) j += s[j] === "\\" ? 2 : 1;
        if (j < end && s.startsWith(mark, j) && s.slice(i + mark.length, j).trim()) {
          j += mark.length;
          if (dbl) display(i, j, ""); else obj("math", i, j, false);
          i = j;
        } else { d.code.push({ from: i, to: i + mark.length }); i += mark.length; }
        continue;
      }
      if (c === "{") {
        const b = closeBrace(s, i, end);
        if (b < 0) { d.code.push({ from: i, to: i + 1 }); i++; continue; }
        if (b === i + 2) d.hides.push({ from: i, to: b });
        else { d.wraps.push({ from: i, open: i + 1, close: b - 1, to: b, style: "plain", region }); text(i + 1, b - 1, list); }
        i = b;
        continue;
      }
      if (c === "~") { d.hides.push({ from: i, to: i + 1, text: "\u00a0" }); i++; continue; }
      const punct = s.startsWith("---", i) ? ["---", "—"] : s.startsWith("--", i) ? ["--", "–"]
        : s.startsWith("``", i) ? ["``", "“"] : s.startsWith("''", i) ? ["''", "”"] : c === "`" ? ["`", "‘"] : c === "'" ? ["'", "’"] : null;
      if (punct && i + punct[0].length <= end) {
        d.hides.push({ from: i, to: i + punct[0].length, text: punct[1] });
        i += punct[0].length;
        continue;
      }
      if (c !== "\\") { i++; continue; }
      i = command(i, end, list);
    }
  }

  function accent(i: number, end: number): boolean {
    const m = /^\\(?:(['`^"~=.])\s*|([cvHukrdb])(?=[{ ]) ?)(?:\{\\?([a-zA-Z])\}|\\?([a-zA-Z]))/.exec(s.slice(i, Math.min(i + 8, end)));
    if (!m) return false;
    d.hides.push({ from: i, to: i + m[0].length, text: ((m[3] ?? m[4]) + ACCENTS[m[1] ?? m[2]]).normalize("NFC") });
    return true;
  }
  /** Lines from `a` to `b` get a class. */
  const dress = (a: number, b: number, cls: string) => { for (let p = lineEnd(a) + 1; p < lineStart(b); p = lineEnd(p) + 1) d.lines.push({ pos: p, cls }); };
  function headNumber(level: number): { num: string; mark: string } {
    const c = count, top = appendix ? letter(c[1]) : d.roman ? roman(c[1]) : String(c[1]);
    if (!d.roman) { const num = [top, ...c.slice(2, level + 1)].join("."); return { num, mark: num }; }
    if (level === 1) return { num: top, mark: top };
    const second = `${top}-${letter(c[2])}`;
    return level === 2 ? { num: second, mark: letter(c[2]) } : { num: `${second}${c[3]}`, mark: `${c[3]})` };
  }

  function command(i: number, end: number, list: { kind: string; n: number; depth: number } | null): number {
    const m = /^\\([a-zA-Z]+)(\*?)/.exec(s.slice(i, i + 60));
    if (!m) {
      const sym = s[i + 1];
      if (accent(i, end)) return d.hides.at(-1)!.to;
      if (sym === "[" || sym === "(") {
        const e = s.indexOf(sym === "[" ? "\\]" : "\\)", i + 2);
        if (e >= 0 && e + 2 <= end) {
          if (sym === "[") display(i, e + 2, ""); else obj("math", i, e + 2, false);
          return e + 2;
        }
      } else if (sym === "\\") { d.hides.push({ from: i, to: i + 2, text: "↵" }); return i + 2; }
      else if (sym && sym in SYMBOLS) { d.hides.push({ from: i, to: i + 2, text: SYMBOLS[sym] }); return i + 2; }
      d.code.push({ from: i, to: Math.min(i + 2, end) });
      return Math.min(i + 2, end);
    }
    const name = m[1], star = m[2];
    let at = i + m[0].length;

    if (name === "begin") {
      const b = closeBrace(s, at, end);
      const env = b > 0 ? s.slice(at + 1, b - 1) : "";
      const e = env ? findEnd(s, env, b, end) : null;
      if (!e) { const to = b > 0 ? b : at; d.code.push({ from: i, to }); return to; }
      if (MATH_ENV.test(env)) display(i, e[1], env);
      else if (/^(figure|wrapfigure)\*?$/.test(env) || env === "tikzpicture") float("figure", i, e[1]);
      else if (/^(table|tabular|longtable)[*x]?$/.test(env)) float("table", i, e[1]);
      else if (env === "thebibliography") obj("refs", i, e[1], true);
      else if (theorems.has(env) || env === "proof") {
        const t = theorems.get(env), opt = s[b] === "[" ? closeBrace(s, b, e[0], "[", "]") : -1, open = opt > 0 ? opt : b, extra = opt > 0 ? s.slice(b + 1, opt - 1) : "";
        let title = extra || "Proof";
        if (t) {
          const key = t.within ? `${t.counter}@${count[1]}` : t.counter, n = (tally.get(key) ?? 0) + 1;
          if (!t.star) { tally.set(key, n); cur = t.within ? `${headNumber(1).num}.${n}` : String(n); curName = t.name; }
          title = `${t.name}${t.star ? "" : ` ${cur}`}${extra ? ` (${extra})` : ""}`;
        }
        hideLine(i, open);
        Object.assign(d.hides.at(-1)!, { text: title, cls: "env" });
        text(open, e[0], list);
        dress(open, e[0], t ? "l-thm" : "l-proof");
        hideLine(e[0], e[1]);
      } else if (/^(IEEE)?keywords?$/i.test(env)) {
        hideLine(i, b);
        Object.assign(d.hides.at(-1)!, { text: "Keywords", cls: "env" });
        text(b, e[0], list);
        hideLine(e[0], e[1]);
      }
      else if (/^(verbatim|lstlisting|minted|comment|algorithm|algorithmic)/.test(env)) {
        d.code.push({ from: i, to: e[1] });
        for (let p = lineStart(i); p < e[1]; p = lineEnd(p) + 1) { hardStart.add(p); hardEnd.add(lineEnd(p)); d.lines.push({ pos: p, cls: "l-code" }); }
      } else {
        const isList = /^(itemize|enumerate|description)$/.test(env);
        const quiet = isList || /^(abstract|quote|quotation|center|document|flushleft|flushright|minipage|multicols|sloppypar|appendices|frontmatter|spacing|small|footnotesize|titlepage|subequations|landscape)\*?$/.test(env);
        // options such as \begin{enumerate}[label=...] belong to the opening line
        let b2 = b;
        while (s[b2] === "[" || ((!quiet || /^(minipage|multicols|spacing)/.test(env)) && s[b2] === "{")) { const n = closeBrace(s, b2, end, s[b2], s[b2] === "[" ? "]" : "}"); if (n < 0) break; b2 = n; }
        if (env === "appendices") { appendix = true; count.fill(0); }
        if (quiet) { hideLine(i, b2); if (env === "abstract") Object.assign(d.hides.at(-1)!, { text: "Abstract", cls: "env" }); } else { d.code.push({ from: i, to: b2 }); hard(i, b2); }
        const from = b2;
        text(from, e[0], isList ? { kind: env, n: 0, depth: (list?.depth ?? 0) + 1 } : list);
        if (env === "abstract" || env === "quote" || env === "quotation")
          for (let p = lineEnd(from) + 1; p < lineStart(e[0]); p = lineEnd(p) + 1) d.lines.push({ pos: p, cls: env === "abstract" ? "l-abstract" : "l-quote" });
        if (isList) for (let p = lineEnd(from) + 1; p < lineStart(e[0]); p = lineEnd(p) + 1) d.lines.push({ pos: p, cls: `l-item d${Math.min((list?.depth ?? 0) + 1, 3)}` });
        if (quiet) hideLine(e[0], e[1]); else { d.code.push({ from: e[0], to: e[1] }); hard(e[0], e[1]); }
      }
      return e[1];
    }

    if (name in HEADS) {
      const b = closeBrace(s, at, end);
      if (b > 0 && !s.slice(at, b).includes("\n\n")) {
        const level = Math.min(4, HEADS[name] + (name === "chapter" ? 0 : shift));
        let num = "", mark = "";
        if (!star && level < 4) {
          count[level]++;
          for (let l = level + 1; l < 5; l++) count[l] = 0;
          ({ num, mark } = headNumber(level));
        }
        if (num) { cur = num; curName = appendix ? "Appendix" : name === "chapter" ? "Chapter" : "Section"; }
        const lab = /^\s*\\label\{([^}]*)\}/.exec(s.slice(b, Math.min(b + 200, end)));
        const to = b + (lab ? lab[0].length : 0);
        if (lab) label(lab[1], num || cur, curName);
        if (level < 4) {
          for (let r = d.regions.length - 1; r >= 0; r--) if (d.regions[r].to === s.length) d.regions[r].to = i;
          region = d.regions.length;
          const parents = d.regions[region - 1].path.filter((p) => d.regions[p].level < level);
          d.regions.push({ from: i, to: s.length, title: s.slice(at + 1, b - 1), level, num, mark, path: [...parents, region] });
        }
        d.wraps.push({ from: i, open: at + 1, close: b - 1, to, style: `h${level}` as WrapStyle, region, num, mark, label: lab?.[1] });
        hardStart.add(lineStart(i));
        if (level < 4) hardEnd.add(lineEnd(to));
        text(at + 1, b - 1, list);
        return to;
      }
    }
    if (name in STYLES && !star) {
      const b = closeBrace(s, at, end);
      if (b > 0 && !/\n[ \t]*\n/.test(s.slice(at, b))) {
        d.wraps.push({ from: i, open: at + 1, close: b - 1, to: b, style: STYLES[name], region });
        text(at + 1, b - 1, list);
        return b;
      }
    }
    if ((name === "input" || name === "include") && s[at] === "{") {
      const b = closeBrace(s, at, end);
      if (b > 0 && s[b] === IN) {
        const open = lineEnd(b) + 1;
        let depth = 1, j = open;
        while (j < end) { if (s[j] === IN) depth++; else if (s[j] === OUT && !--depth) break; j++; }
        const close = Math.max(open, s[j - 1] === "\n" ? j - 1 : j), to = Math.min(j + 1, end);
        d.files.push({ from: i, open, close, to, path: s.slice(b + 1, open - 1) });
        hideLine(i, open - 1);
        text(open, close, null);
        hideLine(j, to);
        return to;
      }
    }
    if (name === "url" || name === "path" || name === "href") {
      const b = closeBrace(s, at, end), e = name === "href" && b > 0 ? closeBrace(s, b, end) : b;
      if (b > 0 && e > 0) {
        if (name === "href") { d.wraps.push({ from: i, open: b + 1, close: e - 1, to: e, style: "link", region }); text(b + 1, e - 1, list); }
        else d.wraps.push({ from: i, open: at + 1, close: b - 1, to: b, style: "url", region });
        return e;
      }
    }
    if (name === "hyperref" && s[at] === "[") {
      const b = closeBrace(s, at, end, "[", "]"), e = b > 0 ? closeBrace(s, b, end) : -1;
      if (e > 0) { d.wraps.push({ from: i, open: b + 1, close: e - 1, to: e, style: "plain", region }); text(b + 1, e - 1, list); return e; }
    }
    if ((name === "textcolor" || name === "IEEEPARstart" || name === "texorpdfstring") && s[at] === "{") {
      const b = closeBrace(s, at, end), e = b > 0 ? closeBrace(s, b, end) : -1;
      if (e > 0) {
        if (name === "textcolor") { d.wraps.push({ from: i, open: b + 1, close: e - 1, to: e, style: "plain", region }); text(b + 1, e - 1, list); }
        else {
          d.wraps.push({ from: i, open: at + 1, close: b - 1, to: name === "IEEEPARstart" ? b : e, style: "plain", region });
          text(at + 1, b - 1, list);
          if (name === "IEEEPARstart") { d.wraps.push({ from: b, open: b + 1, close: e - 1, to: e, style: "plain", region }); text(b + 1, e - 1, list); }
        }
        return e;
      }
    }
    if (name === "verb") {
      const e = s.indexOf(s[at], at + 1);
      if (e > 0 && e < lineEnd(i)) { d.code.push({ from: i, to: e + 1 }); return e + 1; }
    }
    if (name === "diagram" && d.library) {
      const b = closeBrace(s, at, end);
      if (b > 0) { obj("figure", i, b, true); return b; }
    }
    if (name === "includegraphics") {
      let j = at;
      while (s[j] === "[") { const n = closeBrace(s, j, end, "[", "]"); if (n < 0) break; j = n; }
      const b = closeBrace(s, j, end);
      if (b > 0) { obj("figure", i, b, true); return b; }
    }
    if (name === "label") {
      const b = closeBrace(s, at, end);
      if (b > 0) { label(s.slice(at + 1, b - 1), cur, curName); hideLine(i, b); return b; }
    }
    // Some classes write the abstract as a command with the text inside.
    if (name === "abstract" && s[at] === "{" && !base) {
      const b = closeBrace(s, at, end);
      if (b > 0) {
        hideLine(i, at + 1); Object.assign(d.hides.at(-1)!, { text: "Abstract", cls: "env" });
        text(at + 1, b - 1, null);
        for (let p = lineEnd(at) + 1; p < lineStart(b - 1); p = lineEnd(p) + 1) d.lines.push({ pos: p, cls: "l-abstract" });
        hideLine(b - 1, b); return b;
      }
    }
    // A title written in the body is shown where it stands, and holds the first author and the rest.
    if (titleHere && /^(title|author|date|affiliation)$/.test(name)) {
      let j = at;
      while (s[j] === "[") { const n = closeBrace(s, j, end, "[", "]"); if (n < 0) break; j = n; }
      const b = closeBrace(s, j, end), mine = d.fields.get(name)?.from === j + 1;
      if (b > 0 && mine) { if (name === "title") obj("title", i, b, true); else hideLine(i, b); return b; }
    }
    if (/^(title|author|date|affil|affiliation|address|email|institute|keywords)$/.test(name) && titled && !(titleHere && name === "author")) {
      let j = at;
      while (s[j] === "[") { const n = closeBrace(s, j, end, "[", "]"); if (n < 0) break; j = n; }
      const b = closeBrace(s, j, end);
      if (b > 0) { hideLine(i, b); return b; }
    }
    if (name === "printbibliography" || (name === "bibliography" && s[at] === "{")) {
      let j = at;
      while (s[j] === "[") { const n = closeBrace(s, j, end, "[", "]"); if (n < 0) break; j = n; }
      const b = name === "bibliography" ? closeBrace(s, j, end) : j;
      if (b > 0) { obj("refs", i, b, true); return b; }
    }
    if (name === "appendix") { appendix = true; count.fill(0); hideLine(i, at); return at; }
    if (/^nocite$/.test(name)) { const b = closeBrace(s, at, end); if (b > 0) { hideLine(i, b); return b; } }
    if (/^(no|paren|text|auto|foot|super|full|smart)?cite[a-zA-Z]*$/i.test(name) || /^(eq|auto|c|C|page|name)?ref$/.test(name)) {
      let j = at;
      while (s[j] === "[") { const n = closeBrace(s, j, end, "[", "]"); if (n < 0) break; j = n; }
      const b = closeBrace(s, j, end);
      if (b > 0) {
        obj(/cite/i.test(name) ? "cite" : "ref", i, b, false, { keys: s.slice(j + 1, b - 1).split(",").map((k) => k.trim()) });
        return b;
      }
    }
    if (name === "footnote") {
      const b = closeBrace(s, at, end);
      if (b > 0) { obj("note", i, b, false, { num: String(++notes) }); return b; }
    }
    if (name === "maketitle") { if (titleHere) hideLine(i, at); else obj("title", i, at, true); return at; }
    if (name === "item" && list) {
      let to = at, bullet = "•";
      if (s[at] === "[") { const n = closeBrace(s, at, end, "[", "]"); if (n > 0) { bullet = s.slice(at + 1, n - 1); to = n; } }
      else if (list.kind === "enumerate") { bullet = `${++list.n}.`; cur = String(list.n); curName = "Item"; }
      // One space stays real text, so an empty item still has somewhere to type.
      while (s[to] === " " && s[to + 1] === " ") to++;
      hardStart.add(lineStart(i));
      const a = lineStart(i);
      d.hides.push({ from: s.slice(a, i).trim() ? i : a, to, bullet, depth: list.depth });
      return to;
    }
    const def = d.defs.get(name);
    if (def && !star) {
      let j = at, ok = true;
      const style = /^\\([a-zA-Z]+)\{#1\}$/.exec(def.body.trim())?.[1];
      if (def.nargs === 1 && style && style in STYLES && s[j] === "{") {
        const b = closeBrace(s, j, end);
        if (b > 0) { d.wraps.push({ from: i, open: j + 1, close: b - 1, to: b, style: STYLES[style], region }); text(j + 1, b - 1, list); return b; }
      }
      if (def.opt !== undefined && s[j] === "[") j = closeBrace(s, j, end, "[", "]");
      for (let k = def.opt === undefined ? 0 : 1; k < def.nargs && ok; k++) { const n = closeBrace(s, j, end); if (n < 0) ok = false; else j = n; }
      if (ok && j > 0) {
        if (!def.nargs && s.startsWith("{}", j)) j += 2;
        obj("macro", i, j, false, { keys: [name] });
        return j;
      }
    }
    if (name in SILENT) {
      let j = at, n = SILENT[name];
      if (s[j] === "[" && n) j = Math.max(j, closeBrace(s, j, end, "[", "]"));
      while (n-- > 0) { if (s[j] !== "{" && s[j] === "\\") { j += /^\\[a-zA-Z]+/.exec(s.slice(j, j + 40))?.[0].length ?? 0; continue; } const e = closeBrace(s, j, end); if (e < 0) break; j = e; }
      hideLine(i, j);
      return j;
    }
    if (!(name in SYMBOLS) && accent(i, end)) return d.hides.at(-1)!.to;
    if (name in SYMBOLS) {
      if (s.startsWith("{}", at)) at += 2;
      d.hides.push({ from: i, to: at, text: SYMBOLS[name] });
      return at;
    }
    // Unknown: keep the command and its arguments visible, as code.
    for (;;) {
      const n = s[at] === "{" ? closeBrace(s, at, end) : s[at] === "[" ? closeBrace(s, at, end, "[", "]") : -1;
      if (n < 0 || n - i > 400) break;
      at = n;
    }
    d.code.push({ from: i, to: at });
    return at;
  }

  // --- the document's frame ---
  const begin = base ? null : /^[^%\n]*\\begin\{document\}/m.exec(s);
  d.bodyTo = mainEnd;
  if (begin) {
    const from = begin.index + begin[0].length;
    const stop = s.lastIndexOf("\\end{document}", mainEnd);
    d.bodyFrom = from;
    d.bodyTo = stop > from ? stop : mainEnd;
    const w = lineEnd(from);
    d.objs.push({ kind: "preamble", from: 0, to: from, dFrom: 0, dTo: s.slice(from, w).trim() ? from : w, block: !s.slice(from, w).trim(), region: 0 });
    hardEnd.add(w);
  }
  if (!base) {
    const inside = s.slice(d.bodyFrom, d.bodyTo), made = /^[^%\n]*\\(?:maketitle\b|end\{frontmatter\})/m.exec(inside);
    titled = !!made;
    titleHere = !!made && /^[^%\n]*\\title\s*(\[|\{)/m.test(inside.slice(0, made.index));
    const head = s.slice(0, begin ? d.bodyFrom : 0), front = s.slice(0, begin ? d.bodyFrom + (made?.index ?? 0) : 0);
    for (const f of ["title", "author", "affiliation", "date"]) {
      const m = new RegExp(`^[^%\\n]*\\\\${f}(\\[[^\\]]*\\])?(?=\\{)`, "m").exec(front);
      if (m) { const a = m.index + m[0].length, b = closeBrace(s, a); if (b > 0) d.fields.set(f, { from: a + 1, to: b - 1 }); }
    }
    // Files kept at the end of the text.
    for (let i = tailAt; i >= 0; i = s.indexOf(TAIL, i + 1)) {
      const open = lineEnd(i) + 1, e = s.indexOf(END, open);
      if (e < 0) break;
      d.tails.push({ from: i, open, close: Math.max(open, e - 1), to: e + 1, path: s.slice(i + 1, open - 1) });
    }
    readDefs(head, 0, d);
    let setup = head;
    for (const t of d.tails) if (!/\.bib$/i.test(t.path)) {
      let x = s.slice(t.open, t.close);
      if (!d.library && isLibrary(x)) { d.library = t; d.diagrams = readDiagrams(x, t.open); x = x.slice(0, Math.min(x.length, ...[...d.diagrams.values()].map((g) => g.from - t.open))).replace(/^\\providecommand\{\\(if)?diagram.*$/gm, (l) => " ".repeat(l.length)); }
      readDefs(x, t.open, d); setup += x;
    }
    setup = setup.replace(/(?<!\\)%.*/g, "");
    const body = s.slice(d.bodyFrom, d.bodyTo);
    d.roman = /\\documentclass[^{]*\{IEEEtran\}/.test(setup);
    shift = /^[^%\n]*\\chapter\b/m.test(body) ? 1 : 0;
    d.graphics = [...(/\\graphicspath\s*\{((?:\s*\{[^}]*\})+)\s*\}/.exec(setup)?.[1] ?? "").matchAll(/\{([^}]*)\}/g)].map((m) => m[1]);
    for (const t of THEOREMS) theorems.set(t, { name: cap(t), counter: t, within: "", star: false });
    for (const m of setup.matchAll(/\\newtheorem(\*?)\{([^}]+)\}(?:\[([^\]]+)\])?\{([^}]+)\}(?:\[([^\]]+)\])?/g)) {
      const shared = m[3] ? theorems.get(m[3]) : undefined;
      theorems.set(m[2], { name: m[4], counter: shared?.counter ?? m[2], within: m[5] ?? shared?.within ?? "", star: !!m[1] });
    }
    bibliography(setup, body);
  }
  function bibliography(setup: string, body: string) {
    const items = body.includes("\\bibitem") ? body.matchAll(/^[^%\n]*?\\bibitem(\[)?/gm) : [];
    for (const m of items) {
      const start = d.bodyFrom + m.index;
      let j = start + m[0].length, label = "";
      if (m[1]) { const n = closeBrace(s, j - 1, s.length, "[", "]"); if (n < 0) continue; label = s.slice(j, n - 1); j = n; }
      const b = closeBrace(s, j);
      if (b < 0) continue;
      bibN++;
      const next = /\\bibitem|\\end\{thebibliography\}/.exec(s.slice(b, d.bodyTo));
      const to = next ? b + s.slice(b, b + next.index).trimEnd().length : d.bodyTo, key = s.slice(j + 1, b - 1).trim();
      d.bib.set(key, { from: s.indexOf("\\bibitem", start), to, label: label || String(bibN), bodyFrom: b });
      d.cited.push(key);
    }
    if (bibN) d.numeric = [...d.bib.values()].every((b) => !/\(.*\)/.test(b.label));
    d.textual = /\\usepackage(\[[^\]]*\])?\{[^}]*natbib/.test(setup);
    const entries = d.tails.filter((t) => /\.bib$/i.test(t.path)).flatMap((t) => readBib(s.slice(t.open, t.close)).map((e) => ({ e, at: t.open })));
    if (!entries.length) return;
    const lib = /\\usepackage\s*(\[[^\]]*\])?\s*\{biblatex\}/.exec(setup), old = /\\bibliographystyle\{([^}]*)\}/.exec(setup + body)?.[1] ?? "";
    const style = lib ? /(?<!cite)style\s*=\s*([\w-]+)/.exec(lib[1] ?? "")?.[1] ?? "numeric" : old;
    d.numeric = lib ? /numeric|ieee|nature|science|phys|chem|vancouver|alphabetic/.test(style) : !/apa|nat$|chicago|agsm|harvard|dcu|elsarticle-harv|author|jf$|aer$/.test(style) || /natbib/.test(setup) && /\[[^\]]*numbers[^\]]*\]\s*\{natbib/.test(setup);
    const inOrder = lib ? /ieee|nature|science|phys|chem/.test(style) || /sorting\s*=\s*none/.test(lib[1] ?? "") : /IEEEtran|ieeetr|unsrt|elsarticle-num|vancouver/.test(style);
    const known = new Map(entries.map((x) => [x.e.key, x])), used = new Set<string>();
    for (const m of body.matchAll(CITE)) for (const k of (m[2] ?? "").split(",").map((x) => x.trim())) { if (k === "*") known.forEach((_, n) => used.add(n)); else if (known.has(k)) used.add(k); }
    d.cited = [...used];
    if (!inOrder) { const by = new Map(d.cited.map((k) => [k, sortKey(known.get(k)!.e)])); d.cited.sort((a, b) => by.get(a)!.localeCompare(by.get(b)!)); }
    const place = new Map(d.cited.map((k, n) => [k, n + 1]));
    for (const [k, { e, at }] of known) d.bib.set(k, { from: at + e.from, to: at + e.to, bodyFrom: at + e.from, entry: e, label: d.numeric ? String(place.get(k) ?? "?") : `${shortNames(e)}(${yearOf(e)})` });
  }

  text(d.bodyFrom, d.bodyTo, null);
  if (d.bodyTo < s.length) {
    const a = lineStart(d.bodyTo);
    hardStart.add(a);
    d.hides.push(s.slice(a, d.bodyTo).trim() ? { from: d.bodyTo, to: s.length } : { from: a, to: s.length, block: true });
  }

  // --- paragraphs: single newlines flow, blank lines become space ---
  const blank = (a: number) => a <= s.length && !s.slice(a, lineEnd(a)).trim();
  for (const n of newlines) {
    const a = lineStart(n), b = n + 1;
    if (hardEnd.has(n) || hardStart.has(b) || blank(a) || b >= s.length || blank(b)) continue;
    let from = n, to = b;
    while (from > a && s[from - 1] === " ") from--;
    while (s[to] === " " || s[to] === "\t") to++;
    if (!d.hides.some((h) => h.from < to && h.to > from)) d.joins.push({ from, to });
  }
  for (let p = d.bodyFrom ? lineEnd(d.bodyFrom) + 1 : 0; p < d.bodyTo; ) {
    if (!blank(p)) { p = lineEnd(p) + 1; continue; }
    const run: number[] = [];
    while (p < d.bodyTo && blank(p)) { run.push(p); p = lineEnd(p) + 1; }
    // The one empty line of a new quotation or theorem is there to be written on.
    if (run.length === 1 && /^\s*\\begin\{(?!document)/.test(s.slice(lineStart(run[0] - 1), run[0])) && /^\s*\\end\{(?!document)/.test(s.slice(p, lineEnd(p)))) continue;
    // In a run of blank lines the first and last are spacing; any between are empty paragraphs.
    run.forEach((g, i) => { if (i === 0 || (i === run.length - 1 && p < d.bodyTo && !/^[ \t]*%+[ \t]*POINT\b[^\n[]*:/.test(s.slice(p, lineEnd(p))))) d.gaps.push(g); });
  }
  // Space on both sides of something hidden would add up: keep the first.
  const gaps = new Set(d.gaps), shut = new Map(d.hides.filter((h) => h.block && !h.text).map((h) => [h.from, h]));
  if (shut.size) {
    let spaced = false, before: Hide | null = null;
    for (let p = d.bodyFrom ? lineEnd(d.bodyFrom) + 1 : 0; p < d.bodyTo; ) {
      const h = shut.get(p);
      if (h) { before = h; p = h.to + 1; continue; }
      if (gaps.has(p)) { if (spaced && before) { before.to = lineEnd(p); gaps.delete(p); } else { spaced = true; before = null; } }
      else { spaced = false; before = null; }
      p = lineEnd(p) + 1;
    }
    d.gaps = [...gaps];
  }
  return d;
}

/** The innermost styled text whose contents include `pos`. */
export function wrapAt(d: Doc, pos: number, heads = false): Wrap | undefined {
  let best: Wrap | undefined;
  for (const w of d.wraps) if ((!heads || w.style[0] === "h") && w.open <= pos && pos <= w.close && (!best || w.open >= best.open)) best = w;
  return best;
}

export function regionAt(d: Doc, pos: number): number {
  let r = 0;
  for (let i = 1; i < d.regions.length; i++) if (d.regions[i].from <= pos) r = i;
  return r;
}
