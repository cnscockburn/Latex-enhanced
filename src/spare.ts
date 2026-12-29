/**
 * Work that isn't saved yet, kept as a copy every few seconds in case the app or the computer stops.
 * The copy is in the app's own folder. The paper's files only ever change when you save.
 */
import type { Passage } from "./diff";
import type { Doc } from "./parse";
import { el } from "./render";
import { changesIn, drawPassage, headed } from "./passage";

/** One file as it was on disk when the copy was made, and as you had left it. */
export interface Left { path: string; was: string | null; now: string }
export interface Copy { v: 1; when: number; files: Left[] }
/** Somewhere to keep copies: the app's folder, or the browser's own storage. */
export interface Shelf { get(): Promise<string | null>; put(t: string): Promise<unknown>; drop(): Promise<unknown> }

export function readCopy(t: string | null): Copy | null {
  try {
    const c = JSON.parse(t ?? "null") as Copy | null, words = (x: unknown) => typeof x === "string";
    return c?.v === 1 && Array.isArray(c.files) && typeof c.when === "number" && c.files.every((f) => words(f.path) && words(f.now) && (f.was === null || words(f.was))) ? c : null;
  } catch { return null; }
}
export interface Differs extends Left { /** Someone, or another program, changed the file after the copy was made. */ moved: boolean; list: Passage[] }
/** What the copy has that the disk doesn't. */
export async function differs(c: Copy, disk: (p: string) => Promise<string | null>): Promise<Differs[]> {
  const out: Differs[] = [];
  for (const f of c.files) { const d = await disk(f.path); if (d !== f.now) out.push({ ...f, moved: d !== f.was, list: changesIn(f.path, d ?? "", f.now) }); }
  return out;
}

const EVERY = 3000;
export class Keeper {
  private shelf: Shelf | null = null; private timer = 0; private line: Promise<unknown> = Promise.resolve(); private kept = false; private failed = false;
  constructor(private left: () => Left[], private trouble: (e: Error) => void) {}
  /** A different paper is open. Its own copy is left alone until something changes. */
  use(s: Shelf) { clearTimeout(this.timer); this.timer = 0; this.shelf = s; this.kept = false; this.failed = false; }
  get(): Promise<string | null> { return this.shelf?.get() ?? Promise.resolve(null); }
  /** Something changed. The copy is made within a few seconds, however long you go on typing. */
  touch() { this.timer ||= window.setTimeout(() => { this.timer = 0; this.now(); }, EVERY); }
  now() {
    const s = this.shelf, files = s ? this.left() : [];
    if (!s || !files.length) return;
    this.kept = true;
    this.next(() => s.put(JSON.stringify({ v: 1, when: Date.now(), files } satisfies Copy)));
  }
  /** Saved, or let go on purpose. */
  drop(): Promise<unknown> { clearTimeout(this.timer); this.timer = 0; const s = this.shelf; if (s && this.kept) { this.kept = false; this.next(() => s.drop()); } return this.line; }
  /** A copy from last time counts as ours once it has been dealt with. */
  own() { this.kept = true; }
  // One at a time and in order, so an old copy never lands on top of a newer one. Trouble is mentioned once.
  private next(f: () => Promise<unknown>) { this.line = this.line.then(f).catch((e: Error) => { if (!this.failed) { this.failed = true; this.trouble(e); } }); }
}

/** Shows what was left, and asks. There is no way past it without choosing, because the answer decides what happens to the copy. */
export function offer(files: Differs[], when: string, doc: Doc): Promise<boolean> {
  const box = el("dialog", "ask left"), h = el("h2", "", "Recover unsaved work?"), n = files.reduce((k, f) => k + f.list.length, 0), moved = files.filter((f) => f.moved).map((f) => f.path);
  h.id = "left-t"; box.setAttribute("aria-labelledby", h.id);
  const button = (cls: string, t: string) => { const b = el("button", cls, t); b.type = "button"; return b; };
  const yes = button("act r-go", "Recover"), no = button("act", "Discard");
  const list = el("div", "left-list", ...files.map((f) => el("section", "", ...(files.length > 1 ? [el("h3", "", f.path)] : []), ...((over) => f.list.slice(0, 60).map((p) => { const d = drawPassage(p, f.path, f.now, doc); return el("div", `v-p${d.code ? " code" : ""}`, ...over(d)); }))(headed()), ...(f.list.length > 60 ? [el("p", "quiet", `And ${f.list.length - 60} more.`)] : []), ...(f.list.length ? [] : [el("p", "quiet", "Only spacing differs.")]))));
  list.tabIndex = 0; list.setAttribute("role", "region"); list.setAttribute("aria-label", "Unsaved changes");
  box.append(h, el("p", "", `The editor closed before ${n === 1 ? "this change was" : `these ${n > 1 ? `${n} ` : ""}changes were`} saved. This copy was saved ${when}.`),
    ...(moved.length ? [el("p", "left-warn", `${moved.join(" and ")} ${moved.length > 1 ? "have" : "has"} changed on disk since then. If you recover your work and save, it will replace that version.`)] : []),
    list, el("p", "quiet", "Your files won’t change until you save, and you can undo."), el("div", "ask-do", yes, no));
  document.body.append(box);
  return new Promise((done) => {
    const end = (x: boolean) => { box.remove(); done(x); };
    // The browser lets a second Esc through whatever the page says, so that opens it again.
    box.addEventListener("cancel", (e) => e.preventDefault()); box.onkeydown = (e) => { if (e.key === "Escape") e.preventDefault(); };
    box.onclose = () => { if (box.isConnected) box.showModal(); };
    yes.onclick = () => end(true); no.onclick = () => end(false);
    box.showModal(); yes.focus();
  });
}

export const ELSEWHERE = "this paper is open in another window";
/** For the browser version. A second tab with the same paper leaves the first one's copy alone. */
const held = new Map<string, Shelf>();
/** One for each paper, kept, so that opening the same paper again doesn't find its own lock in the way. */
export function browserShelf(id: string): Shelf { const s = held.get(id) ?? shelfFor(id); held.set(id, s); return s; }
function shelfFor(id: string): Shelf {
  const key = `unsaved:${id}`;
  const mine = new Promise<boolean>((r) => { if (!navigator.locks) { r(true); return; } void navigator.locks.request(key, { ifAvailable: true }, (l) => { r(!!l); return l ? new Promise(() => {}) : undefined; }); });
  return {
    get: async () => ((await mine) ? localStorage.getItem(key) : null),
    put: async (t) => { if (!(await mine)) throw new Error(ELSEWHERE); try { localStorage.setItem(key, t); } catch { throw new Error("the browser’s storage is full"); } },
    drop: async () => { if (await mine) localStorage.removeItem(key); },
  };
}
