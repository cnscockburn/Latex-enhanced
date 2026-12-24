/** Turns pieces of LaTeX into DOM. Text is always added as text nodes, never as HTML. */
import temml from "temml";
import { closeBrace, expand, parse, type Doc, type Obj } from "./parse";
import { type Entry, reference } from "./bib";
import { checkAll, checking, cleanDoi, resultFor, stopChecking } from "./crossref";
import { captionSpan } from "./elements";
import { decode } from "./bibtext";
import { picture } from "./images";
import { marks, readPlot, type Plot } from "./plot";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
}

const cache = new Map<string, { html?: string; error?: string }>();
let macroSrc: string | null = null, macros: object = {};

function useMacros(src: string) {
  if (src === macroSrc) return;
  macroSrc = src;
  cache.clear();
  macros = {};
  const define = (line: string) => { macros = { ...macros, ...(temml as unknown as { definePreamble(s: string, o: object): object }).definePreamble(line, { macros: { ...macros } }) }; };
  for (const raw of src.split(/\n(?=[ \t]*\\)/)) {
    const line = raw.replace(/\\ensuremath\b\s*/g, "").replace(/\\(provide|re)newcommand|\\DeclareRobustCommand/, "\\newcommand");
    // One macro the renderer cannot read should not disable the others.
    try { define(line); } catch { try { define(line.replace("\\newcommand", "\\renewcommand")); } catch { /* shown as written */ } }
  }
}

export function mathSource(src: string): string {
  return src
    .replace(/(?<!\\)%.*\n?/g, "")
    .replace(/\\ensuremath\b\s*/g, "").replace(/\\label\{[^}]*\}|\\(nonumber|notag)\b/g, "")
    .replace(/^\s*(\$\$?|\\\[|\\\()|(\$\$?|\\\]|\\\))\s*$/g, "")
    .replace(/\\(begin|end)\{(equation|displaymath|math|multline)\*?\}/g, "")
    .replace(/\\(begin|end)\{(align|eqnarray|flalign)\*?\}/g, "\\$1{aligned}")
    .replace(/\\(begin|end)\{alignat\*?\}(\{\d+\})?/g, "\\$1{aligned}")
    .replace(/\\(begin|end)\{gather\*?\}/g, "\\$1{gathered}")
    .trim();
}

export function math(src: string, display: boolean, d: Pick<Doc, "macros">): { html?: string; error?: string } {
  useMacros(d.macros);
  const key = (display ? "D" : "I") + src;
  let r = cache.get(key);
  if (!r) {
    try { r = { html: temml.renderToString(mathSource(src), { displayMode: display, throwOnError: true, macros: { ...macros }, trust: false } as object) }; }
    catch (e) { r = { error: String((e as Error).message).replace(/^.*?ParseError:\s*/, "").replace(/\s*at position \d+[\s\S]*$/, "") }; }
    if (cache.size > 5000) cache.clear();
    cache.set(key, r);
  }
  return r;
}

function mathNode(src: string, display: boolean, d: Doc): HTMLElement {
  const r = math(src, display, d);
  const n = el("span", display ? "tex-d" : "tex");
  if (r.html) n.innerHTML = r.html; else { n.textContent = src; n.classList.add("raw"); }
  return n;
}

/** Chromium reserves too much room after a root sign; this closes the gap. */
export function tightenRoots(n: ParentNode) {
  for (const r of n.querySelectorAll<HTMLElement>("msqrt")) {
    const last = r.lastElementChild;
    r.style.marginRight = "";
    const extra = last ? r.getBoundingClientRect().right - last.getBoundingClientRect().right : 0;
    if (extra > 1.5) r.style.marginRight = `${1 - extra}px`;
  }
}

