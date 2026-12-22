/** Choosing what a cross-reference points at, on a small map of the paper: its parts in order, what is in each, and a line from where you are. */
import { Chooser, fits, type Choice } from "./chooser";
import { targets, type Target } from "./elements";
import { picture } from "./images";
import type { Doc } from "./parse";
import { el, math, richText } from "./render";
import { survey, type Thing } from "./survey";

interface Row { t: Target; thing: Thing; level: number; /** The section it is in. */ under: string }
interface Ask { doc(): Doc; text(): string; /** Where the cross-reference is. */ here(): number | null; /** The labels it points at now. */ now(): string[]; done(t: Target): void; foot?: string }
const svg = (tag: string, at: Record<string, string | number>) => { const n = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) n.setAttribute(k, String(at[k])); return n; };
const WIDE = 52;

/** “fig 3” means Figure 3, and “eq” the equations; anything else is looked for in the words. */
export function matching<T>(all: T[], q: string, of: (x: T) => Target): { list: T[]; exact: boolean } {
  const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean), kind = (x: string) => all.some((z) => of(z).kind.toLowerCase().startsWith(x)), hit = all.filter((z) => !!w.length && w.every((x) => of(z).kind.toLowerCase().startsWith(x) || of(z).num.toLowerCase() === x));
  return hit.length && w.some(kind) ? { list: hit, exact: true } : { list: all.filter((z) => { const t = of(z); return fits(q, `${t.kind} ${t.num} ${t.text} ${t.label ?? ""}`); }), exact: false };
}
export function targetList({ doc, text, here, now, done, foot = "" }: Ask): Chooser {
  let all: Row[] | null = null, shown: Row[] = [];
  const gather = () => {
    const d = doc(), s = text(), { things } = survey(s, d, "", []), heads = d.regions.slice(1);
    let under = "";
    return targets(s, d).map((t, i) => {
      if (t.kind === "Section") under = `${t.num}  ${t.text.replace(/\\[a-z]+|[\\{}$]/g, "")}`;
      return { t, thing: things[i], level: t.kind === "Section" ? (heads.filter((r) => r.from <= t.pos).at(-1)?.level ?? 1) : 0, under };
    });
  };
  const seen = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seen.unobserve(e.target); (e.target as HTMLElement).replaceChildren(picture((e.target as HTMLElement).dataset.pic!, null)); } });
  const face = ({ t, thing }: Row): Node[] => {
    const n = thing.uses.length, words = el("span", t.maths ? "c-math" : "c-text"), uses = el("span", `l-uses${!n && /Figure|Table/.test(t.kind) ? " none" : ""}`, n ? `${n}×` : /Figure|Table/.test(t.kind) ? "not yet" : "");
    uses.title = n ? `Mentioned ${n === 1 ? "once" : `${n} times`} so far` : "Not mentioned yet";
    if (t.maths) { const r = math(t.text.replace(/\\\\[\s\S]*(?=\\end)/, ""), false, doc()); if (r.html) words.innerHTML = r.html; else words.textContent = t.label ?? ""; } else words.append(richText(t.text, doc()));
    const pic = t.kind === "Figure" ? /\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]+)\}/.exec(text().slice(t.pos, t.pos + 1500)) : null, thumb = el("span", "l-pic");
    if (pic) { thumb.dataset.pic = pic[1].trim(); seen.observe(thumb); }
    return [el("span", "c-num", t.kind === "Section" ? t.num : `${t.kind} ${t.num}`), words, ...(pic ? [thumb] : []), uses];
  };
  const spot = el("div", "l-here", "You are here");
  spot.setAttribute("role", "presentation");
  let list: HTMLElement | null = null, rows: HTMLElement[] = [], at = 0;
  const art = svg("svg", { class: "l-art", width: WIDE, "aria-hidden": "true" });
  const mid = (n: HTMLElement) => n.offsetTop + n.offsetHeight / 2;
  const draw = () => {
    if (!list || !rows.length || !spot.isConnected) { art.replaceChildren(); return; }
    const H = Math.max(...rows.map((r) => r.offsetTop + r.offsetHeight), spot.offsetTop + spot.offsetHeight), x = WIDE - 10, y = mid(spot);
    art.setAttribute("height", String(H)); art.setAttribute("viewBox", `0 0 ${WIDE} ${H}`);
    const arc = (to: number, cls: string) => { const d = Math.min(WIDE - 14, 10 + Math.abs(to - y) * 0.16) * 1.3; return svg("path", { d: `M${x} ${y}C${x - d} ${y} ${x - d} ${to} ${x} ${to}`, class: cls }); };
    art.replaceChildren(svg("path", { d: `M${x} 6V${H - 6}`, class: "l-line" }), ...rows.map((r, i) => svg("circle", { cx: x, cy: mid(r), r: shown[i].level === 1 ? 4.5 : shown[i].level ? 3 : 2.5, class: `l-dot${i === at ? " on" : ""}` })), svg("circle", { cx: x, cy: y, r: 5.5, class: "l-me" }), ...(rows[at] ? [arc(mid(rows[at]), `l-arc${shown[at].thing.pos > (here() ?? 0) ? "" : " back"}`)] : []));
  };
  const watch = new ResizeObserver(draw);
  return new Chooser({
    label: "Find a section, figure, table or equation", foot, cls: "links",
    items: (q) => {
      all ??= gather();
      shown = matching(all, q, (z) => z.t).list.slice(0, 300);
      return shown.map((z): Choice => ({ cls: z.level ? `l-sec lv${Math.min(3, z.level)}` : "l-item", group: q && !z.level ? z.under || undefined : undefined, name: `${z.t.kind} ${z.t.num}, ${z.t.text}`, on: !!z.t.label && now().includes(z.t.label), run: () => done(z.t), nodes: () => face(z) }));
    },
    first: () => { const h = here(); if (h === null) return 0; const i = shown.findIndex((z) => z.t.pos > h); return Math.max(0, (i < 0 ? shown.length : i) - 1); },
    filled: (l, r) => {
      if (l !== list) { list = l; watch.observe(l); }
      rows = r;
      const h = here(), i = h === null ? -1 : shown.findIndex((z) => z.t.pos > h);
      if (h !== null && r.length) { if (i < 0) l.append(spot); else l.insertBefore(spot, r[i].previousElementSibling?.classList.contains("p-group") ? r[i].previousElementSibling : r[i]); } else spot.remove();
      l.append(art); draw();
    },
    marked: (k) => { at = k; draw(); },
  });
}
