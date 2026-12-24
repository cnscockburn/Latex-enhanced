/** Writes the paper as Markdown that Pandoc, Zettlr, Obsidian and this app can read. Pure: pictures are named here and made elsewhere. */
import { blocks, type Bit, type Block, type Item } from "./blocks";
import type { Note } from "./notes";
import type { Doc } from "./parse";
import { mathSource, spelled } from "./print";

export interface MdOptions { /** `[@key]`, or the words that print. */ keys: boolean; /** A paragraph is one long line. */ long: boolean; /** Tasks and notes go as comments. */ notes: Note[] }
/** A picture to save beside it: a file of the paper's, or a figure to draw. */
export interface Pic { path: string; name: string | null; src: string; num: string }
export interface Written { text: string; pics: Pic[]; /** The references it cites, as a .bib file. */ bib: { text: string; n: number } | null; /** What Markdown can't show. */ lost: { what: string; say: string }[] }

const words = (l: Bit[]): string => l.map((b) => (b.k === "text" || b.k === "ref" || b.k === "code" ? b.t : b.k === "cite" ? b.before + b.t + b.after : b.k === "math" ? b.src.replace(/^\$|\$$/g, "") : b.k === "br" ? " " : "")).join("");
export const plainWords = words;
/** Characters that would mean something in Markdown. Those that only might are left as they are. */
const escape = (t: string) => t.replace(/\u00a0/g, " ").replace(/[\\`*$^~]|(?<![\p{L}\d])_|_(?![\p{L}\d])|<(?=[a-zA-Z/!?])|&(?=#?\w+;)|(?<![\p{L}\d])@(?=[\p{L}\d_{])|\[(?=[@^!])|!(?=\[)|\](?=[([{:])/gu, "\\$&");
const HARD = "\u0001", GAP = "\u0002";
/** One thing that a line can't be broken inside. */
const whole = (t: string) => t.replaceAll(" ", GAP);

export function toMarkdown(s: string, d: Doc, o: MdOptions): Written {
  const list = blocks(s, d), out: { at: number; t: string; tight?: boolean }[] = [], notes: string[] = [], lost: Written["lost"] = [], pics: Pic[] = [], head: string[] = [], abstract: string[] = [];
  const used = new Set([...s.slice(d.bodyFrom, d.bodyTo).matchAll(/\\(?:eq|c|C|auto|page|name)?ref\*?\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((x) => x.trim()))), tag = (l?: string) => (l && used.has(l) ? `{#${l}}` : "");
  const miss = (what: string, say: string) => { if (!lost.some((l) => l.what === what && l.say === say)) lost.push({ what, say }); };
  const text = new Set<string>();

  const cite = (b: Bit & { k: "cite" }) => {
    if (!o.keys || !b.keys.length) return escape(b.before + b.t + b.after);
    const m = /^\\([a-zA-Z]+)\*?((?:\[[^\]]*\])*)/.exec(b.src)!, cmd = m[1].toLowerCase(), opts = [...m[2].matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].replaceAll("~", " ")), post = opts.at(-1) ?? "", pre = opts.length > 1 ? opts[0] : "", at = (k: string) => (/^[\p{L}\d_][\p{L}\d_:.#$%&+?<>/-]*$/u.test(k) ? `@${k}` : `@{${k}}`);
    if (cmd === "citeauthor") return escape(b.t);
    if (/^citeyear/.test(cmd)) return `[-${at(b.keys[0])}]`;
    if (/^(citet|textcite)/.test(cmd) || (cmd === "cite" && d.textual)) return b.keys.map((k, i) => at(k) + (post && i === b.keys.length - 1 ? ` [${post}]` : "")).join("; ");
    return `[${pre ? `${pre} ` : ""}${b.keys.map(at).join("; ")}${post ? `, ${post}` : ""}]`;
  };
  const maths = (src: string) => mathSource(spelled(src, d)).replace(/\s*\n\s*/g, " ");
  const one = (b: Bit): string => {
    if (b.k === "text") return b.f.tt ? b.t : escape(b.t);
    if (b.k === "math") return whole(`$${maths(b.src)}$`);
    if (b.k === "cite") return whole(cite(b));
    if (b.k === "ref") return b.keys.length === 1 && d.labels.has(b.keys[0]) ? whole(`[${escape(b.t)}](#${b.keys[0]})`) : escape(b.t);
    if (b.k === "note") { const n = notes.length; notes.push(""); notes[n] = inline(b.bits); return `[^${n + 1}]`; }
    if (b.k === "br") return HARD;
    text.add(/^\\[a-zA-Z]+/.exec(b.t)?.[0] ?? b.t.slice(0, 20));
    return tick(b.t);
  };
  const tick = (t: string) => { const n = Math.max(0, ...[...t.matchAll(/`+/g)].map((m) => m[0].length)), q = "`".repeat(n + 1), pad = /^`|`$/.test(t) ? " " : ""; return whole(q + pad + t.replace(/\n/g, " ") + pad + q); };
  /** Words in one style, with any space moved outside the marks, where Markdown needs it. */
  const wrap = (t: string, a: string, z = a) => { const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!; return m[2] ? m[1] + a + m[2] + z + m[3] : t; };
  const inline = (l: Bit[]): string => layer(l, 0);
  const LAYERS: ((b: Bit) => string | undefined)[] = [(b) => b.url, (b) => (b.f.bf ? "**" : ""), (b) => (b.f.em ? "*" : ""), (b) => (b.f.so ? "~~" : ""), (b) => (b.f.ul ? "u" : b.f.sup ? "sup" : b.f.sub ? "sub" : ""), (b) => (b.f.tt && b.k === "text" ? "`" : "")];
  function layer(l: Bit[], n: number): string {
    if (n === LAYERS.length) return l.map(one).join("");
    let r = "";
    for (let i = 0; i < l.length;) {
      const k = LAYERS[n](l[i]) ?? "";
      let j = i;
      while (j < l.length && (LAYERS[n](l[j]) ?? "") === k) j++;
      const part = l.slice(i, j); i = j;
      if (!k) r += layer(part, n + 1);
      else if (n === 0) { const t = layer(part, 1); r += words(part) === k ? `<${k}>` : `[${t}](${/[\s()]/.test(k) ? `<${k}>` : k})`; }
      else if (k === "`") r += wrap(words(part), "\u0003", "\u0003").replace(/\u0003([\s\S]*)\u0003/, (_, x: string) => tick(x));
      else if (n === 4) r += wrap(layer(part, 5), `<${k}>`, `</${k}>`);
      else r += wrap(layer(part, n + 1), k);
    }
    return r;
  }
  /** A paragraph broken into lines, none of which starts with something Markdown would read as a list or heading. */
  const fold = (t: string, width = 72) => {
    const clean = (x: string) => x.replace(/^(\d+)([.)])(?=\s|$)/, "$1\\$2").replace(/^([-+]|#{1,6}|>)(?=\s|$)/, "\\$1").replace(/^(>|:(?=\s))/, "\\$1"), done = (x: string) => x.replaceAll(GAP, " ");
    return t.split(HARD).map((run) => {
      if (o.long) return done(clean(run.trim()));
      const rows: string[] = [];
      let row = "";
      for (const w of run.trim().split(/ +/)) {
        const len = [...done(w)].length;
        if (row && [...done(row)].length + 1 + len > width && !/^([-+>:|]|#+|=+|\d+[.)])/.test(w)) { rows.push(row); row = w; } else row += (row ? " " : "") + w;
      }
      return done(clean([...rows, row].join("\n")));
    }).join("\\\n");
  };
  const flat = (l: Bit[]) => inline(l).replaceAll(HARD, " ").replaceAll(GAP, " ").trim();
  const quote = (t: string) => (/^[\p{L}\d][^:#\n"'{}[\],&*?|<>=!%@`\\]*$/u.test(t) && !/^(true|false|null|yes|no|on|off|[\d.]+)$/i.test(t) ? t : `"${t.replace(/[\\"]/g, "\\$&")}"`);
  const fence = (t: string, lang = "") => { const q = "`".repeat(Math.max(3, ...[...t.matchAll(/`{3,}/g)].map((m) => m[0].length + 1))); return `${q}${lang}\n${t}\n${q}`; };

  // --- lists: each point is indented by the width of the mark of the one it is in ---
  let widths: number[] = [], prev: Item | undefined;
  const push = (b: Block, t: string) => {
    const i = b.item;
    if (!i) { widths = []; prev = undefined; out.push({ at: b.from, t }); return; }
    widths = widths.slice(0, i.first ? i.depth - 1 : i.depth);
    const by = " ".repeat(widths.slice(0, i.first ? undefined : i.depth).reduce((a, x) => a + x, 0)), mark = i.first ? (i.ordered ? `${i.n}. ` : "- ") : "";
    if (i.first) widths[i.depth - 1] = mark.length;
    out.push({ at: b.from, t: (by + mark + t.replace(/\n(?=.)/g, `\n${by}${" ".repeat(mark.length)}`)), tight: i.first && !!prev });
    prev = i;
  };
  let inAbstract = false;
  for (const b of list) {
    const label = b.k === "eq" ? tag(b.labels.find((l) => used.has(l))) : b.k === "figure" || b.k === "table" || b.k === "head" ? tag(b.label) : "";
    if (b.k === "para" && b.look === "env" && /^Abstract$/.test(words(b.bits))) { inAbstract = true; continue; }
    if (b.k === "para" && b.look === "abstract" && inAbstract) { abstract.push(fold(inline(b.bits))); continue; }
    if (b.k !== "para" || b.look !== "abstract") inAbstract = false;
    if (b.k === "title") {
      const people = b.people.map(flat).filter(Boolean), places = b.places.map(flat).filter(Boolean), row = (k: string, l: string[]) => { if (l.length === 1) head.push(`${k}: ${quote(l[0])}`); else if (l.length) head.push(`${k}:`, ...l.map((x) => `  - ${quote(x)}`)); };
      head.push(`title: ${quote(flat(b.title))}`); row("author", people); row("institute", places); if (b.date) head.push(`date: ${quote(b.date)}`);
    } else if (b.k === "head") { const t = `${"#".repeat(b.level)} ${flat(b.bits)}`, x = [label.slice(1, -1), b.num ? "" : ".unnumbered"].filter(Boolean).join(" "); push(b, x ? `${t} {${x}}` : t); }
    else if (b.k === "para") { const t = fold(inline(b.bits), 72 - (b.item ? 4 : 0)); push(b, b.look === "quote" ? t.replace(/^/gm, "> ") : t); }
    else if (b.k === "eq") push(b, `$$\n${mathSource(spelled(b.src, d)).split("\n").map((l) => l.trim()).filter(Boolean).join("\n")}\n$$${label ? ` ${label}` : ""}`);
    else if (b.k === "code") { if (!b.listing) miss("Some LaTeX", "is kept as code, because it can’t be read as words"); push(b, fence(b.t, b.listing ? "" : "latex")); }
    else if (b.k === "figure") {
      const name = b.num ? `Figure ${b.num}` : "A figure", cap = b.cap ? flat(b.cap) : "", first = pics.length, stem = fileOf(b.label?.replace(/^\w+:/, "") || (b.num ? `figure-${b.num}` : "figure"));
      for (const p of b.pics) pics.push({ path: pathFor(p.replace(/\.(pdf|eps|svg)$/i, "").replace(/^(\.\.?\/)+/, ""), /\.(png|jpe?g)$/i.exec(p)?.[0] ?? ".png", pics), name: p, src: b.src, num: name });
      if (!b.pics.length && b.plot) pics.push({ path: pathFor(`figures/${stem}`, ".png", pics), name: null, src: b.src, num: name });
      const mine = pics.slice(first);
      if (!mine.length) { miss(name, "is drawn with LaTeX, so its code is kept instead"); push(b, fence(b.src, "latex") + (cap ? `\n\n${fold(cap)}` : "")); }
      else if (mine.length === 1) push(b, `![${cap}](${link(mine[0].path)})${label}`);
      else push(b, `${mine.map((p) => `![](${link(p.path)})`).join("\n")}${cap ? `\n\n${fold(cap)}` : ""}`);
    } else if (b.k === "table") push(b, table(b, label));
    else if (b.k === "refs" && !o.keys && b.items.length) push(b, `# References {.unnumbered}\n\n${b.items.map((i) => (i.mark ? `${i.mark.replace(/^\[/, "\\[")} ` : "") + fold(inline(i.bits))).join("\n\n")}`);
  }
  function table(b: Block & { k: "table" }, label: string): string {
    const wide = Math.max(1, ...b.rows.map((r) => r.cells.reduce((n, c) => n + c.wide, 0))), name = b.num ? `Table ${b.num}` : "A table";
    const grid = b.rows.map((r, i) => r.cells.flatMap((c, k) => [inline(b.cells[i][k]).replaceAll(HARD, " ").replaceAll(GAP, " ").trim().replace(/(?<!\\)\|/g, "\\|"), ...Array.from({ length: c.wide - 1 }, () => "")])), heads = b.rows.filter((r) => r.head).length;
    if (!grid.length) { miss(name, "can’t be read, so its LaTeX is kept as code"); return fence(b.src, "latex"); }
    if (b.rows.some((r) => r.cells.some((c) => c.wide > 1))) miss(name, "loses its merged cells, which Markdown can’t show");
    if (b.rows.some((r) => r.cells.some((c) => c.tall > 1))) miss(name, "loses the cells that span rows, which Markdown can’t show");
    // Only one row can be the heading, so any others above the rule are joined to it.
    if (heads > 1) { miss(name, "has its heading rows joined into one"); const top = Array.from({ length: wide }, (_, c) => grid.slice(0, heads).map((r) => r[c] ?? "").filter(Boolean).join(" ")); grid.splice(0, heads, top); }
    else if (!heads) grid.unshift(Array.from({ length: wide }, () => ""));
    const model = b.rows.find((r) => !r.head && r.cells.every((c) => c.wide === 1)) ?? b.rows.at(-1)!, al = Array.from({ length: wide }, (_, c) => model.cells[c]?.al ?? "l"), w = al.map((_, c) => Math.max(3, ...grid.map((r) => [...(r[c] ?? "")].length))), fits = w.reduce((a, x) => a + x + 3, 1) <= 110;
    const row = (r: string[]) => `| ${al.map((a, c) => { const t = r[c] ?? "", n = fits ? w[c] - [...t].length : 0; return a === "r" ? " ".repeat(n) + t : t + " ".repeat(n); }).join(" | ")} |`;
    const rule = `|${al.map((a, c) => { const n = fits ? w[c] : 3; return a === "r" ? `${"-".repeat(n + 1)}:` : a === "c" ? `:${"-".repeat(n)}:` : "-".repeat(n + 2); }).join("|")}|`, cap = b.cap ? flat(b.cap) : "";
    return `${row(grid[0])}\n${rule}\n${grid.slice(1).map(row).join("\n")}${cap || label ? `\n\n: ${cap}${label ? ` ${label}` : ""}` : ""}`;
  }
  if (text.size) miss([...text].slice(0, 3).join(", ") + (text.size > 3 ? ` and ${text.size - 3} more` : ""), `${text.size === 1 ? "is" : "are"} kept as code, because Markdown has nothing like ${text.size === 1 ? "it" : "them"}`);
  // Each note goes under the paragraph it is about.
  for (const n of o.notes) {
    if (n.command) continue;
    const say = [`${n.kind === "todo" ? "TODO" : n.kind.toUpperCase()}${n.by ? `(${n.by})` : ""}${n.done ? " [x]" : n.tag ? ` [${n.tag}]` : ""}: ${n.text}`.trimEnd(), ...(n.kind === "edit" ? [...(n.quote ? [`- ${n.quote}`] : []), `+ ${n.now ?? ""}`] : n.quote ? [`| ${n.quote}`] : []), ...n.replies.map((r) => `> ${r.by ? `${r.by}: ` : ""}${r.text}`)].join("\n  ").replaceAll("--", "- -");
    const i = out.findLastIndex((x) => x.at >= 0 && x.at <= n.from);
    out.splice(i + 1, 0, { at: n.from, t: `<!-- ${say} -->` });
  }
  const bib = o.keys ? cited(s, d) : null;
  if (bib) head.push("bibliography: refs.bib");
  if (abstract.length) head.push("abstract: |", ...abstract.join("\n\n").split("\n").map((l) => (l ? `  ${l}` : "")));
  let body = "";
  for (const [i, x] of out.entries()) body += (i ? (x.tight && !out[i - 1].t.includes("\n\n") ? "\n" : "\n\n") : "") + x.t;
  const feet = notes.map((n, i) => `[^${i + 1}]: ${fold(n).replace(/\n/g, "\n    ")}`).join("\n\n");
  return { text: `${head.length ? `---\n${head.join("\n")}\n---\n\n` : ""}${body}${feet ? `\n\n${feet}` : ""}\n`, pics, bib, lost };
}
const fileOf = (t: string) => t.normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "figure";
const link = (p: string) => (/[\s()]/.test(p) ? `<${p}>` : p);
function pathFor(stem: string, ext: string, have: Pic[]): string { const base = stem.replace(new RegExp(`${ext.replace(".", "\\.")}$`, "i"), ""); let p = base + ext; for (let i = 2; have.some((x) => x.path === p); i++) p = `${base}-${i}${ext}`; return p; }

/** The entries the paper cites. A reference written in the paper itself is turned into one as far as it can be read. */
export function cited(s: string, d: Doc): { text: string; n: number } | null {
  const l = d.cited.flatMap((k) => { const b = d.bib.get(k); return b ? [[k, b] as const] : []; });
  if (!l.length) return null;
  // Short names for journals, which entries may use.
  const strings = [...new Set([...s.slice(d.bodyTo).matchAll(/^[ \t]*@string\s*[{(][^\n]*[)}][ \t]*$/gim)].map((m) => m[0].trim()))];
  return { n: l.length, text: [...strings, ...l.map(([k, b]) => (b.entry ? s.slice(b.from, b.to).trim() : fromItem(k, b.label, s.slice(b.bodyFrom, b.to).trim())))].join("\n\n") + "\n" };
}
export function fromItem(key: string, label: string, body: string): string {
  const flat = body.replace(/(?<!\\)%.*/g, "").replace(/\\end\{thebibliography\}[\s\S]*$/, "").replace(/\s+/g, " ").trim(), l = /^(.*?)\s*\((.*?)\)/.exec(label), parts = flat.split(/\s*\\newblock\s*/), named = /\\(?:emph|textit)\{((?:[^{}]|\{[^{}]*\})*)\}|``(.*?),?''|“(.*?),?”/.exec(flat);
  const title = parts.length > 2 ? parts[1].replace(/[.,]$/, "") : named ? named[1] ?? named[2] ?? named[3] : "", year = /\d{4}[a-z]?/.exec(l?.[2] ?? "")?.[0] ?? flat.match(/\b(1[5-9]|20)\d\d\b/g)?.at(-1) ?? "", at = title ? flat.indexOf(title) : -1;
  const who = (at > 0 ? flat.slice(0, at) : "").replace(/\\(emph|textit|newblock)\b\{?|``|“/g, "").replace(/\(?\b\d{4}[a-z]?\)?[.,:]?\s*$/, "").trim().replace(/[,:]$|(?<=\p{L}{2})\.$/u, ""), rest = at < 0 ? "" : flat.slice(at + title.length).replace(/^[}'”.,\s]+/, "").replace(/\\newblock\s*/g, "").replace(new RegExp(`[\\s,(]*${year || "$^"}[).,\\s]*$`), "").replace(/\.$/, "").trim();
  const f: [string, string][] = title ? [["author", people(who) || l?.[1] || ""], ["title", title], ["year", year], ["howpublished", rest]] : [["author", l?.[1] ?? ""], ["year", year], ["note", flat]];
  return `@misc{${key},\n${f.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}},`).join("\n")}\n}`;
}
/** “C. Huygens, A. Writer and B. Other” as BibTeX lists names. “Huygens, C.” is one person. */
function people(t: string): string {
  const x = t.replace(/\s*,?\s*(?:\\&|&|\band\b)\s*/g, " and ").trim(), init = /^(?:\p{Lu}\.[\s~-]*)+$/u;
  return x.split(" and ").flatMap((p) => { const c = p.split(/,\s*/).filter(Boolean); if (c.length < 2) return c; if (init.test(c[1])) { const r: string[] = []; for (let i = 0; i < c.length; i += 2) r.push(c[i + 1] ? `${c[i]}, ${c[i + 1]}` : c[i]); return r; } return c; }).join(" and ");
}