/** How a citation prints: the linked part, and any brackets around it. */
export function citeText(keys: string[], src: string, d: Doc): { text: string; before: string; after: string; missing: boolean } {
  const m = /^\\([a-zA-Z]+)\*?((?:\[[^\]]*\])*)/.exec(src), cmd = (m?.[1] ?? "").toLowerCase(), opts = [...(m?.[2] ?? "").matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].replaceAll("~", " "));
  const post = opts.at(-1) ?? "", pre = opts.length > 1 ? opts[0] : "";
  let missing = false;
  const who = keys.map((k) => { const b = d.bib.get(k); if (!b) missing = true; const l = b && /^(.*?)\((.*?)\)/.exec(b.label); return { k: k || "?", label: b?.label, name: b?.entry && d.numeric ? "" : l?.[1].trim(), year: l?.[2] }; });
  if (cmd === "citeauthor" || cmd === "citeyear" || cmd === "citeyearpar") {
    const t = who.map((w) => (cmd === "citeauthor" ? w.name : w.year) || w.label || w.k).join("; ");
    return { text: t, before: "", after: "", missing };
  }
  const after = post ? `, ${post}` : "";
  if (d.numeric) return { text: who.map((w, i) => `[${w.label ?? w.k}${i === who.length - 1 ? after : ""}]`).join(", "), before: pre ? `${pre} ` : "", after: "", missing };
  if (/^(citet|textcite)/.test(cmd) || (cmd === "cite" && d.textual)) return { text: who.map((w) => (w.name ? `${w.name} (${w.year}${after})` : w.label ?? w.k)).join("; "), before: "", after: "", missing };
  return { text: who.map((w) => (w.name ? `${w.name} ${w.year}` : w.label ?? w.k)).join("; "), before: `(${pre ? `${pre} ` : ""}`, after: `${after})`, missing };
}

export function refText(o: Pick<Obj, "keys">, cmd: string, d: Doc): { text: string; missing: boolean } {
  const n = o.keys?.map((k) => d.labels.get(k)) ?? [];
  const t = n.map((x, i) => x ?? o.keys![i]).join(", ") || "?", name = d.names.get(o.keys?.[0] ?? "") ?? "", many = n.length > 1 ? "s" : "";
  const text = cmd.startsWith("\\eqref") ? `(${t})` : /^\\([cC]|auto)ref/.test(cmd) && name ? `${cmd.startsWith("\\cref") ? name.toLowerCase() : name}${many} ${t}` : t;
  return { text, missing: !n.length || n.some((x) => x === undefined) };
}

let depth = 0;
/** One of the paper's own macros: maths if it needs to be, otherwise its text. */
export function macroNode(src: string, d: Doc): Node {
  const body = expand(src.replace(/\{\}$/, ""), d);
  if (body === null || depth > 5) return el("span", "code", src);
  if (/\\ensuremath/.test(body) || /^\s*\\(mathrm|mathbf|mathcal|mathbb|mathit|operatorname)\b/.test(body)) return mathNode(body, false, d);
  depth++;
  try { return richText(body, d); } finally { depth--; }
}

/** Formatted text for captions, cells, notes and references. */
export function richText(src: string, outer: Doc): DocumentFragment {
  const d = parse(src, undefined, outer), items = [
    ...d.objs.map((o) => ({ from: o.from, to: o.to, make: (): Node | null => {
      const s = src.slice(o.from, o.to);
      if (o.kind === "math" || o.kind === "display") return mathNode(s, false, outer);
      if (o.kind === "cite") { const c = citeText(o.keys!, s, outer); return document.createTextNode(c.before + c.text + c.after); }
      if (o.kind === "macro") return macroNode(s, outer);
      if (o.kind === "note") return null;
      if (o.kind === "ref") return document.createTextNode(refText(o, s, outer).text);
      return document.createTextNode(s);
    } })),
    ...d.wraps.map((w) => ({ from: w.from, to: w.to, make: (): Node => { const n = el("span", `t-${w.style}`); build(w.open, w.close, n); return n; } })),
    ...d.hides.map((h) => ({ from: h.from, to: h.to, make: (): Node | null => (h.text === "↵" ? el("br") : h.text ? document.createTextNode(h.text) : null) })),
    ...d.comments.map((c) => ({ from: c.from, to: c.to, make: () => null })),
  ].sort((a, b) => a.from - b.from || b.to - a.to);
  function build(from: number, to: number, into: Node) {
    let p = from;
    for (const it of items) {
      if (it.from < p || it.to > to) continue;
      into.appendChild(document.createTextNode(src.slice(p, it.from).replace(/\s+/g, " ")));
      const n = it.make();
      if (n) into.appendChild(n);
      p = it.to;
    }
    into.appendChild(document.createTextNode(src.slice(p, to).replace(/\s+/g, " ")));
  }
  const f = document.createDocumentFragment();
  build(0, src.length, f);
  return f;
}

