/**
 * Reads Markdown as LaTeX: the kind Pandoc, GitHub, Obsidian and Zettlr write.
 * Pure: it gives the LaTeX for each block beside the lines it came from, and says what it couldn't carry over.
 */
import { unique } from "./elements";
import type { Span } from "./parse";

/** A block of the Markdown (`from` to `to`) and what it becomes in the body (`at` to `end`). */
export interface Piece extends Span { at: number; end: number }
export interface Asked { /** As it is written in the Markdown. */ name: string; /** As it is written in the LaTeX. */ as: string }
export interface Front { title: string; authors: string[]; places: string[]; /** Where each author is, when the note says. */ whose: string[]; date: string; abstract: string; keywords: string; bib: string[] }
export interface Read extends Front {
  body: string; pieces: Piece[];
  has: { headings: number; lists: number; tables: number; formulas: number; footnotes: number; quotes: number; listings: number; comments: number };
  cites: string[]; pictures: Asked[]; packages: string[];
  lost: { what: string; say: string }[];
}
export interface ReadOptions {
  /** Markdown comments become notes, rather than being left out. */ notes: boolean;
  /** `[@key]` as \citep or \cite, and `@key` as \citet or \cite. */ cite: "natbib" | "cite";
  /** The heading a single # becomes. */ top: "chapter" | "section";
  /** What to call it if it gives no title. */ name: string;
  /** Keys that are known, so that @name in a sentence can be told from a mention of someone. */ keys: Set<string>;
  /** Other keys chosen in place of ones that couldn't be found. For a picture, `!` and its name give the kind of file chosen. */ swap: Map<string, string>;
}

