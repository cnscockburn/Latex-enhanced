/** Draws a paper from its blocks, for looking at only: a Markdown file about to become a paper, or the page Word will get. */
import type { Bit, Block } from "./blocks";
import type { Doc } from "./parse";
import { sketchOf } from "./diagrams";
import { readPlot } from "./plot";
import { sketch } from "./sketch";
import { mathSource } from "./print";
import { chart, el, math } from "./render";

export interface DrawOptions { picture(name: string): Node; /** Tracked changes, by where they are. */ edits?: { from: number; to: number; now: string }[]; /** Tints what Word keeps up to date itself. */ fields?: boolean }
const many = (d: Doc) => {
  const formula = (src: string, wide: boolean) => { const r = math(src, wide, d), n = el("span", wide ? "tex-d" : "tex"); if (r.html) n.innerHTML = r.html; else { n.textContent = mathSource(src); n.classList.add("raw"); } return n; };
  return formula;
};
const drawing = (src: string, d: Doc) => { const k = sketchOf(src, d); return sketch(k && k.lost === null ? k.code : null, k?.lost ?? k?.name); };
export function drawBlocks(list: Block[], d: Doc, o: DrawOptions): { b: Block; n: HTMLElement }[] {
  const formula = many(d), notes: Bit[][] = [];
  const bits = (l: Bit[]): Node[] => l.flatMap((b): Node[] => {
    let n: Node;
    if (b.k === "text") {
      // The words of an edit are struck through, with the new ones after them.
      const e = b.from >= 0 && b.t.length === b.to - b.from ? o.edits?.filter((x) => x.from < b.to && x.to > b.from || (x.from === x.to && x.from >= b.from && x.from < b.to)) ?? [] : [], out: Node[] = [];
      let p = b.from;
      for (const x of e) { const a = Math.max(p, x.from), z = Math.min(b.to, x.to); if (a > p) out.push(new Text(b.t.slice(p - b.from, a - b.from))); if (z > a) out.push(el("del", "", b.t.slice(a - b.from, z - b.from))); if (x.to <= b.to && x.now) out.push(new Text(x.to > x.from ? " " : ""), el("ins", "", x.now)); p = Math.max(a, z); }
      out.push(new Text(b.t.slice(e.length ? p - b.from : 0)));
      n = out.length === 1 ? out[0] : el("span", "", ...out);
    } else if (b.k === "math") n = formula(b.src, false);
    else if (b.k === "cite") n = el("span", "d-cite", b.before + b.t + b.after);
    else if (b.k === "ref") n = o.fields ? el("span", "d-field", b.t) : new Text(b.t);
    else if (b.k === "note") { notes.push(b.bits); n = el("sup", "", String(notes.length)); }
    else if (b.k === "br") n = el("br"); else n = el("code", "", b.t);
    const f = b.f;
    if (f.tt) n = el("code", "", n); if (f.em) n = el("em", "", n); if (f.bf) n = el("b", "", n); if (f.ul) n = el("u", "", n); if (f.so) n = el("s", "", n); if (f.sup) n = el("sup", "", n); if (f.sub) n = el("sub", "", n); if (f.sc) n = el("span", "t-sc", n);
    if (b.url) n = el("span", "d-cite", n);
    return [n];
  });
  const one = (b: Block): HTMLElement => {
    switch (b.k) {
      case "title": return el("div", "d-title", el("p", "d-name", ...bits(b.title)), ...(b.people.length ? [el("p", "d-by", ...b.people.flatMap((x, i) => [...(i ? [new Text(", ")] : []), ...bits(x)]))] : []), ...b.places.map((x) => el("p", "d-by", ...bits(x))), ...(b.date ? [el("p", "d-by", b.date)] : []));
      case "head": return el("p", `d-h d-h${Math.min(3, Math.max(1, b.level))}`, ...(b.num ? [el("span", "d-num", b.num), " "] : []), ...bits(b.bits));
      case "para": return el("p", `d-p${b.look ? ` is-${b.look}` : ""}`, ...bits(b.bits));
      case "eq": return el("div", "d-eq", formula(b.src, true), ...(b.num ? [el("span", "d-n", `(${b.num})`)] : []));
      case "code": return el("pre", "d-code", b.t);
      case "refs": return el("div", "d-refs", el("p", "d-h d-h1", "References"), ...b.items.map((x) => el("p", "", ...(x.mark ? [`${x.mark} `] : []), ...bits(x.bits))));
      case "figure": case "table": {
        const cap = b.cap && el("p", "d-cap", `${b.k === "figure" ? "Figure" : "Table"} ${b.num}. `, ...bits(b.cap));
        if (b.k === "figure") { const g = b.plot ? readPlot(b.src) : null; return el("div", "d-fig", ...(g ? [chart(g)] : b.plot && !b.pics.length ? [drawing(b.src, d)] : b.pics.length ? b.pics.map((p) => o.picture(p)) : [el("p", "d-by", "Drawn in LaTeX")]), ...(cap ? [cap] : [])); }
        const t = el("table");
        for (const [i, r] of b.rows.entries()) t.append(el("tr", r.rule ? "d-rule" : "", ...r.cells.map((c, j) => { const x = el(r.head ? "th" : "td", "", ...bits(b.cells[i][j])); x.colSpan = c.wide; if (c.tall > 1) x.rowSpan = c.tall; x.style.textAlign = c.al === "r" ? "right" : c.al === "c" ? "center" : "left"; return x; })));
        return el("div", "d-tab", ...(cap ? [cap] : []), t);
      }
    }
  };
  const out = list.map((b) => {
    const n = one(b);
    if (b.item) { n.classList.add("d-item"); n.style.setProperty("--deep", String(b.item.depth)); if (b.item.first) n.prepend(el("span", "d-dot", b.item.ordered ? `${b.item.n}.` : "•")); }
    return { b, n };
  });
  if (notes.length && list.length) { const l = el("div", "d-notes"); for (let i = 0; i < notes.length; i++) l.append(el("p", "", el("sup", "", String(i + 1)), " ", ...bits(notes[i]))); out.push({ b: list.at(-1)!, n: l }); }
  return out;
}
