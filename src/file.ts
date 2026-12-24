/** Opening and saving, keeping everything the editor did not change exactly as it was. */
import { runs } from "./diff";
import type { Git } from "./git";
import type { Press } from "./pages";
import { chooseFile, chooseFolder, choosePaperHome, inApp, makeFolder, paperHome, recentPapers, rememberPaper, saveAs } from "./native";

/** How a file was written, so that saving changes nothing but the words. */
export interface Format { bom: boolean; crlf: boolean; /** Saved in the old Windows encoding, not UTF-8. */ old?: boolean; /** Its lines and how each ended, if they didn’t all end the same way. */ mixed?: { lines: string[]; ends: string[] } }

/** What the old Windows encoding has at 0x80 to 0x9f. The rest is the same as Unicode. */
const HIGH = new Map([...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 32 }, (_, i) => 128 + i))].map((c, i) => [c, 128 + i]));
export function decode(bytes: Uint8Array): { text: string; format: Format } {
  let raw: string, old = false;
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) throw new Error("This file is saved as UTF-16, which LaTeX can’t read. Save it as UTF-8 in another editor, then open it here.");
  try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { if (bytes.subarray(0, 4000).includes(0)) throw new Error("This isn’t a text file, so it can’t be opened here."); raw = new TextDecoder("windows-1252").decode(bytes); old = true; }
  const bom = raw.startsWith("\ufeff"), all = bom ? raw.slice(1) : raw, ends = all.match(/\r\n|\r|\n/g) ?? [], pairs = ends.filter((e) => e === "\r\n").length, crlf = pairs * 2 > ends.length;
  const text = pairs || all.includes("\r") ? all.replace(/\r\n?/g, "\n") : all;
  return { text, format: { bom, crlf, ...(old ? { old } : {}), ...(ends.some((e) => e !== (crlf ? "\r\n" : "\n")) ? { mixed: { lines: text.split("\n"), ends } } : {}) } };
}
export function encode(text: string, f: Format): Uint8Array<ArrayBuffer> {
  const end = f.crlf ? "\r\n" : "\n";
  let out = f.crlf ? text.replaceAll("\n", end) : text;
  if (f.mixed) {
    // A line that is still there ends as it did; a new one ends as most of them do.
    const now = text.split("\n"), ends: string[] = []; let was = 0;
    for (const r of runs(f.mixed.lines, now)) { if (r.s < 0) { was += r.n; continue; } for (let k = 0; k < r.n; k++) ends.push(r.s ? end : f.mixed.ends[was++] ?? end); }
    out = now.map((l, i) => (i < now.length - 1 ? l + ends[i] : l)).join("");
  }
  if (!f.old) return new TextEncoder().encode((f.bom ? "\ufeff" : "") + out);
  return Uint8Array.from([...out], (c) => {
    const n = HIGH.get(c) ?? c.codePointAt(0)!;
    if (n > 255) throw new Error(`This file is saved in an older encoding (Windows-1252), which has no “${c}”. Remove it, or change the file to UTF-8 in another editor.`);
    return n;
  });
}

interface FileHandle { kind: "file"; name: string; getFile(): Promise<File>; createWritable(): Promise<{ write(d: Uint8Array): Promise<void>; close(): Promise<void> }> }
interface DirHandle {
  kind: "directory"; name: string;
  getDirectoryHandle(n: string, o?: { create: boolean }): Promise<DirHandle>; getFileHandle(n: string, o?: { create: boolean }): Promise<FileHandle>;
  resolve(h: FileHandle): Promise<string[] | null>; values(): AsyncIterable<FileHandle | DirHandle>;
  removeEntry(n: string): Promise<void>;
  requestPermission(o: { mode: "readwrite" }): Promise<string>;
}
type Pickers = { showOpenFilePicker?(o: object): Promise<FileHandle[]>; showSaveFilePicker?(o: object): Promise<FileHandle>; showDirectoryPicker?(o: object): Promise<DirHandle> };
const pick = globalThis as unknown as Pickers;
const types = [{ description: "LaTeX", accept: { "text/x-tex": [".tex"] } }], reads = [{ description: "LaTeX and Markdown", accept: { "text/x-tex": [".tex"], "text/markdown": [".md", ".markdown"] } }];
const quiet = async <T>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch (e) { if ((e as Error).name === "AbortError") return null; throw e; } };
const bytesOf = async (f: File) => new Uint8Array(await f.arrayBuffer());
type Bytes = Uint8Array<ArrayBuffer>;

