/** Just enough XML to read and write Word files. Pure, and it never fetches or expands anything a file asks for. */
export interface Node { name: string; at: Record<string, string>; kids: (Node | string)[] }

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const plain = (t: string) => t.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, h, d, n) => { if (n) return NAMED[n] ?? all; const c = h ? Number.parseInt(h, 16) : Number(d); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : ""; });
/** Characters XML has no way to write are dropped. */
export const esc = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function readXml(s: string): Node {
  const top: Node = { name: "", at: {}, kids: [] }, open = [top], TAG = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>[]*(?:\[[\s\S]*?\])?[^>]*>|<(\/?)([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let i = 0;
  for (let m = TAG.exec(s); m; m = TAG.exec(s)) {
    const on = open.at(-1)!;
    if (m.index > i) on.kids.push(plain(s.slice(i, m.index)));
    i = m.index + m[0].length;
    if (m[1] !== undefined) { on.kids.push(m[1]); continue; }
    if (!m[3]) continue;
    if (m[2]) { if (open.length > 1 && on.name === m[3]) open.pop(); else throw new Error("This file is damaged, and can’t be read."); continue; }
    const n: Node = { name: m[3], at: {}, kids: [] };
    for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.at[a[1]] = plain(a[2] ?? a[3]);
    on.kids.push(n);
    if (!m[5]) open.push(n);
    if (open.length > 400) throw new Error("This file is damaged, and can’t be read.");
  }
  if (open.length > 1) throw new Error("This file is damaged, and can’t be read.");
  return top;
}
const isNode = (k: Node | string): k is Node => typeof k !== "string";
export const kids = (n: Node | undefined, name?: string) => (n?.kids.filter(isNode) ?? []).filter((k) => !name || k.name === name);
export const kid = (n: Node | undefined, name: string) => n?.kids.find((k): k is Node => isNode(k) && k.name === name);
/** The first with this name, however deep. */
export function deep(n: Node | undefined, name: string): Node | undefined { for (const k of kids(n)) { const f = k.name === name ? k : deep(k, name); if (f) return f; } return undefined; }
export const inner = (n: Node): string => n.kids.map((k) => (typeof k === "string" ? k : inner(k))).join("");
export const write = (n: Node | string): string => (typeof n === "string" ? esc(n) : `<${n.name}${Object.entries(n.at).map(([k, v]) => ` ${k}="${esc(v)}"`).join("")}${n.kids.length ? `>${n.kids.map(write).join("")}</${n.name}>` : "/>"}`);