function caption(src: string): string | null {
  const c = captionSpan(src);
  return c && src.slice(c.from, c.to).replace(/\\label\{[^}]*\}/g, "");
}

function split(src: string, sep: "&" | "\\\\"): string[] {
  const out: string[] = [];
  let depth = 0, a = 0;
  for (let i = 0; i < src.length; i++) {
    if (!depth && src.startsWith(sep, i)) { out.push(src.slice(a, i)); i += sep.length - 1; a = i + 1; }
    else if (src[i] === "\\") i++;
    else if (src[i] === "{") depth++;
    else if (src[i] === "}") depth--;
  }
  out.push(src.slice(a));
  return out;
}

function tableNode(src: string, d: Doc): HTMLElement | null {
  const m = /\\begin\{(tabular[*x]?|longtable)\}/.exec(src);
  if (!m) return null;
  const e = src.indexOf(`\\end{${m[1]}}`, m.index);
  let i = m.index + m[0].length;
  if (src[i] === "[") i = closeBrace(src, i, src.length, "[", "]");
  if (/[*x]$/.test(m[1])) i = closeBrace(src, i);
  const b = closeBrace(src, i);
  if (e < 0 || b < 0 || b > e) return null;
  const cols = src.slice(i + 1, b - 1).replace(/\*\{(\d+)\}\{([^{}]*)\}/g, (_, n, c) => c.repeat(Number(n))).replace(/S(\[[^\]]*\])?/g, "r").replace(/[@!><]\{[^}]*\}/g, "").replace(/[pmb]\{[^}]*\}|X/g, "l").replace(/[^lcr]/g, "");
  const inner = src.slice(b, e).replace(/(?<!\\)%.*\n/g, "");
  const table = el("table"), body = el("tbody");
  let head: HTMLElement | null = null, rows = 0;
  for (const raw of split(inner, "\\\\")) {
    const rule = /\\(midrule|hline)\b/.test(raw);
    if (rule && rows && !head) { head = el("thead"); head.append(...body.childNodes); for (const c of head.querySelectorAll("td")) { const th = el("th", "", ...c.childNodes); th.scope = "col"; th.style.textAlign = c.style.textAlign; th.colSpan = c.colSpan; c.replaceWith(th); } }
    const text = raw.replace(/^\s*\[[^\]]*\]/, "").replace(/\\(toprule|midrule|bottomrule|hline|addlinespace)\b(\[[^\]]*\])?|\\label\{[^}]*\}|\\(cmidrule|cline)(\([^)]*\))?\{[^}]*\}/g, "");
    if (!text.trim()) continue;
    const tr = el("tr");
    let c = 0;
    for (const cell of split(text, "&")) {
      const mr = /^\s*\\multirow(?:\[[^\]]*\])?\{[^}]*\}(?:\[[^\]]*\])?\{[^}]*\}(?=\{)/.exec(cell), mc = /^\s*\\multicolumn\{(\d+)\}\{([^}]*)\}(?=\{)/.exec(cell), td = el("td");
      if (mc) { td.colSpan = Number(mc[1]); td.append(richText(cell.slice(mc[0].length).trim().slice(1, -1), d)); }
      else td.append(richText(mr ? cell.slice(mr[0].length).trim().slice(1, -1) : /^\s*[-+][\d.]+\s*$/.test(cell) ? cell.trim().replace("-", "−") : cell.trim(), d));
      const al = mc ? mc[2].replace(/[^lcr]/g, "") : cols[c];
      td.style.textAlign = al === "r" ? "right" : al === "c" ? "center" : "left";
      c += td.colSpan;
      tr.append(td);
    }
    body.append(tr);
    rows++;
  }
  if (head) table.append(head);
  table.append(body);
  return rows ? el("div", "table-scroll", table) : null;
}