/** Where a paper's files live. `write` is missing when the browser can only read. */
export interface Place {
  name: string;
  read(path: string): Promise<Uint8Array | null>;
  write?(path: string, b: Bytes): Promise<void>;
  /** True if the file has changed on disk since it was last read or written here. */
  stale(path: string): Promise<boolean>;
  /** .tex files at the top of the folder. */
  tex(): Promise<string[]>;
  pictures(): Promise<string[]>;
  /** Every .bib file, in folders too. */
  bibs?(): Promise<string[]>;
  /** Every .tex file, in folders too. */
  sources?(): Promise<string[]>;
  add?(path: string, b: Bytes): Promise<boolean>;
  stamp?(path: string): Promise<number | null>;
  remove?(path: string): Promise<void>;
  dir?: DirHandle;
  /** Where it is on disk, in the Windows app. */
  path?: string;
  git?: Git;
  /** Makes printed pages, in the Windows app. */
  press?: Press;
}
const PICTURE = /\.(pdf|png|jpe?g)$/i, SKIP = /^(\.|node_modules$|build$|dist$|out$|_minted)/i;
export function inFolder(dir: DirHandle): Place {
  const seen = new Map<string, number>();
  const at = async (path: string): Promise<FileHandle | null> => {
    const names = path.split("/"), last = names.pop()!;
    try { let d = dir; for (const n of names) d = await d.getDirectoryHandle(n); return await d.getFileHandle(last); }
    catch (e) { if (["NotFoundError", "TypeMismatchError", "TypeError"].includes((e as Error).name)) return null; throw e; }
  };
  const within = async (kind: RegExp) => {
    const out: string[] = [];
    const walk = async (d: DirHandle, at: string, deep: number) => { for await (const h of d.values()) { if (SKIP.test(h.name) || out.length > 600) continue; if (h.kind === "directory") { if (deep) await walk(h, `${at}${h.name}/`, deep - 1); } else if (kind.test(h.name)) out.push(at + h.name); } };
    await walk(dir, "", 4);
    return out.sort();
  };
  return {
    name: dir.name, dir,
    async read(path) { const f = await (await at(path))?.getFile(); if (!f) return null; seen.set(path, f.lastModified); return bytesOf(f); },
    async write(path, b) { const h = await at(path); if (!h) throw new Error(`${path} is no longer in the folder`); const w = await h.createWritable(); await w.write(b); await w.close(); seen.set(path, (await h.getFile()).lastModified); },
    async stale(path) { const f = await (await at(path))?.getFile(); return !!f && seen.has(path) && f.lastModified !== seen.get(path); },
    async tex() { const out: string[] = []; for await (const h of dir.values()) if (h.kind === "file" && h.name.toLowerCase().endsWith(".tex")) out.push(h.name); return out.sort(); },
    pictures: () => within(PICTURE), bibs: () => within(/\.bib$/i), sources: () => within(/\.tex$/i),
    async stamp(path) { return (await (await at(path))?.getFile())?.lastModified ?? null; },
    async remove(path) { const names = path.split("/"), last = names.pop()!; let d = dir; for (const n of names) d = await d.getDirectoryHandle(n); await d.removeEntry(last); },
    async add(path, b) {
      if (await at(path)) return false;
      const names = path.split("/"), last = names.pop()!;
      let d = dir;
      for (const n of names) d = await d.getDirectoryHandle(n, { create: true });
      const w = await (await d.getFileHandle(last, { create: true })).createWritable();
      await w.write(b); await w.close();
      return true;
    },
  };
}
export async function askFolder(near?: FileHandle | null): Promise<Place | null> {
  if (inApp) return chooseFolder();
  if (pick.showDirectoryPicker) { const d = await quiet(() => pick.showDirectoryPicker!({ mode: "readwrite", ...(near ? { startIn: near } : {}) })); return d && inFolder(d); }
  return new Promise((done) => {
    const i = document.createElement("input");
    i.type = "file"; i.webkitdirectory = true;
    i.onchange = () => {
      const files = new Map([...(i.files ?? [])].map((f) => [f.webkitRelativePath.split("/").slice(1).join("/"), f]));
      const within = (kind: RegExp) => async () => [...files.keys()].filter((p) => kind.test(p) && !p.split("/").some((x) => SKIP.test(x))).sort();
      done({ name: i.files?.[0]?.webkitRelativePath.split("/")[0] ?? "", read: async (p) => { const f = files.get(p); return f ? bytesOf(f) : null; }, stale: async () => false, tex: async () => [...files.keys()].filter((p) => /^[^/]+\.tex$/i.test(p)).sort(), pictures: within(PICTURE), bibs: within(/\.bib$/i), sources: within(/\.tex$/i) });
    };
    i.oncancel = () => done(null);
    i.click();
  });
}

