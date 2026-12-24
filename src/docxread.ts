/**
 * Reads a marked-up Word file back: tracked changes, comments, and changes nobody tracked.
 * Each is matched to the words it is about in the paper as it is now. Pure: it says what could change, and changes nothing.
 */
import type { Line } from "./blocks";
import { runs } from "./diff";
import type { Note } from "./notes";
import { regionAt, type Doc, type Span } from "./parse";
import type { Change } from "./plot";
import { THING } from "./seen";
import { inner, kid, kids, readXml, type Node } from "./xml";

export interface Bite { t: string; s: -1 | 0 | 1; by: string; when: string }
export interface Remark { by: string; when: string; text: string; replies: { by: string; text: string }[] }
/** A paragraph of the Word file. A paragraph split in two is still one here, with the break as something added. */
export interface Para { bites: Bite[]; /** Which letters each comment is on, counting every letter in `bites`. */ marks: { id: string; from: number; to: number }[] }
export interface Marked { id: string; paras: Para[]; remarks: Map<string, Remark>; /** Changes of looks only, which are left out. */ looks: number }

const BREAK = "\n\n";
export const WANTED = (n: string) => /^(word\/(document|comments|commentsExtended|footnotes)\.xml|docProps\/custom\.xml)$/.test(n);
export function readWord(parts: Map<string, string>): Marked {
  const main = parts.get("word/document.xml");
  if (!main) throw new Error("This isn’t a Word file. Choose the .docx that was sent back.");
  const out: Marked = { id: /name="LatexEnhanced"[^>]*>\s*<[^>]*lpwstr>([\w-]+)</.exec(parts.get("docProps/custom.xml") ?? "")?.[1] ?? "", paras: [], remarks: new Map(), looks: 0 };
  let held: Para | null = null;
  const open = new Map<string, { p: Para; at: number }>();
  const para = (n: Node, note: boolean) => {
    const p: Para = held ?? { bites: [], marks: [] }, put = (t: string, s: Bite["s"], by: string, when: string) => { const l = p.bites.at(-1); if (l && l.s === s && l.by === by) l.t += t; else if (t) p.bites.push({ t, s, by, when }); }, size = () => p.bites.reduce((k, b) => k + b.t.length, 0);
    let code = 0, says = false, fresh = note;
    const walk = (x: Node, s: Bite["s"], by: string, when: string) => {
      for (const k of kids(x)) {
        const who = () => [k.at["w:author"] ?? "", k.at["w:date"] ?? ""] as const;
        switch (k.name) {
          case "w:ins": case "w:moveTo": walk(k, s < 0 ? -1 : 1, ...who()); break;
          // Added by one person and taken out by another: it was never in the paper.
          case "w:del": case "w:moveFrom": if (s <= 0) walk(k, -1, ...who()); break;
          case "w:pPr": case "w:sectPr": case "w:tblPr": break;
          case "w:rPr": if (kid(k, "w:rPrChange")) out.looks++; break;
          case "w:fldChar": { const t = k.at["w:fldCharType"]; if (t === "begin") { code++; says = false; } else if (t === "separate") says = true; else { code--; says = code > 0; } break; }
          case "w:t": case "w:delText": if (!code || says) { let t = inner(k); if (fresh) { t = t.replace(/^ /, ""); fresh = false; } put(t, s, by, when); } break;
          case "w:tab": put("\u2003", s, by, when); break;
          case "w:br": case "w:cr": if (k.at["w:type"] !== "page") put("\n", s, by, when); break;
          case "w:noBreakHyphen": put("-", s, by, when); break;
          case "w:footnoteReference": case "m:oMath": put(THING, s, by, when); break;
          case "w:commentRangeStart": open.set(k.at["w:id"], { p, at: size() }); break;
          case "w:commentRangeEnd": { const o = open.get(k.at["w:id"]); if (o) { open.delete(k.at["w:id"]); o.p.marks.push({ id: k.at["w:id"], from: o.at, to: o.p === p ? size() : o.p.bites.reduce((q, b) => q + b.t.length, 0) }); } break; }
          case "w:commentReference": if (!p.marks.some((m) => m.id === k.at["w:id"])) { const at = size(); if (!open.has(k.at["w:id"]) && !out.paras.some((q) => q.marks.some((m) => m.id === k.at["w:id"]))) p.marks.push({ id: k.at["w:id"], from: at, to: at }); } break;
          case "mc:AlternateContent": case "w:drawing": case "w:pict": case "w:object": case "w:instrText": case "w:delInstrText": break;
          default: walk(k, s, by, when);
        }
      }
    };
    walk(n, 0, "", "");
    const mark = kid(kid(n, "w:pPr"), "w:rPr"), added = kid(mark, "w:ins");
    if (kid(kid(n, "w:pPr"), "w:pPrChange")) out.looks++;
    if (added && !kid(mark, "w:del")) { put(BREAK, 1, added.at["w:author"] ?? "", added.at["w:date"] ?? ""); held = p; } else { out.paras.push(p); held = null; }
  };
  const find = (n: Node, note: boolean) => { for (const k of kids(n)) if (k.name === "w:p") para(k, note); else if (k.name !== "w:sectPr") find(k, note); if (held && /^w:(tc|body|footnote)$/.test(n.name)) { out.paras.push(held); held = null; } };
  find(readXml(main), false);
  for (const f of kids(kids(readXml(parts.get("word/footnotes.xml") ?? "<a/>"))[0], "w:footnote")) if (!f.at["w:type"]) find(f, true);
  // Replies name the comment they answer by its last paragraph.
  const say = kids(kids(readXml(parts.get("word/comments.xml") ?? "<a/>"))[0], "w:comment"), of = new Map<string, string>(), up = new Map(kids(kids(readXml(parts.get("word/commentsExtended.xml") ?? "<a/>"))[0], "w15:commentEx").map((x) => [x.at["w15:paraId"], x.at["w15:paraIdParent"]]));
  for (const c of say) for (const p of kids(c, "w:p")) if (p.at["w14:paraId"]) of.set(p.at["w14:paraId"], c.at["w:id"]);
  for (const c of say) {
    const ps = kids(c, "w:p"), text = ps.map((p) => { let t = ""; const w = (n: Node) => { for (const k of kids(n)) if (k.name === "w:t") t += inner(k); else if (k.name === "w:tab" || k.name === "w:br") t += " "; else if (k.name !== "w:del") w(k); }; w(p); return t.trim(); }).filter(Boolean).join(" "), last = ps.at(-1)?.at["w14:paraId"], parent = last && up.get(last), to = parent && of.get(parent), on = to && out.remarks.get(to);
    if (on) on.replies.push({ by: c.at["w:author"] ?? "", text }); else out.remarks.set(c.at["w:id"], { by: c.at["w:author"] ?? "", when: c.at["w:date"] ?? "", text, replies: [] });
  }
  return out;
}

