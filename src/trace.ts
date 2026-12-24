/** Follows one passage back through a paper's versions: each time its words changed, and where it came from. */
import type { Changed, Version } from "./git";
import { STARTS } from "./diff";

export interface Para { from: number; to: number }
/** What a passage said before and after one version. `v` is null for changes not committed yet; `was` is null where it was first written. */
export interface Step { v: Version | null; was: string | null; now: string }
export interface Past { log(path: string): Promise<Version[]>; version(id: string): Promise<Changed[]>; text(rev: string, path: string): Promise<string | null> }

/** The paragraphs of a text. The marks between joined files end one too. */
export function paragraphs(s: string): Para[] {
  const out: Para[] = [], gap = new RegExp(String.raw`[\ue000-\ue003]+|\n[ \t]*(?:\n[ \t]*)+|\n(?=${STARTS})`, "g");
  let at = 0;
  const put = (a: number, b: number) => { while (a < b && /\s/.test(s[a])) a++; while (b > a && /\s/.test(s[b - 1])) b--; if (b > a) out.push({ from: a, to: b }); };
  for (const m of s.matchAll(gap)) { put(at, m.index); at = m.index + m[0].length; }
  put(at, s.length);
  return out;
}
/** The whole paragraphs a selection touches, never crossing from one file into another. */
export function passageAt(s: string, from: number, to: number): Para | null {
  const all = paragraphs(s), hit = all.filter((p) => p.from <= Math.max(to, from) && p.to >= from);
  if (!hit.length) return null;
  const last = hit.filter((p) => !/[\ue000-\ue003]/.test(s.slice(hit[0].from, p.to))).at(-1)!;
  return { from: hit[0].from, to: last.to };
}
const flat = (t: string) => t.replace(/\s+/g, " ").trim();
const bag = (t: string) => { const m = new Map<string, number>(); let n = 0; for (const w of t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) { m.set(w, (m.get(w) ?? 0) + 1); n++; } return { m, n }; };
type Bag = ReturnType<typeof bag>;
/** How alike two passages are, by the words they share: 0 to 1. */
function alike(a: Bag, b: Bag): number {
  if (!a.n || !b.n) return 0;
  let k = 0;
  for (const [w, n] of a.m) k += Math.min(n, b.m.get(w) ?? 0);
  return (2 * k) / (a.n + b.n);
}
const ENOUGH = 0.45;
/** Where a passage was in another version of its text. Null if nothing there is close enough to be the same one. */
export function counterpart(passage: string, other: string): string | null {
  const there = paragraphs(other), said = there.map((p) => other.slice(p.from, p.to)), flats = said.map(flat), used = new Set<number>(), wanted = paragraphs(passage).map((p) => passage.slice(p.from, p.to));
  let bags: Bag[] | null = null;
  for (const w of wanted) {
    const f = flat(w);
    let best = flats.findIndex((t, i) => t === f && !used.has(i));
    if (best < 0) {
      bags ??= said.map(bag);
      const b = bag(w);
      let score = ENOUGH;
      bags.forEach((x, i) => { const s = used.has(i) ? 0 : alike(b, x); if (s > score) { score = s; best = i; } });
    }
    if (best >= 0) used.add(best);
  }
  return used.size ? [...used].sort((a, b) => a - b).map((i) => said[i]).join("\n\n") : null;
}
/** Each time the passage changed, newest first. It is handed out as it is found, since old versions take a moment to read. */
export async function* trace(passage: string, path: string, past: Past): AsyncGenerator<Step> {
  let log = await past.log(path), now = passage;
  if (!log.length) { yield { v: null, was: null, now }; return; }
  const head = await past.text("HEAD", path), kept = head === null ? null : counterpart(now, head);
  if (kept === null || flat(kept) !== flat(now)) yield { v: null, was: kept, now };
  if (kept === null) return;
  now = kept;
  let v: Version | undefined = log[0];
  const seen = new Set<string>();
  while (v && !seen.has(v.id)) {
    seen.add(v.id);
    const here: Version = v, found: { id: string; t: string }[] = [];
    let same: string | null = null;
    for (const id of here.before) {
      const text = await past.text(id, path), t = text === null ? null : counterpart(now, text);
      if (t === null) continue;
      if (flat(t) === flat(now)) { same = id; break; }
      found.push({ id, t });
    }
    if (same) { v = log.find((x) => x.id === same); continue; }
    if (found.length) {
      const b = bag(now), from = found.sort((x, y) => alike(b, bag(y.t)) - alike(b, bag(x.t)))[0];
      yield { v: here, was: from.t, now };
      now = from.t; v = log.find((x) => x.id === from.id);
      continue;
    }
    // It wasn't in this file before. It may have been moved here from another one.
    let moved = false;
    for (const f of (await past.version(here.id)).filter((f) => f.path !== path && f.how !== "A" && /\.tex$/i.test(f.path))) {
      const text = await past.text(`${here.id}^`, f.path), t = text === null ? null : counterpart(now, text);
      if (t === null) continue;
      if (flat(t) !== flat(now)) yield { v: here, was: t, now };
      path = f.path; log = await past.log(path); now = t; moved = true;
      const before: string | undefined = log.find((x) => x.id === here.id)?.before[0];
      v = log.find((x) => x.id === before);
      break;
    }
    if (!moved) { yield { v: here, was: null, now }; return; }
  }
}
