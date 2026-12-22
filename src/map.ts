/**
 * The paper's files, drawn as the one paper they make.
 *
 * The strip is the whole paper to scale, cut where each file begins. The lines
 * beside it join a \ref to the place it points at, in another file.
 */
import type { Doc } from "./parse";
import { el, richText } from "./render";

export interface Sheet {
  path: string; kind: "tex" | "bib" | "setup" | "missing"; depth: number; at: number;
  title: string; num: string; region: number; inside: { num: string; title: string }[];
  words: number; figures: number; tables: number; works: number;
  /** The stretches of the text that are this file's own. */
  own: { from: number; to: number }[];
}
export interface Thread { from: number; to: number; a: number; b: number }
export interface Atlas { sheets: Sheet[]; threads: Thread[]; cites: { at: number; sheet: number }[] }

export const wordCount = (s: string) => (s.replace(/(?<!\\)%.*/g, "").replace(/\$[^$]*\$/g, " x ").replace(/\\(begin|end|label|ref|eqref|cref|Cref|autoref|cite\w*|input|include|includegraphics|vspace|hspace)\*?\s*(\[[^\]]*\])?\s*\{[^}]*\}/g, " ").replace(/\\[a-zA-Z]+\*?|[{}\ue000-\ue003]/g, " ").match(/[\p{L}\p{N}][\p{L}\p{N}'’.-]*/gu) ?? []).length;

export function survey(text: string, d: Doc, root: string, missing: string[]): Atlas {
  const files = [{ path: root, from: d.bodyFrom, open: d.bodyFrom, close: d.bodyTo, to: d.bodyTo }, ...[...d.files].sort((a, b) => a.from - b.from)];
  const sheets = files.map((f, i): Sheet => {
    const inner = files.filter((g, k) => k !== i && g.from >= f.open && g.to <= f.close), kids = inner.filter((g) => !inner.some((h) => h !== g && h.from <= g.from && g.to <= h.to));
    const own: Sheet["own"] = [];
    let p = f.open;
    for (const k of kids) { own.push({ from: p, to: k.from }); p = k.to; }
    own.push({ from: p, to: f.close });
    const mine = (x: number) => own.some((o) => o.from <= x && x < o.to), heads = d.regions.map((r, n) => ({ r, n })).filter(({ r, n }) => n > 0 && mine(r.from));
    const top = i && heads.length ? heads[0] : null, body = own.map((o) => text.slice(o.from, o.to)).join(" ");
    return {
      path: f.path, kind: "tex", at: f.open, own, depth: files.filter((g, k) => k !== i && k > 0 && g.open <= f.from && f.to <= g.close).length,
      title: top?.r.title ?? "", num: top?.r.mark ?? "", region: top?.n ?? 0, inside: heads.filter((h) => h !== top && h.r.level <= (top?.r.level ?? 0) + 1).map((h) => ({ num: h.r.mark, title: h.r.title })),
      words: wordCount(body), figures: d.objs.filter((o) => o.kind === "figure" && mine(o.from)).length, tables: d.objs.filter((o) => o.kind === "table" && mine(o.from)).length, works: 0,
    };
  });
  const sheetAt = (x: number) => sheets.findIndex((s) => s.own.some((o) => o.from <= x && x < o.to));
  const labels = new Map<string, number>();
  for (const m of text.slice(d.bodyFrom, d.bodyTo).matchAll(/(?<!\\)%.*|\\label\s*\{([^}]+)\}|\blabel\s*=\s*\{?([^,}\]]+)/g)) { const k = m[1] ?? m[2]; if (k && !labels.has(k)) labels.set(k, d.bodyFrom + m.index); }
  const threads: Thread[] = [], cites: Atlas["cites"] = [];
  for (const m of text.slice(d.bodyFrom, d.bodyTo).matchAll(/(?<!\\)%.*|\\(?:(eqref|ref|[cC]ref|autoref|pageref|nameref|vref)|([a-zA-Z]*cite[a-zA-Z]*))\*?\s*(?:\[[^\]]*\]\s*)*\{([^}]+)\}/g)) {
    if (!m[3]) continue;
    const from = d.bodyFrom + m.index, a = sheetAt(from);
    if (a < 0) continue;
    for (const k of m[3].split(",").map((x) => x.trim())) {
      if (m[2]) { if (d.bib.has(k)) cites.push({ at: from, sheet: a }); continue; }
      const to = labels.get(k), b = to === undefined ? -1 : sheetAt(to);
      if (b >= 0 && b !== a) threads.push({ from, to: to!, a, b });
    }
  }
  const blank = { depth: 0, title: "", num: "", region: 0, inside: [], words: 0, figures: 0, tables: 0, works: 0, own: [] };
  for (const t of d.tails) {
    const bib = /\.bib$/i.test(t.path);
    sheets.push({ ...blank, path: t.path, at: t.open, kind: bib ? "bib" : "setup", title: bib ? "References" : "Document setup", works: bib ? [...d.bib.values()].filter((b) => t.open <= b.from && b.to <= t.close).length : 0 });
  }
  for (const path of missing) sheets.push({ ...blank, path, at: -1, kind: "missing", title: "Not found" });
  return { sheets, threads, cites };
}

