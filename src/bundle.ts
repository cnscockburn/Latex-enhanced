/** Everything a journal or arXiv needs to print the paper, in one .zip. */
const table = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b: Uint8Array) => { let c = ~0; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
async function squeeze(b: Uint8Array<ArrayBuffer>) { return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer()); }
export async function zip(files: [string, Uint8Array<ArrayBuffer>][], now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  const enc = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], index: Uint8Array<ArrayBuffer>[] = [];
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1), day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let at = 0;
  for (const [name, raw] of files) {
    const n = enc.encode(name), small = await squeeze(raw), how = small.length < raw.length ? 8 : 0, body = how ? small : raw;
    const head = (extra: number, sig: number, lead: number[]) => { const b = new Uint8Array(extra + n.length), v = new DataView(b.buffer); let p = 0; const w2 = (x: number) => { v.setUint16(p, x, true); p += 2; }, w4 = (x: number) => { v.setUint32(p, x, true); p += 4; }; w4(sig); for (const x of lead) w2(x); w2(0x800); w2(how); w2(time); w2(day); w4(crc(raw)); w4(body.length); w4(raw.length); w2(n.length); b.set(n, extra); return { b, v }; };
    index.push((() => { const h = head(46, 0x02014b50, [20, 20]); h.v.setUint32(42, at, true); return h.b; })());
    const h = head(30, 0x04034b50, [20]).b;
    parts.push(h, body); at += h.length + body.length;
  }
  const size = index.reduce((s, b) => s + b.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22);
  let p = 0;
  for (const b of [...parts, ...index, end]) { out.set(b, p); p += b.length; }
  return out;
}
/** The text without its notes to yourself. A note after other words leaves its % behind, so the line still ends as it did. */
export function withoutNotes(doc: string, notes: { from: number; to: number }[]): string {
  let out = "", p = 0;
  for (const n of [...notes].sort((a, b) => a.from - b.from)) {
    const line = doc.lastIndexOf("\n", n.from - 1) + 1, alone = !doc.slice(line, n.from).trim();
    out += alone ? doc.slice(p, line) : `${doc.slice(p, n.from)}%`;
    p = alone && doc[n.to] === "\n" ? n.to + 1 : n.to;
  }
  return out + doc.slice(p);
}
/** Packages, formats and styles named in the setup, which may be files in the paper's own folder. */
export function styles(setup: string): string[] {
  const out: string[] = [], s = setup.replace(/(?<!\\)%.*/g, "");
  for (const m of s.matchAll(/\\(usepackage|RequirePackage|documentclass|LoadClass|bibliographystyle)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g)) for (const n of m[2].split(",")) out.push(`${n.trim()}.${m[1] === "bibliographystyle" ? "bst" : /lass$/.test(m[1]) ? "cls" : "sty"}`);
  return [...new Set(out)];
}
