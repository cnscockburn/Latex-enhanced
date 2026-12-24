/**
 * Diagrams as LaTeX draws them. The app runs LaTeX on just the diagrams, a few at a time, and keeps what it drew.
 * It draws by itself only once the person has asked it to for this paper, as opening someone else's shouldn't run anything.
 */
import type { Shot } from "./images";
import { drawPages } from "./images";
import type { Press } from "./pages";
import { sheetOf } from "./diagrams";
import { el } from "./render";
import { readLog } from "./texlog";

export interface Easel { press: Press | null; root: string; engine: string; /** The document setup the diagrams need. */ head: string; may: boolean; /** Remembers that this paper's diagrams may be drawn. */ allow(): void }
export interface Drawing extends Shot { url: string; code: string; /** What LaTeX complained of, though it drew something. */ say: string }
export interface Refusal { say: string; /** What can be done about it. */ act?: "trust" | "get" | "again"; pack?: string }
let easel: () => Easel | null = () => null;
export const setEasel = (f: () => Easel | null) => { easel = f; };
const drawn = new Map<string, Drawing | Refusal>(), latest = new Map<string, Drawing>(), wanted = new Set<string>(), codes = new WeakMap<HTMLElement, { code: string; name: string }>();
const keyOf = (e: Easel, code: string) => `${e.root}\0${e.engine}\0${e.head}\0${code}`;
let timer = 0, busy = false, live = "";
const heard = new Set<() => void>();
/** Calls back after anything is drawn, or can't be. */
export const onDrawn = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const isDrawing = (x: Drawing | Refusal | null): x is Drawing => !!x && "url" in x;

/** What there is for this code now: the drawing, why there isn't one, or null while it waits. */
export function stateOf(code: string): Drawing | Refusal | null { const e = easel(); return e ? drawn.get(keyOf(e, code)) ?? null : null; }
export const waiting = (code: string) => wanted.has(code) || live.includes(`\0${code}\0`);
/** Asks for a drawing, without waiting for it. */
export function want(code: string, soon = 350) {
  const e = easel();
  if (!e?.press?.draw || !e.may || !code.trim() || stateOf(code) || waiting(code)) return;
  wanted.add(code); clearTimeout(timer); timer = window.setTimeout(() => void work(), soon);
}
async function work() {
  if (busy || !wanted.size) return;
  const e = easel(), list = [...wanted].slice(0, 24);
  if (!e?.press?.draw) { wanted.clear(); return; }
  busy = true; live = `\0${list.join("\0")}\0`; for (const c of list) wanted.delete(c);
  try { await run(e, list, false); } finally { busy = false; live = ""; repaint(); if (wanted.size) timer = window.setTimeout(() => void work(), 60); }
}
async function run(e: Easel, list: string[], get: boolean): Promise<void> {
  const settle = (code: string, x: Drawing | Refusal) => { if (drawn.size > 300) drawn.clear(); drawn.set(keyOf(e, code), x); if (isDrawing(x)) latest.set(code, x); };
  const all = (x: Refusal) => list.forEach((c) => settle(c, x));
  let r: { log: string; pdf: Uint8Array<ArrayBuffer> | null };
  const { source, lines } = sheetOf(e.head, list);
  try { r = await e.press!.draw!(e.root, e.engine, source, get); } catch (x) {
    const t = (x as Error).message;
    all(t === "NEEDS_TRUST" ? { say: "This paper uses LuaLaTeX, which can run code from the paper.", act: "trust" } : t === "NO_LATEX" ? { say: "Drawing needs LaTeX. Install MiKTeX, then open the paper again." } : { say: t, act: "again" });
    return;
  }
  const file = /le-[0-9a-f]{16}\.tex/.exec(r.log)?.[0] ?? "", bad = readLog(r.log, [file]).filter((p) => p.kind === "stop" || p.kind === "need"), need = bad.find((p) => p.kind === "need");
  const pages = r.pdf ? await drawPages(r.pdf).catch(() => []) : [];
  if (pages.length !== list.length) {
    // One that LaTeX gave up on takes the rest with it, so each is tried alone.
    if (list.length > 1 && !need) { for (const c of list) await run(e, [c], get); return; }
    all(need ? { say: need.say, act: need.pack ? "get" : undefined, pack: need.pack } : { say: bad.at(0)?.say ?? "LaTeX couldn’t draw this.", act: "again" });
    return;
  }
  pages.forEach((p, i) => {
    const mine = bad.filter((x) => x.line !== undefined && x.line >= lines[i] && x.line < (lines[i + 1] ?? Infinity))[0];
    settle(list[i], { ...p, code: list[i], say: mine ? `Line ${mine.line! - lines[i] + 1}: ${mine.say}` : "" });
  });
}
/** Draws one now, as the person has asked for something that needs it. */
export async function drawNow(code: string): Promise<Drawing | null> {
  const e = easel();
  if (!e?.press?.draw) return null;
  allow();
  want(code, 0);
  while (waiting(code)) await new Promise((r) => setTimeout(r, 80));
  const x = stateOf(code);
  return isDrawing(x) ? x : null;
}
export function allow() { const e = easel(); if (e && !e.may) { e.allow(); repaint(); } }
/** Tries again what couldn't be drawn, downloading a missing package if the person has said to. */
export async function retry(code: string, act: Refusal["act"]) {
  const e = easel();
  if (!e?.press?.draw || busy) return;
  if (act === "trust" && !(await e.press.trust())) return;
  for (const [k, x] of drawn) if (!isDrawing(x)) drawn.delete(k);
  if (act !== "get") { want(code, 0); repaint(); return; }
  busy = true; live = `\0${code}\0`; repaint();
  try { await run(e, [code], true); } finally { busy = false; live = ""; repaint(); if (wanted.size) void work(); }
}