/** Signs that need maths, or that LaTeX has no letter for. */
const MATHS: Record<string, string> = Object.fromEntries("−:- ×:\\times ÷:\\div ±:\\pm ∓:\\mp ≤:\\leq ≥:\\geq ≠:\\neq ≈:\\approx ≡:\\equiv ∼:\\sim ≃:\\simeq ∝:\\propto ∞:\\infty →:\\to ←:\\leftarrow ↔:\\leftrightarrow ⇒:\\Rightarrow ⇐:\\Leftarrow ⇔:\\Leftrightarrow ↑:\\uparrow ↓:\\downarrow ∈:\\in ∉:\\notin ⊂:\\subset ⊆:\\subseteq ∪:\\cup ∩:\\cap ∅:\\emptyset ∀:\\forall ∃:\\exists ¬:\\neg ∧:\\wedge ∨:\\vee ∑:\\sum ∏:\\prod ∫:\\int √:\\surd ∂:\\partial ∇:\\nabla ·:\\cdot ∘:\\circ ⋅:\\cdot ★:\\star ✓:\\checkmark ℓ:\\ell ℝ:\\mathbb{R} ℕ:\\mathbb{N} ℤ:\\mathbb{Z} α:\\alpha β:\\beta γ:\\gamma δ:\\delta ε:\\varepsilon ϵ:\\epsilon ζ:\\zeta η:\\eta θ:\\theta ι:\\iota κ:\\kappa λ:\\lambda μ:\\mu µ:\\mu ν:\\nu ξ:\\xi π:\\pi ρ:\\rho σ:\\sigma ς:\\varsigma τ:\\tau υ:\\upsilon φ:\\varphi ϕ:\\phi χ:\\chi ψ:\\psi ω:\\omega Γ:\\Gamma Δ:\\Delta Θ:\\Theta Λ:\\Lambda Ξ:\\Xi Π:\\Pi Σ:\\Sigma Φ:\\Phi Ψ:\\Psi Ω:\\Omega ⟨:\\langle ⟩:\\rangle".split(" ").map((x) => { const i = x.indexOf(":"); return [x.slice(0, i), x.slice(i + 1)]; }));
const SUPS = "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ", SUBS = "₀₁₂₃₄₅₆₇₈₉₊₋ₙ", FLAT = "0123456789+-n";
/** LaTeX that reads or writes files, runs code, or can spell those out. It has no place in Markdown. */
const ACTS = /\\(?=(?:input|include|includeonly|write|openin|openout|read|readline|immediate|special|catcode|csname|def|gdef|edef|xdef|let|newcommand|renewcommand|directlua|latelua|luaexec|luadirect|ShellEscape|verbatiminput|lstinputlisting|InputIfFileExists|IfFileExists|@@input|usepackage|RequirePackage|makeatletter|begingroup|expandafter|scantokens|everypar|toks)(?![a-zA-Z]))|\^\^/g;
const TAG = /<(?:\/?[a-zA-Z][\w-]*(?:\s+[\w:@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?)>/y;
const KEY = String.raw`(?:\{[^{}\s]+\}|[\p{L}\d_](?:[\p{L}\d_]|[:.#$%&+?<>~/-](?=[\p{L}\d_]))*)`;
const CITES = new RegExp(String.raw`^(?:[^@\[\]]*(?<![\p{L}\d.])-?@${KEY}[^@\[\]]*)(?:;[^@\[\]]*(?<![\p{L}\d.])-?@${KEY}[^@\[\]]*)*$`, "u"), CITED = new RegExp(`-?@${KEY}`, "yu");
const ITEM = /^( *)([-+*]|\d{1,9}[.)]|#\.|\([\da-z]{1,3}\)|[a-zA-Z][.)](?= {2}|\t))( +|$)/, RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/, DELIM = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`]*)$/, HEAD = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/, NOTE = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/, LINK = /^ {0,3}\[(?!\^)([^\]]+)\]:\s*(?:<([^>]*)>|(\S+))(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*$/;
const IMAGE = /^!\[((?:[^[\]\\]|\\.|\[(?:[^[\]\\]|\\.)*\])*)\]\(\s*(?:<([^>]*)>|((?:[^\s()\\]|\\.|\([^\s()]*\))*))(?:\s+(?:"([^"]*)"|'[^']*'))?\s*\)(?:\{([^}]*)\})?/, EMBED = /^!\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/;

export function readMarkdown(md: string, o: ReadOptions): Read {
  const src = md.replace(/^\ufeff/, "").replaceAll("\r\n", "\n");
  const r: Read = { title: "", authors: [], places: [], whose: [], date: "", abstract: "", keywords: "", bib: [], body: "", pieces: [], has: { headings: 0, lists: 0, tables: 0, formulas: 0, footnotes: 0, quotes: 0, listings: 0, comments: 0 }, cites: [], pictures: [], packages: [], lost: [] };
  const lose = new Map<string, { n: number; say: string }>(), miss = (what: string, say: string) => { const l = lose.get(what); if (l) l.n++; else lose.set(what, { n: 1, say }); };
  const pack = (n: string) => { if (!r.packages.includes(n)) r.packages.push(n); };
  const strange = new Set<string>();

  // --- words ---
  const plain = (t: string, maths = false) => t.replace(/[\\{}&%$#_^~]|[^\x00-\x7f]/gu, (c) => {
    if (c === "\\") return "\\textbackslash{}"; if (c === "^") return "\\textasciicircum{}"; if (c === "~") return "\\textasciitilde{}";
    if (/[\x21-\x7e]/.test(c)) return `\\${c}`;
    if (c === "\u00a0" || c === "\u202f") return "~";
    if (/[\u200b-\u200d\ufeff\ufe0f\u2060]/.test(c)) return "";
    if (c === "\u2009") return "\\,";
    if (MATHS[c]) return maths ? `${MATHS[c]} ` : `$${MATHS[c]}$`;
    if (/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}/u.test(c) && c > "\u2122") { miss("Emoji", "are left out, because LaTeX can’t print them"); return ""; }
    const up = SUPS.indexOf(c), down = SUBS.indexOf(c);
    if (up >= 0) return `\\textsuperscript{${FLAT[up]}}`; if (down >= 0) return `\\textsubscript{${FLAT[down]}}`;
    if (!/[\u00a0-\u017f\u0218-\u021b\u1e00-\u1eff\u0300-\u036f–—‘’‚“”„†‡•…‰‹›€™]/.test(c)) strange.add(c);
    return c;
  });
  const quotes = (t: string) => t.replace(/(^|[\s([{—–-])"(?=\S)/g, "$1``").replace(/"/g, "''").replace(/(^|[\s([{—–-])'(?=[\p{L}\d][^']*'(?:[\s.,;:!?)\]]|$))/gu, "$1`");
  const tame = (t: string) => t.replace(ACTS, (m) => { miss("A LaTeX command that reads files or changes other commands", "is kept as words"); return m === "\\" ? "\\textbackslash{}" : "\\textasciicircum{}"; });
  const formula = (t: string) => { t = tame(t); r.has.formulas++; if (/\\(text|dfrac|tfrac|binom|begin|mathbb|mathfrak|operatorname|tag|boldsymbol|lvert|lVert|iint|implies)\b/.test(t)) pack("amsmath"); if (/\\(mathbb|mathfrak|lesssim|gtrsim|checkmark|nmid|varnothing)\b/.test(t)) pack("amssymb"); return t.replace(/[^\x00-\x7f]/gu, (c) => (MATHS[c] ? `${MATHS[c]} ` : c)); };
  /** A link's address, as \href wants it. */
  const address = (u: string) => u.replace(/\\([^\w\s])/g, "$1").replace(/[%#{}]/g, "\\$&").replace(/\\(?![%#{}])/g, "/");
  const web = (u: string) => (/[%#{}\\]/.test(u) ? `\\href{${address(u)}}{${plain(u)}}` : `\\url{${u}}`);
  const cite = (inside: string): string => {
    const list = inside.split(";").map((p) => { const m = new RegExp(`^([^@]*?)(-?)@(${KEY})([\\s\\S]*)$`, "u").exec(p.trim())!, key = m[3].replace(/^\{|\}$/g, ""); return { pre: m[1].trim(), year: m[2] === "-", key: known(key), post: m[4].replace(/^\s*,?\s*/, "").trim() }; });
    const word = (t: string) => inline(t).replace(/(\bpp?\.|\bch\.|\bsec\.|\bfig\.) (?=\d)/g, "$1~").replace(/(\d)-(?=\d)/g, "$1--"), opt = (pre: string, post: string) => (pre ? `[${word(pre)}][${word(post)}]` : post ? `[${word(post)}]` : "");
    if (o.cite === "cite") return `${list.some((c) => c.pre) ? `${word(list.map((c) => c.pre).filter(Boolean).join(", "))} ` : ""}\\cite${list.at(-1)!.post ? `[${word(list.at(-1)!.post)}]` : ""}{${list.map((c) => c.key).join(",")}}`;
    if (list.every((c) => c.year)) return `\\citeyearpar${opt("", list.at(-1)!.post)}{${list.map((c) => c.key).join(",")}}`;
    // One pair of brackets holds them all unless there are words between.
    if (list.slice(1).every((c) => !c.pre) && list.slice(0, -1).every((c) => !c.post)) return `\\citep${opt(list[0].pre, list.at(-1)!.post)}{${list.map((c) => c.key).join(",")}}`;
    return `(${list.map((c) => `${c.pre ? `${word(c.pre)} ` : ""}\\citealp${opt("", c.post)}{${c.key}}`).join("; ")})`;
  };
  const known = (k: string) => { if (!r.cites.includes(k)) r.cites.push(k); return o.swap.get(k) ?? k; };
  const file = (name: string) => { let n = name; try { n = decodeURIComponent(name); } catch { /* not encoded */ } let p = r.pictures.find((x) => x.name === n); if (!p) { const dot = n.lastIndexOf("."), stem = (dot > 0 ? n.slice(0, dot) : n).replace(/^.*[\\/]/, "").normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "picture", kind = o.swap.get(`!${n}`) ?? (dot > 0 ? n.slice(dot + 1).toLowerCase() : "png"), ext = /^(png|jpe?g|pdf)$/.test(kind) ? kind : "png"; /* LaTeX can’t use the other kinds, so they are made into PNGs. */ p = { name: n, as: `figures/${unique(stem, { has: (k) => r.pictures.some((x) => x.as === `figures/${k}.${ext}`) })}.${ext}` }; r.pictures.push(p); } return p.as; };
  const wide = (attr: string, alt = "") => { const m = /width\s*=\s*"?([\d.]+)%/.exec(attr) ?? (/^\d+%$/.test(alt) ? [alt, alt.slice(0, -1)] : null); return m ? `${Math.max(.05, Math.min(1, Number(m[1]) / 100))}` : ""; };
  /** “Figure 1” with a link to it is LaTeX's own cross-reference. */
  const crossref = (label: string, says: string): string => {
    const to = labels.get(label);
    if (!to) return inline(says);
    if (/^\\?\(.*\\?\)$/.test(says.trim()) && /^(eq|equation)\b/.test(to)) return `\\${eqref()}{${to}}`;
    const m = /^(.*?)[\s\u00a0]*\(?(?:\d+(?:\.\d+)*|[IVXLC]+|[A-Z](?:\.\d+)*)\)?$/s.exec(says.trim());
    return m ? `${m[1] ? `${inline(m[1])}~` : ""}\\ref{${to}}` : `\\hyperref[${to}]{${inline(says)}}`;
  };
  const eqref = () => { pack("amsmath"); return "eqref"; };
  const NAMES: Record<string, string> = { fig: "Figure", tbl: "Table", tab: "Table", eq: "Equation", sec: "Section", lst: "Listing", thm: "Theorem" };
  const named = (key: string) => { const m = /^(fig|tbl|tab|eq|sec|lst|thm)[:-]/.exec(key), to = m && labels.get(key); return to ? `${NAMES[m[1]]}~${m[1] === "eq" ? `\\${eqref()}` : "\\ref"}{${to}}` : null; };

  type Tok = string | { c: string; n: number; opens: boolean; shuts: boolean };
  function inline(t: string): string {
    const out: Tok[] = [];
    let run = "", i = 0;
    /** A number that LaTeX fills in stays on the line of the word before it. */
    const tie = (x: string) => { if (/^\\(eq)?ref\{/.test(x)) run = run.replace(/(\p{L}{2}\.?)[ \n]$/u, "$1\u00a0"); return x; };
    const flush = () => { if (run) { out.push(quotes(plain(run))); run = ""; } }, put = (x: string, n: number) => { flush(); out.push(x); i += n; };
    const close = (open: string, shut: string, from: number) => { let deep = 0; for (let k = from; k < t.length; k++) { if (t[k] === "\\") k++; else if (t[k] === "`") { const q = /^`+/.exec(t.slice(k))![0], e = t.indexOf(q, k + q.length); k = e < 0 ? k + q.length - 1 : e + q.length - 1; } else if (t[k] === open) deep++; else if (t[k] === shut && --deep === 0) return k; } return -1; };
    while (i < t.length) {
      const c = t[i], rest = t.slice(i);
      let m: RegExpExecArray | null;
      if (c === "\\") {
        if ((m = /^\\\((.+?)\\\)/s.exec(rest))) put(`$${formula(m[1].trim())}$`, m[0].length);
        else if ((m = /^\\\[(.+?)\\\]/s.exec(rest))) put(`\\[ ${formula(m[1].trim())} \\]`, m[0].length);
        else if ((m = /^\\\n\s*/.exec(rest))) put("\\\\\n", m[0].length);
        else if ((m = /^\\[!-/:-@[-`{-~]/.exec(rest))) { flush(); out.push(plain(m[0][1])); i += 2; }
        // LaTeX written among the words is kept, as Pandoc does.
        else if ((m = /^\\[a-zA-Z]+\*?(?:\[[^\]\n]*\])*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*/.exec(rest))) {
          const k = /^\\(?:[a-z]*cite[a-z]*)\*?(?:\[[^\]]*\])*\{([^}]*)\}$/i.exec(m[0]); if (k) for (const x of k[1].split(",")) known(x.trim());
          const kept = tame(m[0]); put(kept === m[0] ? kept : plain(m[0]), m[0].length);
        } else { run += c; i++; }
      } else if (c === "`") {
        const q = /^`+/.exec(rest)![0], e = rest.slice(q.length).search(new RegExp(`(?<!\`)${q}(?!\`)`));
        if (e < 0) { run += q; i += q.length; continue; }
        const code = rest.slice(q.length, q.length + e).replace(/\n/g, " "), at = q.length * 2 + e, raw = /^\{=(latex|tex)\}/.exec(rest.slice(at));
        put(raw ? tame(code) : `\\texttt{${plain(/^ .*\S.* $/.test(code) ? code.slice(1, -1) : code).replace(/--/g, "-{}-")}}`, at + (raw?.[0].length ?? 0));
      } else if (c === "$" && (m = /^\$\$([^$]+)\$\$/.exec(rest))) put(`\\[ ${formula(m[1].trim())} \\]`, m[0].length);
      else if (c === "$" && (m = /^\$(?![\s$])((?:[^$\\]|\\[\s\S])*?(?:[^\s\\$]|\\[^\s]))\$(?!\d)/.exec(rest)) && !/\n\s*\n/.test(m[1])) put(`$${formula(m[1].replace(/^`|`$/g, ""))}$`, m[0].length);
      else if (c === "!" && (m = IMAGE.exec(rest) ?? EMBED.exec(rest))) {
        const to = m[0].startsWith("![[") ? m[1] : m[2] ?? m[3];
        if (/^(https?:)?\/\//.test(to)) { miss("Pictures on the web", "aren’t downloaded. A link is left where each one was"); put(`\\href{${address(to)}}{${inline(m[1]) || "picture"}}`, m[0].length); }
        else { pack("graphicx"); put(`\\includegraphics[height=1em]{${file(to)}}`, m[0].length); }
      } else if (c === "[" && (m = /^\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/.exec(rest))) { miss("Links to other notes", "are kept as their words"); put(inline(m[2] ?? m[1].replace(/^.*#/, "")), m[0].length); }
      else if (c === "[" && (m = /^\[\^([^\]\s]+)\]/.exec(rest))) {
        const n = feet.get(m[1]);
        if (n === undefined) { miss("A footnote", "has a mark in the text but no words"); run += m[0]; i += m[0].length; } else { r.has.footnotes++; feet.delete(m[1]); const w = n.split(/\n\s*\n/).map((p) => inline(p.trim())).join("\\par "); feet.set(m[1], n); put(`\\footnote{${w}}`, m[0].length); }
      } else if (c === "^" && t[i + 1] === "[") { const e = close("[", "]", i + 1); if (e < 0) { run += c; i++; } else { r.has.footnotes++; put(`\\footnote{${inline(t.slice(i + 2, e))}}`, e + 1 - i); } }
      else if (c === "[") {
        const e = close("[", "]", i), inside = e < 0 ? "" : t.slice(i + 1, e), after = e < 0 ? "" : t.slice(e + 1);
        if (e < 0) { run += c; i++; }
        else if ((m = /^\(\s*(?:<([^>]*)>|((?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))*))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)(?:\{[^}]*\})?/.exec(after))) put(tie(linked(inside, m[1] ?? m[2])), e + 1 - i + m[0].length);
        else if ((m = /^\{([^}]*)\}/.exec(after))) { const w = inline(inside), a = m[1]; put(/\.(smallcaps|sc)\b/.test(a) ? `\\textsc{${w}}` : /\.(ul|underline)\b/.test(a) ? `\\underline{${w}}` : w, e + 1 - i + m[0].length); }
        else if (CITES.test(inside)) { const own = inside.split(";").map((x) => named(x.trim().replace(/^-?@/, ""))); put(own.every(Boolean) ? own.join(", ") : cite(inside), e + 1 - i); }
        else if ((m = /^\s?\[([^\]]*)\]/.exec(after)) && links.has((m[1] || inside).toLowerCase())) put(linked(inside, links.get((m[1] || inside).toLowerCase())!), e + 1 - i + m[0].length);
        else if (links.has(inside.toLowerCase())) put(linked(inside, links.get(inside.toLowerCase())!), e + 1 - i);
        else { run += c; i++; }
      } else if ((c === "@" || (c === "-" && t[i + 1] === "@")) && !/[\p{L}\d.]/u.test(t[i - 1] ?? "") && ((CITED.lastIndex = i), (m = CITED.exec(t)))) {
        const key = m[0].replace(/^-?@\{?|\}$/g, ""), own = named(key);
        if (own) put(own, m[0].length);
        else if (!o.keys.has(key) && !o.swap.has(key) && !/\d/.test(key)) { run += m[0]; i += m[0].length; }
        else { const p = /^\s?\[([^\]@]*)\]/.exec(t.slice(i + m[0].length)), post = p ? `[${inline(p[1]).replace(/(\bpp?\.) (?=\d)/g, "$1~").replace(/(\d)-(?=\d)/g, "$1--")}]` : ""; put(`\\${o.cite === "cite" ? "cite" : c === "-" ? "citeyear" : "citet"}${post}{${known(key)}}`, m[0].length + (p?.[0].length ?? 0)); }
      } else if (c === "<" && (m = /^<(https?:\/\/[^\s<>]+)>/.exec(rest))) put(web(m[1]), m[0].length);
      else if (c === "<" && (m = /^<([\w.+-]+@[\w-]+(?:\.[\w-]+)+)>/.exec(rest))) put(`\\href{mailto:${m[1]}}{${plain(m[1])}}`, m[0].length);
      else if (c === "<" && ((TAG.lastIndex = i), (m = TAG.exec(t)))) {
        const name = /^<\/?([\w-]+)/.exec(m[0])![1].toLowerCase(), how = ({ sup: "textsuperscript", sub: "textsubscript", u: "underline", ins: "underline", em: "emph", i: "emph", strong: "textbf", b: "textbf", code: "texttt", kbd: "texttt", tt: "texttt" } as Record<string, string>)[name], e = how && m[0][1] !== "/" ? t.toLowerCase().indexOf(`</${name}>`, i) : -1;
        if (name === "br") put("\\\\\n", m[0].length + (t[i + m[0].length] === "\n" ? 1 : 0));
        else if (e >= 0) put(`\\${how}{${inline(t.slice(i + m[0].length, e))}}`, e + name.length + 3 - i);
        else { if (!/^(p|span|div|center|a|small|mark|figure|figcaption|summary|details)$/.test(name) && m[0][1] !== "/") miss("Some HTML", "is left out, and the words in it are kept"); put("", m[0].length); }
      } else if (c === "h" && !/[\p{L}\d]/u.test(t[i - 1] ?? "") && (m = /^https?:\/\/[^\s<>"`]+/.exec(rest))) { let u = m[0].replace(/[.,;:!?'*_~]+$/, ""); while (/\)$/.test(u) && u.split("(").length < u.split(")").length) u = u.slice(0, -1); put(web(u), u.length); }
      else if (c === "\n") { flush(); out.push(/ {2,}$/.test(t.slice(Math.max(0, i - 3), i)) ? "\\\\\n" : " "); i++; while (t[i] === " ") i++; }
      else if (/[*_~=]/.test(c)) {
        const n = (c === "=" ? /^=+/ : c === "*" ? /^\*+/ : c === "_" ? /^_+/ : /^~+/).exec(rest)![0].length, before = t[i - 1] ?? " ", after = t[i + n] ?? " ", ws = /\s/, punct = /[\p{P}\p{S}]/u;
        const left = !ws.test(after) && (!punct.test(after) || ws.test(before) || punct.test(before)), right = !ws.test(before) && (!punct.test(before) || ws.test(after) || punct.test(after));
        if (c === "~" && n === 1 && (m = /^~([^\s~]+)~/.exec(rest))) put(`\\textsubscript{${inline(m[1])}}`, m[0].length);
        else if ((c === "=" || c === "~") && n !== 2) { run += rest.slice(0, n); i += n; }
        else { flush(); out.push({ c, n, opens: c === "_" ? left && (!right || punct.test(before)) : left, shuts: c === "_" ? right && (!left || punct.test(after)) : right }); i += n; }
      } else if (c === "^" && (m = /^\^([^\s^]+)\^/.exec(rest))) put(`\\textsuperscript{${inline(m[1])}}`, m[0].length);
      else if (c === "." && rest.startsWith("...")) put("\\dots{}", 3);
      else { run += c; i++; }
    }
    flush();
    // Marks are paired from the inside out, each with the nearest that fits.
    for (let z = 0; z < out.length; z++) {
      const e = out[z];
      if (typeof e === "string" || !e.shuts) continue;
      for (let a = z - 1; a >= 0 && e.n > 0; a--) {
        const b = out[a];
        if (typeof b === "string" || b.c !== e.c || !b.opens || !b.n) continue;
        if ((b.shuts || e.opens) && (b.n + e.n) % 3 === 0 && (b.n % 3 || e.n % 3)) continue;
        const two = b.n >= 2 && e.n >= 2, n = two ? 2 : 1, how = e.c === "~" ? "sout" : e.c === "=" ? "" : two ? "textbf" : "emph";
        if (e.c === "~") pack("ulem"); if (e.c === "=") miss("Highlighting", "is left out, and the words are kept");
        const inner = out.slice(a + 1, z).map((x) => (typeof x === "string" ? x : (e.c === "~" || e.c === "=" ? "" : plain(x.c.repeat(x.n))))).join("");
        b.n -= n; e.n -= n;
        out.splice(a + 1, z - a - 1, how ? `\\${how}{${inner}}` : inner);
        z = a + 2; a = a + 1;
      }
    }
    return out.map((x) => (typeof x === "string" ? x : plain(x.c.repeat(x.n)))).join("");
  }
  function linked(says: string, to: string): string {
    if (to.startsWith("#")) return crossref(to.slice(1), says);
    if (/^(https?:|mailto:|ftp:|doi:)/i.test(to)) { const u = to.replace(/^doi:\s*/i, "https://doi.org/"); return says === to ? web(u) : `\\href{${address(u)}}{${inline(says)}}`; }
    miss("Links to other files", "are kept as their words"); return inline(says);
  }

  // --- the front matter, footnotes and link addresses, wherever they are ---
  const lines = src.split("\n"), starts: number[] = [], feet = new Map<string, string>(), links = new Map<string, string>(), labels = new Map<string, string>();
  { let p = 0; for (const l of lines) { starts.push(p); p += l.length + 1; } }
  let first = 0, yaml: Record<string, string[]> = {};
  if (/^---[ \t]*$/.test(lines[0] ?? "")) { const e = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)[ \t]*$/.test(l)); if (e > 0 && lines.slice(1, e).some((l) => /^[\w-]+\s*:/.test(l) || !l.trim())) { yaml = readYaml(lines.slice(1, e)); first = e + 1; } }
  const gone = new Set<number>();
  { let fence = "";
    for (let i = first; i < lines.length; i++) {
      const f = FENCE.exec(lines[i]);
      if (f) { if (!fence) fence = f[2]; else if (f[2][0] === fence[0] && f[2].length >= fence.length && !f[3].trim()) fence = ""; continue; }
      if (fence) continue;
      const n = NOTE.exec(lines[i]), l = !n && LINK.exec(lines[i]);
      if (l) { links.set(l[1].toLowerCase(), l[2] ?? l[3]); gone.add(i); }
      if (!n) continue;
      const all = [n[2]]; gone.add(i);
      while (i + 1 < lines.length) { const next = lines[i + 1]; if (/^\s*$/.test(next) ? /^(\t| {2,})\S/.test(lines[i + 2] ?? "") : /^(\t| {2,})/.test(next) || (all.at(-1) && !NOTE.test(next) && !LINK.test(next) && !HEAD.test(next) && !ITEM.test(next))) { all.push(next.trim()); gone.add(++i); } else break; }
      feet.set(n[1], all.join("\n"));
    }
  }
  // Labels first, so that a link to something further on is found.
  const attrs = (t: string) => { const m = /\s*\{([^{}]*)\}\s*$/.exec(t); return m && /[#.=-]/.test(m[1]) ? { id: /#([^\s}]+)/.exec(m[1])?.[1] ?? "", all: m[1], rest: t.slice(0, m.index) } : { id: "", all: "", rest: t }; };
  const safeLabel = (id: string, kind: string) => { const k = /^(fig|tbl|tab|eq|sec|ch|lst|thm|app)[:-]/.test(id) ? id : `${kind}:${id}`; return k.replace(/[^\w:.-]+/g, "-"); };
  const taken = new Set<string>(), wants = new Set([...src.matchAll(/\]\(#([^)\s]+)\)|(?<![\p{L}\d])@((?:fig|tbl|tab|eq|sec|lst)[:-][\w:.-]*\w)/gu)].map((m) => m[1] ?? m[2]));
  const anchor = (t: string) => t.toLowerCase().replace(/[^\p{L}\d\s_-]/gu, "").trim().replace(/\s+/g, "-");
  const claim = (id: string, kind: string) => { const l = unique(safeLabel(id, kind), taken); taken.add(l); labels.set(id, l); return l; };
  for (const m of src.matchAll(/^(#{1,6})[ \t]+(.+?)[ \t]*$|\{#([^\s}]+)[^}]*\}/gm)) {
    if (m[3]) { if (!labels.has(m[3])) claim(m[3], /^\$\$|^\\\]/.test(src.slice(src.lastIndexOf("\n", m.index) + 1)) ? "eq" : "fig"); continue; }
    const a = attrs(m[2]), id = a.id || (wants.has(anchor(a.rest)) ? anchor(a.rest) : "");
    if (id && !labels.has(id)) claim(id, m[1].length === 1 && o.top === "chapter" ? "ch" : "sec");
  }

  // --- what the headings are ---
  const heads: { level: number; t: string }[] = [];
  { let f = ""; for (let i = first; i < lines.length; i++) { const x = FENCE.exec(lines[i]); if (x) { f = f ? (x[2][0] === f[0] && x[2].length >= f.length ? "" : f) : x[2]; continue; } if (f) continue; const h = HEAD.exec(lines[i]); if (h) heads.push({ level: h[1].length, t: h[2] ?? "" }); else if (/^(=+|-+)[ \t]*$/.test(lines[i]) && lines[i - 1]?.trim() && !/^\s*([-+*>|]|\d+[.)])/.test(lines[i - 1]) && !lines[i - 1].includes("|") && lines[i].length > 2) heads.push({ level: lines[i][0] === "=" ? 1 : 2, t: lines[i - 1] }); } }
  const top = Math.min(6, ...heads.map((h) => h.level)), alone = !yaml.title && heads.length > 0 && heads[0].level === top && heads.filter((h) => h.level === top).length === 1 && (heads.length > 1 || firstWords() === heads[0].t);
  function firstWords() { const l = lines.slice(first).find((x) => x.trim()) ?? ""; return HEAD.exec(l)?.[2] ?? l; }
  const base = alone && heads.length > 1 ? Math.min(...heads.slice(1).map((h) => h.level)) : top;
  const NUM = /^(?:\d+(?:\.\d+)*\.?|[IVX]+\.)\s+(?=\S)/, body = alone ? heads.slice(1) : heads, typed = body.filter((h) => NUM.test(h.t)).length, numbered = typed >= 2 && typed >= body.filter((h) => !/^(references|bibliography|abstract|acknowledge?ments?|appendix)\b/i.test(h.t)).length * .6;

  // --- blocks ---
  interface Out { tex: string; a: number; z: number }
  let topmost = true, inAbstract = false;
  const abstract: string[] = [];
  const envs = (name: string, t: string) => `\\begin{${name}}\n${t}\n\\end{${name}}`;
  /** `ls` are lines with what holds them already taken off. */
  function read(ls: string[], skip?: Set<number>): Out[] {
    const out: Out[] = [], outer = topmost;
    let i = 0;
    const put = (tex: string, a: number, z: number) => { if (outer && inAbstract) { if (tex) abstract.push(tex); out.push({ tex: "", a, z }); } else out.push({ tex, a, z }); };
    const nested = (x: string[]) => { const was = topmost; topmost = false; const t = join(read(x)); topmost = was; return t; };
    const starting = (k: number) => { const l = ls[k]; return /^\s*$/.test(l) || !!skip?.has(k) || FENCE.test(l) || /^ {0,3}#{1,6}([ \t]|$)/.test(l) || RULE.test(l) || /^ {0,3}>/.test(l) || /^\s*(\$\$|\\\[|<!--|\\begin\{)/.test(l) || (/^ *([-+*]|1[.)]) +\S/.test(l)) || (l.includes("|") && DELIM.test(ls[k + 1] ?? "") && ls[k + 1].includes("|")); };
    while (i < ls.length) {
      const l = ls[i], a = i;
      let m: RegExpExecArray | null;
      if (skip?.has(i) || !l.trim()) { i++; continue; }
      if ((m = FENCE.exec(l))) {
        const [, pad, q, info] = m; i++;
        const code: string[] = [];
        while (i < ls.length && !(new RegExp(`^ {0,3}${q[0] === "~" ? "~" : "`"}{${q.length},}[ \\t]*$`).test(ls[i]))) code.push(ls[i++].replace(new RegExp(`^ {0,${pad.length}}`), ""));
        i++;
        if (/^\{=(latex|tex)\}/.test(info)) put(tame(code.join("\n")), a, i);
        else if (/^(latex|tex)\b/.test(info) && /^\s*\\begin\{(figure|table|tikzpicture|tabular)/.test(code.join("\n"))) put(tame(code.join("\n")), a, i);
        else if (/^math\b/.test(info)) put(display(code.join("\n"), ""), a, i);
        else { if (/^(mermaid|dataview|plantuml)/.test(info)) miss("A drawing written as code", "is kept as code"); r.has.listings++; put(envs("verbatim", code.join("\n").replace(/\\end\{verbatim\}/g, "\\end {verbatim}")), a, i); }
      } else if ((m = HEAD.exec(l))) { i++; heading(m[1].length, m[2] ?? "", a, i); }
      else if (/^\s*<!--/.test(l) || /^\s*%%/.test(l)) {
        const shut = /^\s*%%/.test(l) ? "%%" : "-->"; let t = l.trim().slice(shut === "%%" ? 2 : 4); i++;
        while (!t.includes(shut) && i < ls.length) t += `\n${ls[i++]}`;
        const e = t.indexOf(shut), after = e < 0 ? "" : t.slice(e + shut.length).trim();
        if (after) ls[--i] = after;
        remark((e < 0 ? t : t.slice(0, e)), a, Math.max(i, a + 1));
      } else if (/^\s*(\$\$|\\\[)/.test(l)) {
        const dollar = /^\s*\$\$/.test(l), shut = dollar ? "$$" : "\\]"; let t = l.trim().slice(2); i++;
        while (!t.includes(shut) && i < ls.length && (ls[i].trim() || ls.slice(i).some((x) => x.includes(shut)))) t += `\n${ls[i++]}`;
        const e = t.indexOf(shut), after = e < 0 ? "" : t.slice(e + 2), id = /^\s*\{#([^\s}]+)[^}]*\}/.exec(after), more = after.slice(id?.[0].length ?? 0).trim();
        put(display(e < 0 ? t : t.slice(0, e), id ? labels.get(id[1]) ?? "" : ""), a, i);
        if (more) { ls[--i] = more; }
      } else if ((m = /^\s*\\begin\{([a-zA-Z*]+)\}/.exec(l))) {
        const end = `\\end{${m[1]}}`, t = [l]; i++;
        while (!t.at(-1)!.includes(end) && i < ls.length) t.push(ls[i++]);
        if (/^(equation|align|gather|multline)/.test(m[1])) { r.has.formulas++; pack("amsmath"); }
        put(t.join("\n").trim(), a, i);
      } else if (RULE.test(l)) { i++; if (out.length) { miss("Lines across the page", "are left out"); put("", a, i); } }
      else if (/^ {0,3}>/.test(l)) {
        const q: string[] = [];
        while (i < ls.length && (/^ {0,3}>/.test(ls[i]) || (ls[i].trim() && q.at(-1)?.trim() && !starting(i)))) q.push(ls[i++].replace(/^ {0,3}> ?/, ""));
        const call = /^\[!(\w+)\][-+]?\s*(.*)$/.exec(q[0]); r.has.quotes++;
        if (call) q[0] = `**${call[2] || call[1][0].toUpperCase() + call[1].slice(1).toLowerCase()}**`;
        if (call && q[1]?.trim()) q.splice(1, 0, "");
        put(envs("quote", nested(q)), a, i);
      } else if ((m = ITEM.exec(l)) && !(m[2].length === 2 && /[a-zA-Z]/.test(m[2][0]) && !m[3])) { i = list(ls, i, m, put, nested, starting); }
      else if (l.includes("|") && DELIM.test(ls[i + 1] ?? "") && (ls[i + 1].includes("|") || l.trim().startsWith("|"))) { i = table(ls, i, put, out); }
      else if (/^ {4,}\S/.test(l)) {
        const c: string[] = [];
        while (i < ls.length && (/^ {4}/.test(ls[i]) || !ls[i].trim())) c.push(ls[i++].slice(4));
        while (!c.at(-1)?.trim()) c.pop();
        r.has.listings++; put(envs("verbatim", c.join("\n")), a, i);
      } else if (/^\s*\+[-=+]+\+\s*$/.test(l)) { const g: string[] = []; while (i < ls.length && /^\s*[+|]/.test(ls[i])) g.push(ls[i++]); miss("A table drawn with + and -", "is kept as it was typed. Tables with | between the cells are carried over"); put(envs("verbatim", g.join("\n")), a, i); }
      else {
        const p = [l]; i++;
        let level = 0;
        while (i < ls.length) { const s = /^ {0,3}(=+|-+)[ \t]*$/.exec(ls[i]); if (s && (s[1][0] === "=" || s[1].length > 1)) { level = s[1][0] === "=" ? 1 : 2; i++; break; } if (starting(i)) break; p.push(ls[i++]); }
        if (level) heading(level, p.join(" "), a, i); else para(p.join("\n"), a, i, out, put);
      }
    }
    return out;

    function heading(level: number, t: string, a2: number, z: number) {
      const x = attrs(t.trim()), words = x.rest.trim();
      if (!outer) { put(`\\textbf{${inline(words)}}`, a2, z); return; }
      inAbstract = false;
      if (alone && !r.title && level === top) { r.title = inline(words); out.push({ tex: "", a: a2, z }); return; }
      if (/^(abstract|summary)$/i.test(words) && !yaml.abstract && !r.has.headings && /^abstract$/i.test(words)) { inAbstract = true; out.push({ tex: "", a: a2, z }); return; }
      if (/^(references|bibliography|works cited)$/i.test(words) && !lines.slice(z).some((q, k) => q.trim() && !gone.has(z + k))) { out.push({ tex: "", a: a2, z }); return; }
      r.has.headings++;
      const deep = Math.max(0, level - base), names = o.top === "chapter" ? ["chapter", "section", "subsection", "subsubsection", "paragraph"] : ["section", "subsection", "subsubsection", "paragraph"], name = names[Math.min(deep, names.length - 1)], says = numbered ? words.replace(NUM, "") : words, id = x.id || (wants.has(anchor(words)) ? anchor(words) : ""), star = /(^|\s)(-|\.unnumbered)(\s|$)/.test(x.all) || /^(references|bibliography|acknowledge?ments?)$/i.test(says) ? "*" : "";
      put(`\\${name}${star}{${inline(says)}}${id && !star ? `\n\\label{${labels.get(id)}}` : ""}`, a2, z);
    }
    function remark(t: string, a2: number, z: number) {
      const w = t.trim();
      r.has.comments++;
      if (!o.notes || !w) { out.push({ tex: "", a: a2, z }); return; }
      const [head, ...more] = w.split("\n").map((x) => x.trim()).filter(Boolean), ours = /^(TODO|FIXME|NOTE|EDIT|AIM)\b[^:]*:/.test(head), parts = more.filter((x) => /^[|+>-] /.test(x));
      const tex = ours && parts.length === more.length ? [head, ...parts.map((x) => `  ${x}`)] : [`${ours ? "" : "NOTE: "}${[head, ...more].join(" ")}`], text = tex.map((x) => `% ${x.replace(/- -/g, "--")}`).join("\n");
      // It sits straight under the paragraph it is about.
      const under = out.findLast((x) => x.tex && !x.tex.startsWith("\\section"));
      if (under && under === out.at(-1)) { under.tex += `\n${text}`; out.push({ tex: "", a: a2, z }); } else out.push({ tex: text, a: a2, z });
    }
  }
  function display(t: string, label: string): string {
    let x = formula(t.trim()).replace(/\n\s*\n+/g, "\n");
    const own = /^\\begin\{(align|gather|equation|multline|eqnarray|flalign|alignat)(\*?)\}/.exec(x), l = /\\label\{/.test(x);
    if (own) { pack("amsmath"); return label && !l && !own[2] ? x.replace(/\s*\\end\{[a-z*]+\}$/, (e) => `\\label{${label}}${e}`) : x; }
    if (/\\\\/.test(x) && !/\\begin\{/.test(x)) { pack("amsmath"); x = envs(x.includes("&") ? "aligned" : "gathered", x); }
    const inside = x.split("\n").map((q) => `  ${q.trim()}`).join("\n");
    return label || l || /\\tag\b/.test(x) ? `\\begin{equation}${label ? `\\label{${label}}` : ""}\n${inside}\n\\end{equation}` : `\\[\n${inside}\n\\]`;
  }
  function figure(m: RegExpExecArray, embed: boolean): string | null {
    const to = embed ? m[1] : m[2] ?? m[3], alt = embed ? "" : m[1], [says, size] = /^(.*)\|(\d+%?)(x\d+)?$/.exec(alt)?.slice(1) ?? [alt, embed ? m[2] ?? "" : ""], at = embed ? "" : m[5] ?? "";
    if (/^(https?:)?\/\/|^data:/.test(to) || (embed && !/\.(png|jpe?g|pdf|svg|eps|gif|webp|bmp|tiff?)$/i.test(to))) return null;
    pack("graphicx");
    const id = /#([^\s}]+)/.exec(at)?.[1], words = says.trim() || m[4] && !embed && says.trim() || "";
    return `\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=${wide(at, size) || "0.8"}\\linewidth]{${file(to)}}${words ? `\n  \\caption{${inline(words)}}` : ""}${id ? `\n  \\label{${labels.get(id)}}` : ""}\n\\end{figure}`;
  }
  function para(t: string, a: number, z: number, out: Out[], put: (t: string, a: number, z: number) => void) {
    // Comments inside a paragraph go under it.
    const kept: string[] = [], words = t.replace(/<!--([\s\S]*?)(-->|$)/g, (_, x: string) => { r.has.comments++; if (o.notes && x.trim()) kept.push(`% NOTE: ${x.trim().replace(/\s+/g, " ")}`); return ""; }).replace(/<img\b([^>]*)>/gi, (x, at: string) => { const f = (k: string) => new RegExp(`${k}\\s*=\\s*["']([^"']*)`, "i").exec(at)?.[1] ?? "", s = f("src"); return s ? `![${f("alt")}](<${s}>)${/%$/.test(f("width")) ? `{width=${f("width")}}` : ""}` : x; }).trim();
    const pics: string[] = [];
    let rest = words;
    for (let m = IMAGE.exec(rest), e = m ? null : EMBED.exec(rest); m || e; m = IMAGE.exec(rest), e = m ? null : EMBED.exec(rest)) { const f = figure((m ?? e)!, !m); if (f === null) break; pics.push(f); rest = rest.slice((m ?? e)![0].length).trim(); }
    const cap = /^(?:Table:|:)\s+([\s\S]+)$/.exec(words), last = out.findLast((x) => x.tex);
    if (pics.length && !rest) put([...pics, ...kept].join("\n\n"), a, z);
    else if (cap && last?.tex.startsWith("\\begin{center}\n\\begin{tab")) { last.tex = caption(last.tex, cap[1]); out.push({ tex: "", a, z }); }
    else { const x = inline(words).trim(); put(x + (kept.length ? `${x ? "\n" : ""}${kept.join("\n")}` : ""), a, z); }
  }
  function caption(tex: string, says: string): string {
    const x = attrs(says.trim()), body = tex.split("\n").slice(1, -1).map((l) => `  ${l}`).join("\n");
    return `\\begin{table}[htbp]\n  \\centering\n  \\caption{${inline(x.rest.trim())}}${x.id ? `\n  \\label{${labels.get(x.id)}}` : ""}\n${body}\n\\end{table}`;
  }
  function list(ls: string[], i: number, m: RegExpExecArray, put: (t: string, a: number, z: number) => void, nested: (x: string[]) => string, starting: (k: number) => boolean): number {
    const a = i, pad = m[1].length, kind = (t: string) => (/^[-+*]$/.test(t) ? t : /[.]$/.test(t) ? "." : ")"), mine = kind(m[2]), items: string[][] = [];
    let loose = false;
    while (i < ls.length) {
      const n = ITEM.exec(ls[i]);
      if (!n || n[1].length > pad + 1 || n[1].length < pad || kind(n[2]) !== mine || RULE.test(ls[i])) break;
      const inner = n[1].length + n[2].length + (n[3].length > 4 || !n[3] ? 1 : n[3].length), x = [ls[i].slice(Math.min(ls[i].length, inner))]; i++;
      while (i < ls.length) {
        const l = ls[i], by = /^ */.exec(l)![0].length;
        if (!l.trim()) { const k = ls.findIndex((q, j) => j > i && q.trim()); if (k < 0) { i = ls.length; break; } const next = ITEM.exec(ls[k]), far = /^ */.exec(ls[k])![0].length; if (far >= inner || (next && next[1].length >= pad + 2)) { x.push(""); i++; if (!(next && far > pad)) loose = true; continue; } if (next && far === pad && kind(next[2]) === mine) { loose = true; i = k; } break; }
        if (by >= inner) x.push(l.slice(inner)); else if (ITEM.test(l)) { if (by < pad + 2) break; x.push(l.slice(Math.min(by, inner))); } else if (!starting(i) && x.at(-1)?.trim()) x.push(l.trim()); else break;
        i++;
      }
      items.push(x);
    }
    r.has.lists++;
    const n = Number.parseInt(m[2].replace(/^\(/, ""), 10), ordered = !/^[-+*]$/.test(m[2]);
    const done = items.map((x) => { const box = /^\[([ xX])\]\s+/.exec(x[0]); if (box) { miss("Tick boxes", "are left out, and their points are kept"); x[0] = x[0].slice(box[0].length); } return `  \\item ${nested(x).replace(/\n(?=.)/g, "\n  ")}`; });
    put(`\\begin{${ordered ? "enumerate" : "itemize"}}${ordered && n > 1 ? `\n  \\setcounter{enumi}{${n - 1}}` : ""}\n${done.join(loose ? "\n\n" : "\n")}\n\\end{${ordered ? "enumerate" : "itemize"}}`, a, i);
    return i;
  }
  function table(ls: string[], i: number, put: (t: string, a: number, z: number) => void, out: Out[]): number {
    const a = i, cells = (l: string) => { const t = l.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, ""), c = t.split(/(?<!\\)\|/); if (c.length !== want && want) { const s: string[] = [""]; let hold = ""; for (let k = 0; k < t.length; k++) { const q = t[k]; if (q === "\\") { s[s.length - 1] += q + (t[++k] ?? ""); continue; } if ((q === "$" || q === "`") && (!hold || hold === q)) hold = hold ? "" : q; if (q === "|" && !hold) s.push(""); else s[s.length - 1] += q; } if (s.length === want) return s.map((x) => x.replace(/\\\|/g, "|").trim()); } return c.map((x) => x.replace(/\\\|/g, "|").trim()); };
    let want = 0;
    const al = cells(ls[i + 1]).map((c) => (/^:.*:$/.test(c) ? "c" : /:$/.test(c) ? "r" : "l")); want = al.length;
    const head = cells(ls[i]), rows: string[][] = []; i += 2;
    while (i < ls.length && ls[i].trim() && ls[i].includes("|") && !/^ {0,3}>/.test(ls[i])) rows.push(cells(ls[i++]));
    r.has.tables++; pack("booktabs");
    const fit = (x: string[]) => al.map((_, k) => inline(x[k] ?? "").replace(/\\\\\n?/g, " ")), H = fit(head), R = rows.map(fit), width = al.map((_, k) => Math.max(...[H, ...R].map((x) => x[k].replace(/\\[a-zA-Z]+/g, "").length))), all = width.reduce((x, y) => x + y, 0);
    // A column of sentences needs a width to wrap in.
    const long = width.map((w) => all > 80 && w > 24), short = width.reduce((x, w, k) => x + (long[k] ? 0 : w), 0) / 95, share = width.reduce((x, w, k) => x + (long[k] ? Math.sqrt(w) : 0), 0), cols = al.map((c, k) => (long[k] ? `p{${(Math.max(.1, Math.sqrt(width[k]) / share * Math.max(.4, .9 - short))).toFixed(2)}\\linewidth}` : c)).join("");
    const row = (x: string[]) => `  ${x.join(" & ")} \\\\`;
    let tex = envs("center", `\\begin{tabular}{${cols}}\n  \\toprule\n${H.some(Boolean) ? `${row(H)}\n  \\midrule\n` : ""}${R.map(row).join("\n")}\n  \\bottomrule\n\\end{tabular}`);
    const over = out.at(-1), said = over && /^(?:Table:|:)\s+([\s\S]+)$/.exec(over.tex);
    if (said) { const src2 = ls.slice(over.a, over.z).join("\n").replace(/^\s*(?:Table:|:)\s+/, ""); tex = caption(tex, src2); over.tex = ""; }
    put(tex, a, i);
    return i;
  }

  // --- put together ---
  const line = (k: string) => (yaml[k] ?? []).map((x) => inline(x.replace(/\s+/g, " ").trim())).filter(Boolean);
  r.title = [line("title").join(" "), line("subtitle").join(" ")].filter(Boolean).join(": ");
  r.authors = [...line("author"), ...line("authors")]; const homes = line("affiliations"), at = (t: string) => (/^\d+(\s*,\s*\d+)*$/.test(t) && homes.length ? t.split(",").map((n) => homes[Number(n) - 1]).filter(Boolean).join(", ") : t);
  r.places = [...new Set([...line("institute").map(at), ...line("affiliation"), ...homes])]; r.whose = (yaml.whose ?? []).map((x) => at(inline(x))); if (r.whose.length !== r.authors.length) r.whose = []; r.date = line("date").join(" ");
  r.keywords = line("keywords").join(", "); r.bib = yaml.bibliography ?? [];
  if (yaml.abstract) r.abstract = yaml.abstract.join("\n\n").split(/\n\s*\n/).map((p) => inline(p.trim())).join("\n\n");
  const other = Object.keys(yaml).filter((k) => /^(tags|aliases|cssclass(es)?|categories|csl|header-includes|toc|numbersections|format|output|status|type)$/.test(k));
  if (other.length) miss(`Settings at the top (${other.slice(0, 3).join(", ")})`, "aren’t used");
  // Tabs line up in fours, as Markdown reads them.
  const ls = lines.map((l) => (/^[ ]*\t/.test(l) ? l.replace(/^[ \t]+/, (w) => { let n = 0; for (const c of w) n += c === "\t" ? 4 - (n % 4) : 1; return " ".repeat(n); }) : l)), skip = new Set(gone);
  for (let i = 0; i < first; i++) skip.add(i);
  const outs = read(ls, skip);
  if (abstract.length) r.abstract = abstract.join("\n\n");
  if (!r.title) r.title = plain(o.name);
  let made = "";
  if (first) r.pieces.push({ from: 0, to: starts[first - 1] + lines[first - 1].length, at: -1, end: -1 });
  for (const x of outs) {
    if (x.tex && made) made += "\n\n";
    const z = Math.min(x.z, lines.length); let e = z; while (e > x.a + 1 && !lines[e - 1].trim()) e--;
    r.pieces.push({ from: starts[x.a], to: starts[e - 1] + lines[e - 1].length, at: x.tex ? made.length : -1, end: x.tex ? made.length + x.tex.length : -1 }); made += x.tex;
  }
  r.body = made;
  if (strange.size) miss([...strange].slice(0, 6).join(" "), `${strange.size === 1 ? "is a sign" : "are signs"} LaTeX may not be able to print`);
  r.lost = [...lose].map(([what, l]) => ({ what, say: l.say }));
  return r;
}
const join = (l: { tex: string }[]) => l.map((x) => x.tex).filter(Boolean).join("\n\n");

/** The few shapes of YAML people write at the top of a note: words, blocks and lists, and lists of authors with details. */
export function readYaml(ls: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}, bare = (t: string) => { const x = t.trim(), q = /^(["'])([\s\S]*)\1$/.exec(x); return q ? (q[1] === '"' ? q[2].replace(/\\(["\\])/g, "$1") : q[2].replaceAll("''", "'")) : x.replace(/\s+#.*$/, ""); };
  for (let i = 0; i < ls.length; i++) {
    const m = /^([\w-]+)\s*:\s*(.*)$/.exec(ls[i]);
    if (!m) continue;
    const key = m[1].toLowerCase(), block: string[] = [];
    while (i + 1 < ls.length && (/^\s+/.test(ls[i + 1]) || /^- /.test(ls[i + 1]) || !ls[i + 1].trim())) block.push(ls[++i]);
    if (/^[|>][-+]?\s*$/.test(m[2])) { const by = Math.min(...block.filter((l) => l.trim()).map((l) => /^\s*/.exec(l)![0].length)), t = block.map((l) => l.slice(by)).join("\n").trim(); if (t) out[key] = [t]; continue; }
    if (/^\[.*\]$/.test(m[2])) { out[key] = (m[2].slice(1, -1).match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(bare).filter(Boolean); continue; }
    if (m[2].trim()) { out[key] = [bare([m[2], ...block.map((l) => l.trim())].join(" "))].filter(Boolean); continue; }
    const items: string[] = [], whose: string[] = [], by = /^authors?$/.test(key);
    // Within an author, how far in a list of affiliations starts, and a place given before its author's name.
    let under = -1, early = "";
    const home = (t: string) => { (out.institute ??= []).push(t); if (early === "-") early = t; else whose[items.length - 1] = [whose[items.length - 1], t].filter(Boolean).join(", "); };
    for (const l of block) {
      const deep = /^\s*/.exec(l)![0].length;
      if (by && under >= 0 && deep > under) { const t = bare(l.replace(/^\s*(-\s+)?(name\s*:)?/, "")); if (t && !/^\s*(-\s+)?(?!name)[\w-]+\s*:/.test(l)) home(t); continue; }
      under = by && /^\s*(-\s+)?(affiliations?|institute|institution)\s*:\s*$/.test(l) ? deep : -1;
      if (by && under < 0 && /^\s*-\s+(affiliations?|institute|institution)\s*:/.test(l)) early = "-";
      const x = /^\s*-\s+(.*)$/.exec(l), pair = /^\s*(?:-\s+)?([\w-]+)\s*:\s*(.*)$/.exec(l);
      if (pair && !/^["']/.test(x?.[1] ?? "")) { if (/^(name|literal)$/.test(pair[1]) && pair[2]) { items.push(bare(pair[2])); if (early && early !== "-") whose[items.length - 1] = early; early = ""; } else if (/^(affiliations?|institute|institution)$/.test(pair[1]) && pair[2]) home(bare(pair[2])); else if (x && !/^(name|literal|given|family|orcid|email|id|ref)$/.test(pair[1])) items.push(bare(x[1])); } else if (x) items.push(bare(x[1]));
    }
    if (items.length) out[key] = items;
    if (by && whose.some(Boolean)) out.whose = items.map((_, n) => whose[n] ?? "");
  }
  return out;
}