const NS = "http://www.w3.org/2000/svg";
function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  if (text !== undefined) n.textContent = text;
  return n;
}

let clip = 0;
const words = (s: string) => decode(s, "text").text;
export function chart(p: Plot): SVGElement {
  const L = 48, R = 474, T = 26, B = 226, id = `clip${clip++}`;
  const along = (v: number, lo: number, hi: number, log: boolean) => (log ? (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo)) : (v - lo) / (hi - lo));
  const X = (x: number) => L + along(x, p.xmin, p.xmax, p.set.x.log) * (R - L), Y = (y: number) => B - along(y, p.ymin, p.ymax, p.set.y.log) * (B - T);
  const power = (t: number) => { const e = Math.log10(t); return Number.isInteger(e) && Math.abs(e) > 3 ? `10${String(e).replace(/./g, (c) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".indexOf(c)])}` : String(t); };
  const shown = p.series.filter((s) => !s.hidden);
  const root = svg("svg", { viewBox: `0 ${p.ylabel ? -14 : 0} 600 ${(p.xlabel ? 280 : 262) + (p.ylabel ? 14 : 0)}`, role: "img", "aria-label": `Line chart${shown.length ? ` of ${shown.map((s) => s.name || "a series").join(" and ")}` : ""}, x from ${p.xmin} to ${p.xmax}` });
  const cp = svg("clipPath", { id });
  cp.append(svg("rect", { x: L, y: T - 3, width: R - L + 3, height: B - T + 6 }));
  root.append(cp);
  const yt = marks(p.ymin, p.ymax, p.set.y), dp = Math.max(0, ...yt.map((t) => (String(t).split(".")[1] ?? "").length));
  for (const t of yt) {
    if (p.grid) root.append(svg("line", { x1: L, x2: R, y1: Y(t), y2: Y(t), class: "c-grid" }));
    root.append(svg("text", { x: L - 10, y: Y(t) + 5, "text-anchor": "end", class: "c-tick" }, p.set.y.log ? power(t) : t.toFixed(Math.min(dp, 4)).replace("-", "−")));
  }
  root.append(svg("line", { x1: L, x2: R, y1: B, y2: B, class: "c-axis" }));
  for (const t of marks(p.xmin, p.xmax, p.set.x)) root.append(svg("text", { x: X(t), y: B + 24, "text-anchor": "middle", class: "c-tick" }, p.set.x.log ? power(t) : String(t).replace("-", "−")));
  if (p.xlabel) root.append(svg("text", { x: (L + R) / 2, y: B + 48, "text-anchor": "middle", class: "c-tick" }, words(p.xlabel)));
  if (p.ylabel) root.append(svg("text", { x: 0, y: 4, class: "c-tick" }, words(p.ylabel)));
  const ends: { y: number; name: string; k: number }[] = [];
  shown.forEach((s) => {
    const k = p.series.indexOf(s);
    if (s.marks) for (const [x, y] of s.points) root.append(svg("circle", { cx: X(x).toFixed(1), cy: Y(y).toFixed(1), r: 4, class: `c-mark c${Math.min(k, 3)}`, "clip-path": `url(#${id})` }));
    else root.append(svg("polyline", { points: s.points.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" "), class: `c-line c${Math.min(k, 3)}${s.dashed ? " dash" : ""}`, "clip-path": `url(#${id})` }));
    const inside = s.points.filter(([x, y]) => x <= p.xmax && y <= p.ymax && y >= p.ymin), next = s.points.find(([x]) => x >= p.xmax);
    const last = inside.at(-1);
    if (last && s.name) ends.push({ y: Math.min(B, Math.max(T, Y(next && next[1] <= p.ymax ? (next[1] + last[1]) / 2 : last[1]))), name: words(s.name), k });
  });
  ends.sort((a, b) => a.y - b.y).forEach((e, i) => { if (i) e.y = Math.max(e.y, ends[i - 1].y + 19); root.append(svg("text", { x: R + 10, y: e.y + 5, class: `c-name c${Math.min(e.k, 3)}` }, e.name)); });
  return root;
}

