/** The Windows app's own files and git. In a browser none of this is used. */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import type { Place } from "./file";
import type { Made, Press } from "./pages";
import { ELSEWHERE, type Shelf } from "./spare";
import type { Changed, Clash, Git, Milestone, Status, Version } from "./git";

export const inApp = isTauri();
/** Commands fail with a plain sentence, not an Error. */
const ask = <T>(cmd: string, args?: Record<string, unknown>) => invoke<T>(cmd, args).catch((e) => { throw new Error(String(e)); });
const bytes = (b: ArrayBuffer) => { const u = new Uint8Array(b); return u.length ? u.slice(1) : null; };
const send = <T>(cmd: string, dir: string, path: string, b: Uint8Array<ArrayBuffer>) => invoke<T>(cmd, b, { headers: { "x-dir": encodeURIComponent(dir), "x-path": encodeURIComponent(path) } }).catch((e) => { throw new Error(String(e)); });

const versions = (dir: string): Git => ({
  status: () => ask<Status | null>("git_status", { dir }), log: () => ask<Version[]>("git_log", { dir }), version: (rev) => ask<Changed[]>("git_version", { dir, rev }),
  past: (path) => ask<Version[]>("git_past", { dir, path }), between: (from, to) => ask<Changed[]>("git_between", { dir, from, to }),
  milestones: () => ask<Milestone[]>("git_milestones", { dir }), mark: (rev, name) => ask("git_mark", { dir, rev, name }), unmark: (key) => ask("git_unmark", { dir, key }),
  blob: async (rev, path) => bytes(await ask<ArrayBuffer>("git_blob", { dir, rev, path })),
  commit: (paths, message) => ask("git_commit", { dir, paths, message }), init: () => ask("git_init", { dir }), identity: (name, email) => ask("git_identity", { dir, name, email }), setRemote: (url) => ask("git_remote", { dir, url }),
  fetch: (alone = false) => ask("git_fetch", { dir, alone }), merge: () => ask<Clash | null>("git_merge", { dir }), join: (c, choices) => ask("git_join", { dir, ours: c.ours, theirs: c.theirs, choices }), push: () => ask("git_push", { dir }), trust: () => ask<boolean>("trust", { dir }),
});
let heard: (t: string) => void = () => {};
if (inApp) void listen<string>("press", (e) => heard(e.payload));
const latex = (dir: string): Press => ({
  make: (root, engine, get) => ask<Made>("tex_make", { dir, root, engine, get }), trust: () => ask<boolean>("trust", { dir }), stop: () => void ask("tex_stop").catch(() => {}),
  async draw(root, engine, source, get) {
    const b = new Uint8Array(await ask<ArrayBuffer>("tex_draw", { dir, root, engine, get, source })), n = new DataView(b.buffer, b.byteOffset).getUint32(0, true);
    return { log: new TextDecoder().decode(b.subarray(4, 4 + n)), pdf: b.length > 4 + n ? b.slice(4 + n) : null };
  },
  read: async (root, what) => bytes(await ask<ArrayBuffer>("tex_read", { dir, root, what })), save: (root, name) => ask<string | null>("tex_save", { dir, root, name }), on: (f) => { heard = f; },
});
export const saveZip = (name: string, b: Uint8Array<ArrayBuffer>) => invoke<string | null>("save_zip", b, { headers: { "x-name": encodeURIComponent(name) } }).catch((e) => { throw new Error(String(e)); });
export const saveWord = (name: string, b: Uint8Array<ArrayBuffer>) => invoke<string | null>("save_word", b, { headers: { "x-name": encodeURIComponent(name) } }).catch((e) => { throw new Error(String(e)); });
export interface SavedMd { path: string; clash: string[] }
/** Asks where, then saves the first file there and the others beside it. If any are there already with something else in them, it saves nothing and names them. */
export const saveMarkdown = async (files: [string, Uint8Array<ArrayBuffer>][]) => invoke<SavedMd | null>("save_markdown", new Uint8Array(await new Blob(files.map(([, b]) => b)).arrayBuffer()), { headers: { "x-files": encodeURIComponent(JSON.stringify(files.map(([n, b]) => [n, b.length]))) } }).catch((e) => { throw new Error(String(e)); });
export const replaceBeside = () => ask<string>("replace_beside");
/** A copy of what a Word file said when it was sent. */
export const keepSent = (id: string, t: string) => invoke<void>("sent_put", new TextEncoder().encode(t), { headers: { "x-id": id } }).catch((e) => { throw new Error(String(e)); });
export const getSent = async (id: string) => { const b = new Uint8Array(await ask<ArrayBuffer>("sent_get", { id })); return b.length ? new TextDecoder().decode(b) : null; };
/** Copies of work that isn't saved yet, in the app's own folder. */
export const appShelf = (dir: string, root: string): Shelf => ({
  get: async () => { const b = new Uint8Array(await ask<ArrayBuffer>("spare_get", { dir, root })); return b.length ? new TextDecoder().decode(b) : null; },
  put: async (t) => { if (!(await send<boolean>("spare_put", dir, root, new TextEncoder().encode(t)))) throw new Error(ELSEWHERE); }, drop: () => ask("spare_drop", { dir, root }),
});
/** Opens something just saved, or shows it in its folder. */
export const openSaved = (path: string, show = false) => ask<void>("open_saved", { path, show });
export function onDisk(dir: string): Place {
  /** When each file was last read or written here, and what was in it. */
  const seen = new Map<string, { t: number | null; b: Uint8Array }>(), get = async (path: string) => bytes(await ask<ArrayBuffer>("read", { dir, path })), stamp = (path: string) => ask<number | null>("stamp", { dir, path }), list = (...kinds: string[]) => ask<string[]>("list", { dir, kinds });
  return {
    name: dir.split(/[\\/]/).filter(Boolean).pop() ?? dir, path: dir, git: versions(dir), press: latex(dir), stamp,
    // Noted before reading, so a change made meanwhile is noticed.
    async read(path) { const t = await stamp(path), b = await get(path); if (b) seen.set(path, { t, b }); return b; },
    async write(path, b) { seen.set(path, { t: await send<number | null>("write", dir, path, b), b }); },
    async stale(path) {
      const t = await stamp(path), was = seen.get(path);
      if (t === null || !was || t === was.t) return false;
      // Git and sync programs rewrite files without changing them. That is no reason to interrupt.
      const b = await get(path);
      if (!b || b.length !== was.b.length || b.some((x, i) => x !== was.b[i])) return true;
      seen.set(path, { t, b }); return false;
    },
    tex: async () => (await list("tex")).filter((p) => !p.includes("/")), sources: () => list("tex"), pictures: () => list("pdf", "png", "jpg", "jpeg"), bibs: () => list("bib"),
    async add(path, b) { const ok = await send<boolean>("add", dir, path, b); if (ok) seen.set(path, { t: await stamp(path), b }); return ok; },
    remove: (path) => ask("remove", { dir, path }),
  };
}
type Chosen = { dir: string; root: string } | null;
const at = (c: Chosen) => c && { root: c.root, place: onDisk(c.dir) };
export const chooseFolder = async () => { const d = await ask<string | null>("choose_folder"); return d ? onDisk(d) : null; };
/** The folder new papers go in, if one has been chosen, and the dialog that chooses it. */
export const paperHome = () => ask<string | null>("new_home"), choosePaperHome = () => ask<string | null>("choose_home");
export const makeFolder = async (name: string) => onDisk(await ask<string>("new_folder", { name }));
export const chooseFile = async () => at(await ask<Chosen>("choose_file"));
export const saveAs = async (b: Uint8Array, name: string, title: string) => at(await ask<Chosen>("save_as", { name, title, text: [...b] }));
export const asked = async () => at(await ask<Chosen>("asked"));
export const recentPapers = async () => (await ask<{ dir: string; root: string; when: number }[]>("recents")).map((r) => ({ ...r, place: onDisk(r.dir) }));
export const rememberPaper = (dir: string, root: string) => ask<void>("remember", { dir, root });
export const dress = (title: string, dark: boolean) => { if (inApp) void ask("dressed", { title, dark }).catch(() => {}); };
/** Runs before the window closes. It stays open if `may` says no. */
export const beforeClose = (may: () => Promise<boolean>) => { if (inApp) void getCurrentWindow().onCloseRequested(async (e) => { if (!(await may())) e.preventDefault(); }); };