const s = <K extends keyof SVGElementTagNameMap>(tag: K, at: Record<string, string | number>) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) n.setAttribute(k, String(at[k])); return n; };
const some = (n: number, one: string, many = `${one}s`) => (n ? `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}` : "");

export interface Scene { doc: Doc; text: string; root: string; name: string; missing: string[]; edited: Set<string>; now: string; go(x: Sheet): void; actions: { name: string; hint?: string; run(): void }[] }
export class PaperMap {
  private box = el("dialog", "map");
  private scene: Scene | null = null;
  constructor(private back: () => void) {
    document.body.append(this.box);
    this.box.setAttribute("aria-label", "The files in this paper");
    this.box.addEventListener("cancel", () => setTimeout(this.back));
    this.box.onkeydown = (e) => {
      const rows = [...this.box.querySelectorAll<HTMLElement>(".leaf")], i = rows.indexOf(document.activeElement as HTMLElement), to = e.key === "ArrowDown" ? i + 1 : e.key === "ArrowUp" ? i - 1 : -1;
      if (i >= 0 && rows[to]) { e.preventDefault(); rows[to].focus(); }
    };
    let last = innerWidth + innerHeight;
    addEventListener("resize", () => { if (this.box.open && last !== innerWidth + innerHeight && this.scene) { last = innerWidth + innerHeight; this.draw(this.scene); } });
  }
  show(x: Scene) {
    if (this.box.open) return;
    this.scene = x;
    this.box.showModal();
    this.draw(x);
    const now = this.box.querySelector<HTMLElement>(".leaf[aria-current]") ?? this.box.querySelector<HTMLElement>(".leaf");
    now?.focus({ preventScroll: true }); now?.scrollIntoView({ block: "nearest" });
  }
  private close(then?: () => void) { this.box.close(); this.back(); then?.(); }