function floatNode(o: Obj, src: string, d: Doc): HTMLElement {
  const cap = caption(src), name = o.kind === "figure" ? "Figure" : "Table";
  const c = cap === null ? null : el("div", "caption", el("em", "", `${name} ${o.num}.`), " ", richText(cap.trim(), d));
  let inner: Node | null = null;
  if (o.kind === "table") inner = tableNode(src, d);
  else {
    const p = readPlot(src);
    if (p) inner = chart(p);
    else {
      const imgs = [...src.replace(/(?<!\\)%.*/g, "").matchAll(/\\includegraphics\*?(?:\[([^\]]*)\])?\{([^}]*)\}/g)];
      inner = imgs.length ? el("div", "pics", ...imgs.map((m) => {
        const w = /width\s*=\s*([\d.]*)\s*\\(?:text|column|line)width/.exec(m[1] ?? "");
        return picture(m[2].trim(), w && w[1] ? Math.min(1, Number(w[1])) : imgs.length > 1 ? 0.98 / Math.min(imgs.length, 2) : null);
      })) : el("div", "holder", "Drawn in LaTeX. It will appear in the PDF.");
    }
  }
  const n = el("div", `float ${o.kind}`);
  if (o.kind === "table") n.append(...(c ? [c] : []), inner ?? el("div", "holder", "This table will appear in the PDF."));
  else n.append(inner!, ...(c ? [c] : []));
  return n;
}

const NAMES: Record<Obj["kind"], string> = { math: "Inline maths", display: "Equation", cite: "Citation", ref: "Cross-reference", figure: "Figure", table: "Table", title: "Title", preamble: "Document setup", refs: "References", note: "Footnote", macro: "Macro" };
/** How an element is read aloud. Maths is given as it is written, since that is how its author knows it. */
export function spoken(o: Obj, src: string): string {
  if (o.kind !== "math" && o.kind !== "display") return objName(o);
  const t = src.replace(/(?<!\\)%[^\n]*/g, "").replace(/\\label\{[^}]*\}/g, "").replace(/^\s*(?:\$\$?|\\[([]|\\begin\{[a-z]+\*?\})|(?:\$\$?|\\[)\]]|\\end\{[a-z]+\*?\})\s*$/g, "").replace(/\s+/g, " ").trim();
  return t ? `${objName(o)}: ${t.length > 400 ? `${t.slice(0, 400)}…` : t}` : objName(o);
}
export const objName = (o: Obj) => NAMES[o.kind] + (o.num && o.kind !== "title" ? ` ${o.num}` : "");