/** Whether a new folder can be made here. */
export const canMake = () => inApp || !!pick.showDirectoryPicker;
let home: DirHandle | null = null;
/** The folder new papers go in, by name, if one has been chosen. */
export const newHome = async () => (inApp ? paperHome() : home?.name ?? null);
/** Asks which folder new papers go in. Null if none was chosen. */
export async function chooseHome(): Promise<string | null> {
  if (inApp) return choosePaperHome();
  const d = await quiet(() => pick.showDirectoryPicker!({ mode: "readwrite" }));
  if (d) home = d;
  return d?.name ?? null;
}
/** Makes a folder for a new paper. It never uses one that already exists: a number is added to the name instead. */
export async function newFolder(name: string): Promise<Place> {
  if (inApp) return makeFolder(name);
  if (!home) throw new Error("Choose a folder to keep the paper in first");
  const had = new Set<string>();
  for await (const h of home.values()) had.add(h.name.toLowerCase());
  let as = name;
  for (let n = 2; had.has(as.toLowerCase()); n++) as = `${name}-${n}`;
  return inFolder(await home.getDirectoryHandle(as, { create: true }));
}

export interface Opened { name: string; bytes: Uint8Array; handle: FileHandle | null; place?: Place }
export async function open(): Promise<Opened | null> {
  if (inApp) { const f = await chooseFile(); return f && { name: f.root, bytes: (await f.place.read(f.root))!, handle: null, place: f.place }; }
  if (pick.showOpenFilePicker) {
    const h = (await quiet(() => pick.showOpenFilePicker!({ types: reads })))?.[0];
    return h ? { name: h.name, bytes: await bytesOf(await h.getFile()), handle: h } : null;
  }
  return new Promise((done) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = ".tex,.md,.markdown";
    i.onchange = async () => { const f = i.files?.[0]; done(f ? { name: f.name, bytes: await bytesOf(f), handle: null } : null); };
    i.oncancel = () => done(null);
    i.click();
  });
}

export function download(bytes: Bytes, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: /\.(tex|bib|md)$/i.test(name) ? "text/plain" : "application/octet-stream" }));
  a.download = name.split("/").pop()!; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
/** Asks for a file to read. Null if none was chosen. */
export const askFile = (accept: string) => new Promise<File | null>((done) => { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.onchange = () => done(i.files?.[0] ?? null); i.oncancel = () => done(null); i.click(); });
/** Saves one file on its own. Returns where it went, or null if the person cancelled. */
export async function save(bytes: Bytes, name: string, handle: FileHandle | null, as = false): Promise<{ name: string; handle: FileHandle | null; place?: Place } | null> {
  if (inApp) { const f = await saveAs(bytes, name, "Save as"); return f && { name: f.root, handle: null, place: f.place }; }
  let h = as ? null : handle;
  if (!h && pick.showSaveFilePicker) { h = await quiet(() => pick.showSaveFilePicker!({ suggestedName: name, types })); if (!h) return null; }
  if (h) { const w = await h.createWritable(); await w.write(bytes); await w.close(); return { name: h.name, handle: h }; }
  download(bytes, name);
  return { name, handle: null };
}

// --- papers opened before, so they can be opened again in one step ---
export interface Recent { id: string; root: string; name: string; when: number; open(): Promise<Place | null> }
interface Kept { id: string; root: string; dir: DirHandle; when: number }
const store = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  try {
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("papers", 1); r.onupgradeneeded = () => r.result.createObjectStore("recent", { keyPath: "id" }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    return await new Promise<T>((ok, no) => { const r = f(db.transaction("recent", mode).objectStore("recent")); r.onsuccess = () => { ok(r.result); db.close(); }; r.onerror = () => { no(r.error); db.close(); }; });
  } catch { return null; } // private windows have nowhere to keep this
};
export const remember = (place: Place, root: string) => (place.path ? rememberPaper(place.path, root) : place.dir ? store("readwrite", (s) => s.put({ id: idOf(place, root), root, dir: place.dir, when: Date.now() })) : null);
export async function recents(): Promise<Recent[]> {
  const list: Recent[] = inApp ? (await recentPapers()).map((r) => ({ id: `${r.dir}/${r.root}`, root: r.root, name: r.place.name, when: r.when, open: async () => r.place }))
    : ((await store("readonly", (s) => s.getAll())) as Kept[] | null ?? []).map((r) => ({ id: r.id, root: r.root, name: r.dir.name, when: r.when, open: async () => ((await r.dir.requestPermission({ mode: "readwrite" })) === "granted" ? inFolder(r.dir) : null) }));
  return list.sort((a, b) => b.when - a.when).slice(0, 6);
}
export const idOf = (place: Place, root: string) => `${place.path ?? place.name}/${root}`;