/** What was sent, kept so that changes can be told apart from yours. */
export interface Sent { id: string; name: string; when: number; lines: string[] }
interface Base { by: string; when: string; /** Which part of the paper it is in. */ region: number; /** Where it is, for showing it. */ at: Span }
export type Returned = Base & (
  | { kind: "edit"; /** These four are LaTeX, for drawing. */ was: string; now: string; before: string; after: string; changes: Change[]; /** The source under each change, so it can be told if that has been altered since. */ over: string[] }
  | { kind: "comment"; text: string; replies: { by: string; text: string }[]; quote: string; on: Span | null }
  /** Something with no place left in the paper. */
  | { kind: "lost"; was: string; now: string; why: string; then: string; today: string });
export interface Match { items: Returned[]; people: string[]; when: string; looks: number; /** True if what was sent is still known. */ known: boolean; /** Paragraphs that match, out of those in the file. */ hits: number; of: number }

const flat = (t: string) => t.replace(/[\s\u00a0\u2009\u2005\u2003]+/g, " ").trim(), WORDS = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|\s+|[^\p{L}\p{N}\s]/gu;
/** Pairs the paragraphs of two versions: the same ones first, then the most alike between them. */
export function pair(a: string[], b: string[]): (number | null)[] {
  const out: (number | null)[] = a.map(() => null);
  let i = 0, j = 0, from = [0, 0];
  const like = (x: string, y: string) => { const p = x.match(/[\p{L}\p{N}]+/gu) ?? [], q = new Map<string, number>(); for (const w of y.match(/[\p{L}\p{N}]+/gu) ?? []) q.set(w, (q.get(w) ?? 0) + 1); let n = 0; const all = [...q.values()].reduce((s, v) => s + v, 0); for (const w of p) { const k = q.get(w) ?? 0; if (k) { n++; q.set(w, k - 1); } } return p.length + all ? (2 * n) / (p.length + all) : 0; };
  const fill = (a1: number, b1: number) => { let low = from[1]; for (let x = from[0]; x < a1; x++) { let best = .45, at = -1; for (let y = low; y < b1; y++) { const k = like(a[x], b[y]); if (k > best) { best = k; at = y; } } if (at >= 0) { out[x] = at; low = at + 1; } } };
  for (const r of runs(a, b)) {
    if (r.s === 0) { fill(i, j); for (let k = 0; k < r.n; k++) out[i + k] = j + k; i += r.n; j += r.n; from = [i, j]; } else if (r.s < 0) i += r.n; else j += r.n;
  }
  fill(a.length, b.length);
  return out;
}
/** Where each letter of one text is in another, or -1 for letters that have gone. */
function carry(a: string, b: string): number[] {
  const x = a.match(WORDS) ?? [], y = b.match(WORDS) ?? [], same = (w: string) => (/^\s+$/.test(w) ? " " : w), out: number[] = [];
  let i = 0, j = 0, p = 0;
  for (const r of runs(x.map(same), y.map(same))) for (let k = 0; k < r.n; k++) {
    if (r.s < 0) { for (const _ of x[i]) void _; out.push(...Array(x[i].length).fill(-1)); i++; }
    else if (r.s) { p += y[j++].length; }
    else { for (let c = 0; c < x[i].length; c++) out.push(p + Math.min(c, y[j].length - 1)); p += y[j++].length; i++; }
  }
  return out;
}