/** Author names, and affiliations, from the many ways templates write them. Thanks notes stay in the source. */
function byline(src: string): { people: string[]; places: string[] } {
  let s = src.replace(/(?<!\\)%.*\n?\s*/g, "");
  const places: string[] = [], people: string[] = [];
  const pull = (re: RegExp, into: string[] | null) => { for (let m = re.exec(s); m; m = re.exec(s)) { const a = m.index + m[0].length, b = closeBrace(s, a); if (b < 0) break; into?.push(s.slice(a + 1, b - 1).replace(/\\\\/g, ", ").trim()); s = s.slice(0, m.index) + s.slice(b); } };
  pull(/\\(thanks|footnote|IEEEmembership|orcid|orcidlink|email)\s*(?=\{)/, null);
  pull(/\\IEEEauthorblockA\s*(?=\{)/, places);
  pull(/\\(affil|affiliation|institute)\s*(?:\[[^\]]*\])?(?=\{)/, places);
  pull(/\\IEEEauthorblockN\s*(?=\{)/, people);
  if (!people.length) for (const p of s.split(/\\(?:and|And|AND)\b/)) { const [name, ...rest] = p.split("\\\\").map((x) => x.trim()); if (name) people.push(name); const r = rest.filter(Boolean).join(", "); if (r) places.push(r); }
  return { people: people.filter(Boolean), places: places.filter(Boolean) };
}

const good = new Map<number, string>();
/** Draws one object. `uid` identifies the equation being edited, so it can keep its last good form. */
export function drawObj(o: Obj, src: string, d: Doc, field: (f: string) => string | null, uid: number | null): HTMLElement {
  const n = el(o.block ? "div" : "span", `o o-${o.kind}${o.block ? " blk" : ""}`);
  switch (o.kind) {
    case "math": case "display": {
      const r = math(src, o.kind === "display", d);
      const box = el("span", o.kind === "display" ? "tex-d" : "tex");
      if (r.html) { box.innerHTML = r.html; if (uid !== null) { good.clear(); good.set(uid, r.html); } }
      else if (uid !== null && good.has(uid)) { box.innerHTML = good.get(uid)!; box.classList.add("stale"); }
      else { box.textContent = src; box.classList.add("raw"); }
      n.append(box);
      if (o.num) n.append(el("span", "eqno", `(${o.num})`));
      break;
    }
    case "cite": { const c = citeText(o.keys!, src, d); n.append(c.before, el("span", `link${c.missing ? " missing" : ""}`, c.text), c.after); break; }
    case "macro": n.append(macroNode(src, d)); break;
    case "ref": { const r = refText(o, src, d); n.append(el("span", `link${r.missing ? " missing" : ""}`, r.text)); break; }
    case "note": n.append(el("sup", "", o.num ?? "")); break;
    case "figure": case "table": n.append(floatNode(o, src, d)); break;
    case "preamble": n.append(el("span", "", "Document setup")); break;
    case "title": {
      const h = el("div", "title");
      h.setAttribute("role", "heading"); h.setAttribute("aria-level", "1");
      // Line breaks in a title are for the printed page; here it wraps to fit.
      const t = (field("title") ?? "Untitled").replace(/\s*\\\\(\[[^\]]*\])?\s*/g, " ");
      if (t.length > 60) h.classList.add("long");
      h.append(richText(t, d));
      n.append(h);
      const { people, places } = byline(field("author") ?? ""), from = field("affiliation"), date = field("date")?.trim();
      const line = [...people, ...(date && date !== "\\today" ? [date] : [])];
      if (line.length) { const b = el("div", "byline"); line.forEach((x, i) => b.append(...(i ? [", "] : []), richText(x, d))); n.append(b); }
      if (from?.trim()) places.push(...from.split(/\\\\(?:\[[^\]]*\])?/).map((x) => x.trim()).filter(Boolean));
      if (places.length) { const b = el("div", "places"); places.forEach((x, i) => b.append(...(i ? ["; "] : []), richText(x, d))); n.append(b); }
      break;
    }
    case "refs": {
      n.append(el("div", "refs-top", el("span", "refs-h", "References"), el("button", "act refs-add", "Add reference"), el("button", "act refs-check"), el("span", "refs-sum")));
      if (!/^\\begin/.test(src)) {
        d.cited.forEach((key, i) => {
          const b = d.bib.get(key);
          if (!b?.entry) return;
          const e = el("div", `ref-entry${d.numeric ? " numbered" : ""}`, ...(d.numeric ? [el("span", "ref-n", `[${i + 1}]`)] : []), el("span", "ref-t", richText(reference(b.entry), d), el("span", "ref-d", el("span", "doi"), el("span", "s"))));
          e.dataset.key = key;
          n.append(e);
        });
        if (!d.cited.length) n.append(el("div", "holder", "References you cite will be listed here."));
        const rest = [...d.bib].filter(([k, b]) => b.entry && !d.cited.includes(k));
        if (rest.length) {
          const b = el("button", "act refs-more"), box = el("div", "refs-rest", ...rest.map(([key, x]) => { const e = el("div", "ref-entry", el("span", "ref-t", richText(reference(x.entry!), d))); e.dataset.key = key; return e; }));
          const show = () => { box.hidden = !spare; b.setAttribute("aria-expanded", String(spare)); b.textContent = `${spare ? "Hide" : "Show"} ${rest.length} uncited, not printed`; };
          b.type = "button"; b.onclick = () => { spare = !spare; show(); }; show();
          n.append(b, box);
        }
      } else for (const [key, b] of d.bib) { if (b.from < o.from || b.to > o.to) continue; const e = el("div", "ref-entry", richText(src.slice(b.bodyFrom - o.from, b.to - o.from).trim(), d)); e.dataset.key = key; n.append(e); }
      paintRefs(n, d);
      break;
    }
  }
  // A button's insides are never read out, so anything with words in it is a group.
  n.setAttribute("role", ["refs", "table", "figure", "title"].includes(o.kind) ? "group" : "button");
  n.setAttribute("aria-label", o.kind === "cite" || o.kind === "ref" ? `${NAMES[o.kind]} ${n.textContent}` : spoken(o, src));
  return n;
}

/** One reference's standing with Crossref, in a few words. */
export function statusOf(e: Entry): { text: string; cls: string } {
  const r = resultFor(e);
  switch (r.state) {
    case "checked": return r.differs.length ? { text: `${r.differs.map((x) => (({ number: "issue", author: "authors", journaltitle: "journal" }) as Record<string, string>)[x.field] ?? x.field).join(", ")} differ${r.differs.length === 1 && r.differs[0].field !== "author" && r.differs[0].field !== "pages" ? "s" : ""}`.replace(/^./, (c) => c.toUpperCase()), cls: "bad" } : { text: "✓ Checked", cls: "good" };
    case "wrong": return { text: "DOI is for another work", cls: "bad" };
    case "unregistered": return { text: "DOI doesn’t exist", cls: "bad" };
    case "found": return { text: "DOI found", cls: "bad" };
    case "nomatch": return { text: "Not on Crossref", cls: "" };
    case "elsewhere": return { text: "Not held by Crossref", cls: "" };
    case "nodoi": return { text: "No DOI", cls: "" };
    case "busy": return { text: "Checking…", cls: "" };
    case "failed": return { text: "Couldn’t check", cls: "" };
    default: return { text: "", cls: "" };
  }
}
/** What the reference list's own buttons do. */
export const refDesk: { add(from: HTMLElement): void } = { add: () => {} };
let spare = false;
/** Writes the latest results into a drawn reference list. */
export function paintRefs(n: ParentNode, d: Doc) {
  const list = d.cited.flatMap((k) => d.bib.get(k)?.entry ?? []), b = n.querySelector<HTMLButtonElement>(".refs-check");
  if (!b) return;
  for (const row of n.querySelectorAll<HTMLElement>(".ref-entry")) {
    const e = d.bib.get(row.dataset.key!)?.entry, at = row.querySelector(".ref-d");
    if (!e || !at) continue;
    const t = statusOf(e), s = at.querySelector(".s")!;
    at.querySelector(".doi")!.textContent = cleanDoi(e.fields.doi);
    if (s.textContent !== t.text) s.textContent = t.text;
    s.className = `s ${t.cls}`;
  }
  const add = n.querySelector<HTMLButtonElement>(".refs-add")!;
  add.type = "button"; add.onclick = () => refDesk.add(add);
  b.type = "button"; b.hidden = !list.length;
  b.textContent = checking() ? "Stop" : "Check DOIs with Crossref";
  b.onclick = () => (checking() ? stopChecking() : void checkAll(list));
  const all = list.map((e) => resultFor(e)), n1 = (f: (r: (typeof all)[number]) => boolean) => all.filter(f).length;
  const good = n1((r) => r.state === "checked" && !r.differs.length), look = n1((r) => (r.state === "checked" && !!r.differs.length) || r.state === "wrong" || r.state === "unregistered" || r.state === "found"), none = n1((r) => r.state === "nodoi" || r.state === "nomatch"), left = n1((r) => ["unchecked", "nodoi", "busy", "failed"].includes(r.state));
  n.querySelector(".refs-sum")!.textContent = checking() ? `${list.length - left} of ${list.length}` : good + look ? `${good} match, ${look} to check${none ? `, ${none} without a DOI` : ""}` : "";
}