const act = (t: string, f: () => void) => { const b = el("button", "act", t); b.type = "button"; b.onclick = (e) => { e.stopPropagation(); f(); }; return b; };
/** A diagram on the page. It fills in, or changes, as LaTeX draws. */
export function sketch(code: string | null, name = ""): HTMLElement {
  const n = el("div", "sk");
  if (code === null) { n.append(el("div", "holder", `There is no diagram called ${name}.`)); return n; }
  codes.set(n, { code, name });
  paint(n);
  return n;
}
function paint(n: HTMLElement) {
  const c = codes.get(n), e = easel();
  if (!c) return;
  want(c.code);
  const x = stateOf(c.code), old = isDrawing(x) ? x : latest.get(c.code), title = c.name ? `Diagram: ${c.name}` : "A drawing in LaTeX";
  if (old) {
    if (n.dataset.url !== old.url) {
      const i = el("img"); i.src = old.url; i.alt = c.name ? `Diagram, ${c.name}` : "Diagram"; i.style.width = `${(old.w * 1.55).toFixed(0)}px`; i.style.aspectRatio = `${old.w} / ${old.h}`;
      n.replaceChildren(i); n.dataset.url = old.url;
    }
    return;
  }
  delete n.dataset.url;
  const say = !e?.press?.draw ? ["Drawn with LaTeX in the Windows app."] : !e.may ? [act("Draw the diagrams", allow)] : x && !isDrawing(x) ? [x.say, " ", ...(x.act ? [act({ trust: "Trust this folder…", get: `Install ${x.pack ?? "it"}`, again: "Try again" }[x.act], () => void retry(c.code, x.act))] : [])] : ["Drawing…"];
  n.replaceChildren(el("div", "holder", el("span", "sk-t", title), el("span", "sk-s", ...say)), el("code", "sk-c", c.code.replace(/^\\begin\{tikzpicture\}\s*/, "").slice(0, 220)));
}
function repaint() { for (const n of document.querySelectorAll<HTMLElement>(".sk")) paint(n); for (const f of heard) f(); }
export const redraw = repaint;