/** Words typed in Word, as LaTeX. Nothing typed there is a command. */
export const fromWord = (t: string) => t.replace(/[\\{}&%$#_^~]/g, (c) => ({ "\\": "\\textbackslash{}", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}" })[c] ?? `\\${c}`).replace(/\u00a0/g, "~").replace(/[\u2003\n]+/g, (m) => (/\n\n/.test(m) ? BREAK : " "));
/** `mine` is the paper as it would be sent now, a line for each paragraph. */
export function matchWord(s: string, d: Doc, mine: Line[], w: Marked, sent: Sent | null, notes: Note[], write = fromWord): Match {
  const items: Returned[] = [], people = new Map<string, number>(), all = w.paras.filter((p) => flat(p.bites.map((b) => b.t).join(""))), cur = mine.filter((l) => flat(l.text));
  const base = all.map((p) => p.bites.filter((b) => b.s <= 0).map((b) => b.t).join("")), full = base.map((t, i) => (flat(t) ? i : -1)).filter((i) => i >= 0);
  const then = sent?.lines.filter(flat) ?? null, toCur = new Map<number, number>(), toSent = new Map<number, number>();
  if (then) {
    const a = pair(full.map((i) => flat(base[i])), then.map(flat)), b = pair(then.map(flat), cur.map((l) => flat(l.text)));
    full.forEach((i, k) => { const x = a[k]; if (x === null) return; toSent.set(i, x); const y = b[x]; if (y !== null) toCur.set(i, y); });
  } else pair(full.map((i) => flat(base[i])), cur.map((l) => flat(l.text))).forEach((y, k) => { if (y !== null) toCur.set(full[k], y); });
  let when = "";
  const saw = (by: string, at: string) => { if (by) people.set(by, (people.get(by) ?? 0) + 1); if (at > when) when = at; };
  /** The source of some letters of a line, leaving out any commands between them. */
  const spans = (l: Line, a: number, z: number, gone = false): Span[] | null => {
    const out: Span[] = [];
    for (let i = a; i < z; i++) {
      if (l.at[i] < 0) return null;
      // Part of a citation can't be changed on its own.
      if (l.to[i] - l.at[i] !== 1 && ((i === a && l.at[i - 1] === l.at[i] && l.to[i - 1] === l.to[i]) || (i === z - 1 && l.at[i + 1] === l.at[i] && l.to[i + 1] === l.to[i]))) return null;
      const last = out.at(-1); if (last && l.at[i] <= last.to && l.at[i] >= last.from) last.to = Math.max(last.to, l.to[i]); else out.push({ from: l.at[i], to: l.to[i] });
    }
    // With all of its words gone, a command goes too.
    if (gone) for (const q of [...d.wraps].sort((x, y) => x.to - x.from - (y.to - y.from))) if (/^(em|bf|tt|sc|ul|sup|sub|link|plain)$/.test(q.style) && q.close > q.open) {
      const mineIn = out.filter((x) => x.from >= q.open && x.to <= q.close);
      if (mineIn.length && mineIn.reduce((n, x) => n + x.to - x.from, 0) >= q.close - q.open) { for (const x of mineIn) out.splice(out.indexOf(x), 1); out.push({ from: q.from, to: q.to }); out.sort((x, y) => x.from - y.from); for (let i = out.length - 1; i > 0; i--) if (out[i].from <= out[i - 1].to) { out[i - 1].to = Math.max(out[i - 1].to, out[i].to); out.splice(i, 1); } }
    }
    return out;
  };
  const near = (i: number): Span => { for (let k = 0; k < all.length; k++) for (const j of [i - k, i + k]) { const c = toCur.get(j), l = c === undefined ? undefined : cur[c]; const at = l?.at.find((x) => x >= 0); if (l && at !== undefined) return { from: at, to: Math.max(...l.to) }; } return { from: d.bodyFrom, to: d.bodyFrom }; };

  all.forEach((p, i) => {
    const c = toCur.get(i), line = c === undefined ? null : cur[c], old = then && toSent.has(i) ? then[toSent.get(i)!] : null, was = base[i];
    // Letters of the Word file's own starting text, to letters of the paper now.
    const map = !line ? [] : was === line.text ? null : carry(was, line.text), here = (x: number) => (map ? map[x] ?? -1 : x), today = line?.text ?? "";
    const final = p.bites.filter((b) => b.s >= 0).map((b) => b.t).join(""), show = (t: string) => t.replaceAll(THING, "[…]");
    /** Some letters of a paragraph as LaTeX, with its formulas as they are written. */
    const draw = (t: string, a: number, z: number, to: (i: number) => number) => { let out = "", run = ""; for (let i = a; i < z; i++) { if (t[i] !== THING) { run += t[i]; continue; } const k = line ? to(i) : -1, src = k >= 0 && line!.at[k] >= 0 ? s.slice(line!.at[k], line!.to[k]) : ""; out += fromWord(run) + (/^(\$|\\\(|\\ensuremath)/.test(src) ? src : ""); run = ""; } return out + fromWord(run); };
    const lead = (t: string, a: number) => { if (a < 42) return 0; const i = t.indexOf(" ", a - 40); return i >= 0 && i < a ? i + 1 : a; }, tail = (t: string, z: number) => { if (t.length - z < 36) return t.length; const i = t.lastIndexOf(" ", z + 32); return i > z ? i : z; };
    const change = (a: number, z: number, now: string, by: string, at: string) => {
      const t = was.slice(a, z);
      if (t === now || (flat(t) === flat(now) && !now.includes(BREAK) && !/^\s*$/.test(t + now))) return;
      if (!t.trim() && !now.trim() && !now.includes(BREAK)) return;
      // Already in the paper: this one was accepted before.
      const made = flat(was.slice(Math.max(0, a - 16), a) + now + was.slice(z, z + 16));
      if (line && flat(today).includes(made) && !flat(old ?? was).includes(made)) return;
      saw(by, at);
      const lose = (why: string) => { const n = near(i); items.push({ kind: "lost", by, when: at, was: show(t), now: show(now), why, then: show(final), today: show(today), at: n, region: regionAt(d, n.from) }); };
      if (!line) { lose(was.trim() ? "That paragraph isn’t in the paper any more." : "It is a new paragraph with nothing beside it that matches."); return; }
      let from = z > a ? here(a) : a > 0 ? here(a - 1) + 1 : here(0), to = z > a ? here(z - 1) + 1 : from;
      if (z === a && a > 0 && here(a - 1) < 0) from = to = here(a) >= 0 ? here(a) : -1;
      if (!was.length) { from = 0; to = 0; }
      const whole = z === a || Array.from({ length: z - a }, (_, k) => here(a + k)).every((x, k, l) => x >= 0 && (!k || x === l[k - 1] + 1));
      if (from < 0 || !whole) { lose(sent && old !== null && flat(old) !== flat(today) ? "You changed those words after sending the file." : "The words around it are different in the paper."); return; }
      if (now.includes(THING) && !t.includes(THING)) { lose("It adds a formula or a footnote, which has to be written in the paper."); return; }
      let src: Span[] | null;
      if (to > from) src = spans(line, from, to, !now);
      else { const at2 = from > 0 && line.to[from - 1] >= 0 && line.at[from - 1] !== line.at[from] ? line.to[from - 1] : line.at[from] ?? -1, mid = from > 0 && from < line.text.length && line.at[from] === line.at[from - 1] && line.at[from] >= 0; src = at2 < 0 || mid ? null : [{ from: at2, to: at2 }]; }
      if (!src?.length) { lose(to > from && line.at.slice(from, to).some((x) => x < 0) ? "The app writes those words itself, from the document setup." : "It changes part of a citation or a cross-reference."); return; }
      const put = write(now.replaceAll(THING, "")), changes: Change[] = src.map((x, k) => ({ ...x, insert: k ? "" : put }));
      // Taking out words should not leave two spaces, or one before a full stop.
      if (!now) { const f = changes[0], e = changes.at(-1)!; if (s[f.from - 1] === " " && /^[ .,;:!?)\n]/.test(s.slice(e.to, e.to + 1))) f.from--; }
      const same = notes.some((n) => n.kind === "edit" && n.on && n.on.from <= changes[0].from && changes.at(-1)!.to <= n.on.to + 1 && n.now !== null && flat(n.now).includes(flat(put)));
      if (same) return;
      const span = { from: changes[0].from, to: changes.at(-1)!.to };
      items.push({ kind: "edit", by, when: at, was: draw(was, a, z, here), now: put, before: draw(was, lead(was, a), a, here), after: draw(was, z, tail(was, z), here), changes, over: changes.map((x) => s.slice(x.from, x.to)), at: span, region: regionAt(d, span.from) });
    };
    // --- tracked ---
    let x = 0;
    const groups: { a: number; z: number; now: string; by: string; when: string }[] = [];
    let g: (typeof groups)[number] | null = null;
    for (const b of p.bites) {
      if (!b.s) { g = null; x += b.t.length; continue; }
      if (!g || g.by !== b.by) { g = { a: x, z: x, now: "", by: b.by, when: b.when }; groups.push(g); }
      if (b.s < 0) { x += b.t.length; g.z = x; } else g.now += b.t;
      if (b.when > g.when) g.when = b.when;
    }
    // Changes with only a space between them read better as one.
    for (let k = groups.length - 1; k > 0; k--) { const a = groups[k - 1], b = groups[k], gap = was.slice(a.z, b.a); if (a.by === b.by && b.a > a.z && !gap.trim() && a.z > a.a && b.z > b.a) { a.now += gap + b.now; a.z = b.z; groups.splice(k, 1); } }
    for (const q of groups) change(q.a, q.z, q.now, q.by, q.when);
    // --- changed without being tracked ---
    if (old !== null && flat(old) !== flat(was) && line) {
      const k = pieces(old, was);
      // These run against what was sent, so they are followed to the paper from there.
      const go = old === today ? null : carry(old, today);
      for (const q of k) {
        const made = flat(old.slice(Math.max(0, q.a - 16), q.a) + q.now + old.slice(q.z, q.z + 16));
        if (flat(today).includes(made)) continue;
        const at = (n: number) => (go ? go[n] ?? -1 : n), a = q.z > q.a ? at(q.a) : q.a ? at(q.a - 1) + 1 : at(0), z = q.z > q.a ? at(q.z - 1) + 1 : a, lose = (why: string) => { const n = near(i); items.push({ kind: "lost", by: "", when: "", was: show(old.slice(q.a, q.z)), now: show(q.now), why, then: show(final), today: show(today), at: n, region: regionAt(d, n.from) }); };
        const src = a < 0 || z < a || q.now.includes(THING) || (q.z > q.a && z - a !== q.z - q.a) ? null : z > a ? spans(line, a, z, !q.now) : line.at[Math.max(0, a - 1)] >= 0 ? [{ from: a ? line.to[a - 1] : line.at[0], to: a ? line.to[a - 1] : line.at[0] }] : null;
        if (!src?.length) { if (flat(old.slice(q.a, q.z)) || flat(q.now)) lose(flat(old) !== flat(today) ? "You changed those words after sending the file." : "It changes words the app writes itself, or part of a formula or citation."); continue; }
        const put = write(q.now), changes: Change[] = src.map((y, n) => ({ ...y, insert: n ? "" : put }));
        if (notes.some((n) => n.kind === "edit" && n.on && n.on.from <= changes[0].from && changes.at(-1)!.to <= n.on.to + 1 && n.now !== null && flat(n.now).includes(flat(put)))) continue;
        const span = { from: changes[0].from, to: changes.at(-1)!.to };
        items.push({ kind: "edit", by: "", when: "", was: draw(old, q.a, q.z, at), now: put, before: draw(old, lead(old, q.a), q.a, at), after: draw(old, q.z, tail(old, q.z), at), changes, over: changes.map((y) => s.slice(y.from, y.to)), at: span, region: regionAt(d, span.from) });
      }
    }
    // --- comments ---
    for (const m of p.marks) {
      const r = w.remarks.get(m.id);
      if (!r) continue;
      let n = 0, k = 0, a = -1, z = -1, quote = "";
      for (const b of p.bites) for (const ch of b.t) { if (n >= m.from && n < m.to) { if (b.s <= 0) { if (a < 0) a = k; z = k + 1; } if (b.s >= 0) quote += ch; } n += ch.length; if (b.s <= 0) k += ch.length; }
      // One this app sent has its replies run on after it.
      const mine2 = notes.find((q) => q.kind !== "edit" && [q.text || "To do", ...q.replies.map((y) => `${y.by || "Reply"}: ${y.text}`)].map(flat).join(" ") === flat(r.text));
      if (mine2 && !r.replies.length) continue;
      saw(r.by, r.when);
      const from = a < 0 ? -1 : here(a), to = a < 0 ? -1 : here(z - 1) + 1, src = line && from >= 0 && to > from ? spans(line, from, to) : null, on = src?.length ? { from: src[0].from, to: src.at(-1)!.to } : null, at = on ?? near(i);
      const answers = r.replies;
      items.push({ kind: "comment", by: mine2 ? answers[0].by : r.by, when: r.when, text: mine2 ? answers.map((q) => q.text).join(" ") : r.text, replies: mine2 ? [] : r.replies, quote: show(quote).trim(), on, at, region: regionAt(d, at.from) });
    }
  });
  items.sort((a, b) => a.at.from - b.at.from);
  return { items, people: [...people].sort((a, b) => b[1] - a[1]).map(([k]) => k).filter((k) => items.some((i) => i.by === k || (i.kind === "comment" && i.replies.some((x) => x.by === k)))), when, looks: w.looks, known: !!sent, hits: toCur.size, of: full.length };
}
/** What was changed between two texts, in whole words. */
function pieces(a: string, b: string): { a: number; z: number; now: string }[] {
  const x = a.match(WORDS) ?? [], y = b.match(WORDS) ?? [], same = (w: string) => (/^\s+$/.test(w) ? " " : w), out: { a: number; z: number; now: string }[] = [];
  let i = 0, j = 0, p = 0, live = false;
  for (const r of runs(x.map(same), y.map(same))) {
    if (!r.s) { for (let k = 0; k < r.n; k++) p += x[i + k].length; const gap = x.slice(i, i + r.n).join(""); i += r.n; j += r.n; if (/^\s+$/.test(gap) && live) { const l = out.at(-1)!; l.z = p; l.now += gap; } else live = false; continue; }
    if (!live) { out.push({ a: p, z: p, now: "" }); live = true; }
    const l = out.at(-1)!;
    if (r.s < 0) { for (let k = 0; k < r.n; k++) p += x[i + k].length; i += r.n; l.z = p; } else { l.now += y.slice(j, j + r.n).join(""); j += r.n; }
  }
  for (const l of out) { const e = /\s+$/.exec(a.slice(l.a, l.z))?.[0] ?? "", f = /\s+$/.exec(l.now)?.[0] ?? ""; if (e && f && l.now.trim() && a.slice(l.a, l.z).trim()) { l.z -= e.length; l.now = l.now.slice(0, -f.length); } }
  return out;
}
