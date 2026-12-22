/**
 * A paper in several files, edited as one text.
 *
 * `\input{part}` stays where it is and the file's contents follow it, between
 * marker characters. Bibliographies and preamble files go after the end of the
 * document. `takeApart` gives every file back exactly.
 */
import { decode, type Format } from "./file";
import { END, IN, OUT, TAIL } from "./parse";

export interface Folder { read(path: string): Promise<Uint8Array | null>; /** Every picture in it. */ pictures?(): Promise<string[]>; /** Writes a new file; false if there is one already. */ add?(path: string, b: Uint8Array<ArrayBuffer>): Promise<boolean>; /** When a file last changed, or null if it is gone. */ stamp?(path: string): Promise<number | null>; /** Deletes a file. */ remove?(path: string): Promise<void> }
export interface Part { text: string; format: Format }
export interface Paper { root: string; doc: string; parts: Map<string, Part>; missing: string[] }

export const MARKS = /[\ue000-\ue003]/;
export function join(base: string, path: string): string {
  const out = base ? base.split("/") : [];
  for (const p of path.trim().replaceAll("\\", "/").split("/")) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); }
  return out.join("/");
}

export async function assemble(root: string, bytes: Uint8Array, folder: Folder | null): Promise<Paper> {
  const parts = new Map<string, Part>(), missing: string[] = [], taken = new Set([root]);
  const base = root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "";
  const readPart = (path: string, b: Uint8Array) => {
    const { text, format } = decode(b);
    if (MARKS.test(text)) throw new Error(`${path} contains characters this editor reserves for itself.`);
    parts.set(path, { text, format });
    return text;
  };
  const find = async (name: string, ext: string): Promise<string | null> => {
    const names = name.toLowerCase().endsWith(ext) ? [name] : [name + ext, name];
    for (const n of names) {
      const path = join(base, n);
      if (taken.has(path)) return null; // used twice: only the first is opened
      const b = await folder?.read(path);
      if (!b) continue;
      taken.add(path);
      try { readPart(path, b); return path; } catch (e) { missing.push(`${path} (${(e as Error).message})`); return null; }
    }
    missing.push(names[0]);
    return null;
  };
  const fill = async (text: string): Promise<string> => {
    let out = "", p = 0;
    for (const m of text.matchAll(/(?<!\\)%.*|\\(?:input|include)\s*\{([^}#\\]+)\}/g)) {
      if (!m[1]) continue;
      const path = await find(m[1].trim(), ".tex"), end = m.index + m[0].length;
      if (!path) continue;
      out += `${text.slice(p, end)}${IN}${path}\n${await fill(parts.get(path)!.text)}\n${OUT}`;
      p = end;
    }
    return out + text.slice(p);
  };
  const main = readPart(root, bytes);
  const begin = /^[^%\n]*\\begin\{document\}/m.exec(main), cut = begin ? begin.index : 0;
  let tail = "";
  const keep = (path: string) => { tail += `${TAIL}${path}\n${parts.get(path)!.text}\n${END}`; };
  const setup = async (text: string) => {
    for (const m of text.matchAll(/(?<!\\)%.*|\\(input|include|addbibresource|bibliography)\s*(?:\[[^\]]*\])?\{([^}#\\]+)\}/g)) {
      if (!m[1]) continue;
      const tex = m[1] === "input" || m[1] === "include";
      for (const name of tex ? [m[2]] : m[2].split(",")) {
        const path = await find(name.trim(), tex ? ".tex" : ".bib");
        if (path) { keep(path); if (tex) await setup(parts.get(path)!.text); }
      }
    }
  };
  await setup(main.slice(0, cut));
  const body = await fill(main.slice(cut));
  for (const m of body.matchAll(/(?<!\\)%.*|\\(bibliography|addbibresource)\{([^}]+)\}/g))
    if (m[1]) for (const name of m[2].split(",")) { const path = await find(name.trim(), ".bib"); if (path) keep(path); }
  return { root, doc: main.slice(0, cut) + body + tail, parts, missing };
}

/** Every file's text, by path. A file whose \input was deleted is simply absent. */
export function takeApart(root: string, doc: string): Map<string, string> {
  const out = new Map<string, string>(), stack = [{ path: root, text: "" }];
  let p = 0;
  for (const m of doc.matchAll(/[\ue000\ue002]([^\n]*)\n|[\ue001\ue003]/g)) {
    if (m.index < p) continue;
    stack[stack.length - 1].text += doc.slice(p, m.index);
    p = m.index + m[0].length;
    if (m[1] !== undefined) stack.push({ path: m[1], text: "" });
    else if (stack.length > 1) { const f = stack.pop()!; out.set(f.path, f.text.endsWith("\n") ? f.text.slice(0, -1) : f.text); }
  }
  stack[0].text += doc.slice(p);
  out.set(root, stack[0].text);
  return out;
}

/** Each stretch of the joined text, and which file it belongs to. */
function* stretches(root: string, doc: string): Generator<{ path: string; at: number; from: number; to: number }> {
  const stack = [{ path: root, at: 0 }], cut = function* (from: number, to: number) { const f = stack[stack.length - 1]; if (to > from) { yield { path: f.path, at: f.at, from, to }; f.at += to - from; } };
  let p = 0;
  for (const m of doc.matchAll(/[\ue000\ue002]([^\n]*)\n|[\ue001\ue003]/g)) {
    if (m.index < p) continue;
    yield* cut(p, m.index);
    p = m.index + m[0].length;
    if (m[1] !== undefined) stack.push({ path: m[1], at: 0 }); else if (stack.length > 1) stack.pop();
  }
  yield* cut(p, doc.length);
}
/** Which file a place in the joined text is in, its line there (from 1), and how far along that line. */
export function whereIs(root: string, doc: string, pos: number): { path: string; line: number; along: number } | null {
  let hit: { path: string; at: number } | null = null;
  for (const s of stretches(root, doc)) if (s.from <= pos && pos <= s.to) hit = { path: s.path, at: s.at + pos - s.from };
  const text = hit && takeApart(root, doc).get(hit.path);
  if (!hit || text === undefined || text === null) return null;
  const from = text.lastIndexOf("\n", hit.at - 1) + 1, end = text.indexOf("\n", from), n = (end < 0 ? text.length : end) - from;
  return { path: hit.path, line: text.slice(0, from).split("\n").length, along: n ? Math.min(1, (hit.at - from) / n) : 0 };
}
/** The place in the joined text where a line of a file begins. */
export function startOf(root: string, doc: string, path: string, line: number): number | null {
  const text = takeApart(root, doc).get(path);
  if (text === undefined) return null;
  let at = 0;
  for (let n = 1; n < line; n++) { const i = text.indexOf("\n", at); if (i < 0) break; at = i + 1; }
  let near: number | null = null;
  for (const s of stretches(root, doc)) if (s.path === path) { if (s.at <= at && at < s.at + (s.to - s.from)) return s.from + at - s.at; near = s.to; }
  return near;
}
/** The same line after edits: `line` in `was` is this one in `now`. */
export function carry(was: string, now: string, line: number): number {
  if (was === now) return line;
  const a = was.split("\n"), b = now.split("\n");
  let top = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top++;
  if (line <= top) return line;
  let end = 0;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return line > a.length - end ? line + b.length - a.length : Math.min(line, Math.max(1, b.length - end));
}