  private draw({ doc, text, root, name, missing, edited, now, go, actions }: Scene) {
    const { sheets, threads, cites } = survey(text, doc, root, missing), body = sheets.filter((x) => x.kind === "tex"), narrow = innerWidth < 760;
    const W = narrow ? 74 : Math.min(250, innerWidth * 0.2), STRIP = narrow ? 10 : 16, least = 56;
    const len = (x: Sheet) => x.own.reduce((n, o) => n + o.to - o.from, 0), total = body.reduce((n, x) => n + len(x), 0) || 1;
    // To scale, but never too thin to read, and in one window when it fits.
    const room = Math.max(420, innerHeight - 275 - (sheets.length - body.length) * least), free = Math.max(120, room - body.length * least);
    const tall = sheets.map((x) => (x.kind === "tex" ? least + (free * len(x)) / total : least)), top: number[] = [];
    tall.reduce((y, h, i) => { top[i] = y; return y + h; }, 0);
    const H = top.at(-1)! + tall.at(-1)!, GAP = 3;
    const y = (sheet: number, at: number) => { const x = sheets[sheet]; let n = 0; for (const o of x.own) { if (at < o.to) { n += Math.max(0, at - o.from); break; } n += o.to - o.from; } return top[sheet] + 4 + (Math.min(1, n / (len(x) || 1)) * (tall[sheet] - GAP - 8)); };
    const right = W + 6, art = s("svg", { width: W + 30, height: H, viewBox: `0 0 ${W + 30} ${H}`, "aria-hidden": "true" });
    const arc = (y1: number, y2: number, cls: string, a: number, b: number) => { const d = Math.min(W - 6, 14 + Math.abs(y2 - y1) * 0.42); return Object.assign(s("path", { d: `M${right - 6} ${y1.toFixed(1)}C${right - 6 - d * 1.3} ${y1.toFixed(1)} ${right - 6 - d * 1.3} ${y2.toFixed(1)} ${right - 6} ${y2.toFixed(1)}`, class: cls, "data-a": a, "data-b": b })); };
    for (const t of threads) art.append(arc(y(t.a, t.from), y(t.b, t.to), "thread", t.a, t.b));
    const bib = sheets.findIndex((x) => x.kind === "bib");
    if (bib >= 0) for (const c of cites) art.append(arc(y(c.sheet, c.at), top[bib] + tall[bib] / 2, "thread cite", c.sheet, bib));
    sheets.forEach((x, i) => {
      art.append(s("rect", { x: right, y: top[i], width: STRIP, height: Math.max(4, tall[i] - GAP), rx: 2, class: `strip ${x.kind}`, "data-i": i }));
      if (x.kind === "tex") {
        const mine = (p: number) => x.own.some((o) => o.from <= p && p < o.to);
        doc.regions.forEach((r, n) => { if (n && n !== x.region && mine(r.from)) art.append(s("path", { d: `M${right} ${y(i, r.from).toFixed(1)}h${r.level > 2 ? STRIP / 2 : STRIP}`, class: "notch" })); });
        for (const o of doc.objs) if ((o.kind === "figure" || o.kind === "table") && mine(o.from)) art.append(s("rect", { x: right + 4, y: (y(i, o.from) - 2).toFixed(1), width: STRIP - 8, height: 5, rx: 1, class: "pip" }));
      }
    });
    const list = el("div", "leaves");
    const foot = el("p", "map-foot"), rest = threads.length ? "Lines join a cross-reference to the file it points at. Point at a file to see its own." : "";
    foot.textContent = rest;
    const light = (i: number | null) => {
      art.classList.toggle("lit", i !== null);
      art.querySelectorAll<SVGElement>(".thread").forEach((p) => p.classList.toggle("on", i !== null && (Number(p.dataset.a) === i || Number(p.dataset.b) === i) && (!p.classList.contains("cite") || Number(p.dataset.b) === i)));
      art.querySelectorAll<SVGElement>(".strip").forEach((p) => p.classList.toggle("on", Number(p.dataset.i) === i));
      list.querySelectorAll(".leaf").forEach((l, k) => l.classList.toggle("tied", i !== null && k !== i && (threads.some((t) => (t.a === i && t.b === k) || (t.b === i && t.a === k)) || (k === bib ? false : i === bib && cites.some((c) => c.sheet === k)))));
      foot.textContent = i === null ? rest : this.links(i, sheets, threads, cites, bib);
    };
    sheets.forEach((x, i) => {
      const facts = x.kind === "bib" ? [some(x.works, "work"), `${doc.cited.filter((k) => doc.bib.get(k)?.entry).length} cited`] : x.kind === "tex" ? [some(x.words, "word"), some(x.figures, "figure"), some(x.tables, "table")] : [];
      const file = el("span", "file", el("span", "path", x.path), ...facts.filter(Boolean).map((f) => el("span", "", f)), ...(edited.has(x.path) ? [el("span", "edited", "Edited")] : []));
      const head = i === 0 ? el("span", "ttl", "Title and abstract") : el("span", "ttl", x.title ? richText(x.title, doc) : x.path.split("/").pop()!);
      const lines = Math.floor((tall[i] - 57) / 23), sub = el("span", "sub");
      if (lines > 0 && x.inside.length) { sub.append(...x.inside.flatMap((q, k) => [...(k ? [el("i", "", " · ")] : []), richText(q.title, doc)])); sub.style.setProperty("-webkit-line-clamp", String(lines)); }
      const b = el("button", `leaf ${x.kind}`, el("span", "n", x.num), el("span", "words", head, file, ...(sub.childNodes.length ? [sub] : [])));
      b.type = "button"; b.style.height = `${tall[i]}px`; b.style.paddingLeft = `${x.depth * 28}px`;
      if (x.kind === "missing") b.setAttribute("aria-disabled", "true"); else b.onclick = () => this.close(() => go(x));
      if (x.path === now) b.setAttribute("aria-current", "location");
      b.onpointerenter = () => light(i); b.onpointerleave = () => light(null);
      b.onfocus = () => { if (b.matches(":focus-visible")) light(i); }; b.onblur = () => light(null);
      list.append(b);
    });
    const esc = el("button", "act", "Close"), run = actions.map((a) => { const b = el("button", "act", a.name); b.type = "button"; if (a.hint) b.title = a.hint; b.onclick = () => this.close(a.run); return b; });
    esc.type = "button"; esc.title = "Esc"; esc.onclick = () => this.close();
    const heading = el("h2", "", name), sum = [some(body.reduce((n, x) => n + x.words, 0), "word"), some(sheets.filter((x) => x.kind !== "missing").length, "file")].filter(Boolean).join(" in ");
    this.box.replaceChildren(el("div", "map-in", el("header", "", el("div", "", heading, el("p", "", sum)), el("div", "map-do", ...run, esc)), el("div", "map-body", art, list), foot));
    this.box.style.setProperty("--art", `${W + 30}px`);
  }
  private links(i: number, sheets: Sheet[], threads: Thread[], cites: Atlas["cites"], bib: number): string {
    const name = (k: number) => (k ? sheets[k].title.replace(/[\\{}$]|\\[a-z]+/g, "").split(":")[0] || sheets[k].path : "the opening");
    const tally = (pick: (t: Thread) => number | null) => { const n = new Map<number, number>(); for (const t of threads) { const k = pick(t); if (k !== null) n.set(k, (n.get(k) ?? 0) + 1); } return [...n].sort((a, b) => a[0] - b[0]).map(([k, c]) => `${name(k)}${c > 1 ? ` (${c})` : ""}`).join(", "); };
    if (i === bib) return `Cited ${cites.length} times across the paper.`;
    const out = tally((t) => (t.a === i ? t.b : null)), into = tally((t) => (t.b === i ? t.a : null)), n = cites.filter((c) => c.sheet === i).length;
    return [out && `Points to ${out}.`, into && `Pointed to by ${into}.`, n && `${n} citation${n === 1 ? "" : "s"}.`].filter(Boolean).join(" ") || "Not linked to the other files by any cross-reference.";
  }
}
