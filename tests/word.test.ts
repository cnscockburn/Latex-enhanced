import { expect, test } from "vitest";
import { unzip, zip } from "../src/bundle";
import { packed, toWord } from "../src/docx";
import { matchWord, readWord, WANTED, type Sent } from "../src/docxread";
import { readNotes } from "../src/notes";
import { omml } from "../src/omml";
import { parse } from "../src/parse";
import { esc, inner, readXml, write } from "../src/xml";
import raw from "../src/sample.tex?raw";

const sample = raw.replaceAll("\r\n", "\n");
const marked = sample.replace("clock to remove it \\citep{huygens1673}.", (m) => `${m}\n% EDIT(Ana): Plainer.\n%   - curved the cheeks\n%   + shaped the sides\n% TODO(Ana): Which edition?\n%   | seventeenth century`);
const send = (s: string) => { const d = parse(s), n = readNotes(s, d); return toWord(s, d, { pics: new Map(), edits: n.filter((x) => x.kind === "edit"), tasks: n.filter((x) => x.kind === "todo"), track: true, id: "a1", when: new Date(0) }); };
const opened = async (w: ReturnType<typeof send>) => new Map([...(await unzip(await zip(packed(w.parts)), WANTED))].map(([k, v]) => [k, new TextDecoder().decode(v)]));
const plain = (s: string) => toWord(s, parse(s), { pics: new Map(), edits: [], tasks: [], track: false, id: "", when: new Date(0) }).lines;
/** Changes words in the file the way Word does with tracking on. */
const track = (xml: string, was: string, now: string, by = "Ben") => {
  const m = [...xml.matchAll(/<w:r>(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t[^>]*>([^<]*)<\/w:t><\/w:r>/g)].find((x) => x[1].includes(was)); if (!m) throw new Error(`no ${was}`);
  const [a, z] = m[1].split(was), t = (x: string) => (x ? `<w:r><w:t xml:space="preserve">${x}</w:t></w:r>` : ""), who = `w:id="900" w:author="${by}" w:date="2026-01-02T00:00:00Z"`;
  return xml.replace(m[0], () => `${t(a)}<w:del ${who}><w:r><w:delText xml:space="preserve">${was}</w:delText></w:r></w:del>${now ? `<w:ins ${who}>${t(now)}</w:ins>` : ""}${t(z)}`);
};
const back = (s: string, parts: Map<string, string>, sent: Sent | null) => matchWord(s, parse(s), plain(s), readWord(parts), sent, readNotes(s, parse(s)));
const put = (s: string, l: { from: number; to: number; insert: string }[]) => [...l].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), s);

test("XML is read and written back", () => {
  const n = readXml('<?xml version="1.0"?><a x="1 &amp; 2"><!-- no --><b>t &lt; u</b><c/></a>');
  expect(write(n)).toContain('<a x="1 &amp; 2"><b>t &lt; u</b><c/></a>'); expect(inner(n)).toBe("t < u"); expect(esc("a\u0001<")).toBe("a&lt;");
});
test("a zip opens again, and only what is asked for", async () => {
  const e = new TextEncoder(), z = await zip([["a.txt", e.encode("one ".repeat(500))], ["b/c.txt", e.encode("two")]]), u = await unzip(z, (n) => n === "a.txt");
  expect([...u.keys()]).toEqual(["a.txt"]); expect(new TextDecoder().decode(u.get("a.txt"))).toBe("one ".repeat(500));
  await expect(unzip(z, () => true, 100)).rejects.toThrow(); await expect(unzip(e.encode("not a zip"), () => true)).rejects.toThrow();
});
test("maths as Word writes it", () => { expect(omml("<math><mfrac><mi>a</mi><mn>2</mn></mfrac></math>")).toMatch(/<m:f>.*<m:num>.*a.*<m:den>.*2/); });
test("every part of the Word file is well formed", () => {
  const w = send(marked); for (const [n, x] of w.parts) if (typeof x === "string") expect([n, readXml(x).kids.length > 0]).toEqual([n, true]);
  expect(w.sent).toEqual({ edits: 1, tasks: 1 }); expect(w.has.equations).toBe(3);
  const doc = w.parts.find(([n]) => n === "word/document.xml")![1] as string;
  expect(doc).toMatch(/SEQ Table/); expect(doc).toMatch(/ REF /); expect(doc).toContain('w:val="Heading1"');
});
test("the paragraphs in the file are the ones that were noted down", async () => {
  const w = send(sample), a = readWord(await opened(w)).paras.map((p) => p.bites.map((b) => b.t).join("")).filter((t) => t.trim());
  expect(a).toEqual(w.lines.map((l) => l.text).filter((t) => t.trim()));
});
test("a file nobody touched brings nothing back", async () => { expect(back(marked, await opened(send(marked)), null).items).toEqual([]); });
test("a tracked change lands on its words", async () => {
  const p = await opened(send(marked)); p.set("word/document.xml", track(p.get("word/document.xml")!, "poor for a playground swing", "50% worse on a swing"));
  const m = back(marked, p, null); expect(m.people).toEqual(["Ben"]); expect(m.items).toHaveLength(1);
  const i = m.items[0]; if (i.kind !== "edit") throw new Error(i.kind);
  expect(put(marked, i.changes)).toBe(marked.replace("poor for a playground swing", "50\\% worse on a swing"));
});
test("a change nobody tracked is found from the copy of what was sent", async () => {
  const w = send(sample), p = await opened(w), x = p.get("word/document.xml")!; p.set("word/document.xml", x.replace("The difference grows", "The gap grows"));
  const m = back(sample, p, { id: "a1", name: "", when: 0, lines: w.lines.map((l) => l.text) }); expect(m.known).toBe(true);
  expect(m.items.map((i) => i.kind === "edit" && [i.by, put(sample, i.changes) === sample.replace("The difference grows", "The gap grows")])).toEqual([["", true]]);
  expect(back(sample, p, null).known).toBe(false);
});
test("a change to words rewritten since is shown and never applied", async () => {
  const w = send(sample), p = await opened(w), s = sample.replace("poor for a playground swing", "wrong at a wide angle"); p.set("word/document.xml", track(p.get("word/document.xml")!, "poor for a playground swing", "bad"));
  expect(back(s, p, { id: "a1", name: "", when: 0, lines: w.lines.map((l) => l.text) }).items.map((i) => i.kind)).toEqual(["lost"]);
});
