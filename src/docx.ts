/**
 * Writes the paper as a Word file: real headings, equations that can be edited, captions and cross-references that Word numbers.
 * Pure: the pictures and any styles to borrow are handed in, and the parts of the file are handed back to be zipped.
 */
import { blocks, flow, read, type Bit, type Block, type Item, type Line, type Look } from "./blocks";
import { readPlot } from "./plot";
import { wording, type Note } from "./notes";
import type { Doc } from "./parse";
import { omml } from "./omml";
import { math } from "./render";
import { esc, kid, kids, readXml, write, type Node } from "./xml";

export interface WordPic { bytes: Uint8Array<ArrayBuffer>; ext: "png" | "jpg"; w: number; h: number }
export interface WordOptions {
  /** By name, or by `picture:` and the place of a graph drawn in LaTeX. */ pics: Map<string, WordPic>;
  /** Sent as tracked changes. */ edits: Note[]; /** Sent as comments. */ tasks: Note[];
  /** Has Word track what is changed next. */ track: boolean;
  /** Parts of a .docx whose styles are used. */ look?: Map<string, string>;
  /** Tells this file from others when it comes back. */ id: string; when: Date;
}
export interface Worded { parts: [string, string | Uint8Array<ArrayBuffer>][]; /** Every paragraph, as Word has it. */ lines: Line[]; lost: { what: string; say: string }[]; has: { equations: number; floats: number; refs: number; pictures: string[] }; sent: { edits: number; tasks: number } }

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', NS = `${W} xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", CT = "application/vnd.openxmlformats-officedocument";
/** Ours, by the name Word knows them by. Another file's styles are matched on that name. */
const STYLES: [id: string, name: string, body: string, kind?: string][] = [
  ["Normal", "Normal", '<w:qFormat/><w:pPr><w:spacing w:after="160" w:line="264" w:lineRule="auto"/></w:pPr>'],
  ["Title", "Title", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80" w:line="240" w:lineRule="auto"/><w:contextualSpacing/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light" w:cs="Calibri Light"/><w:sz w:val="52"/><w:szCs w:val="52"/></w:rPr>'],
  ["Author", "Author", '<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/></w:pPr><w:rPr><w:color w:val="595959"/></w:rPr>'],
  ...[1, 2, 3, 4].map((n): [string, string, string] => [`Heading${n}`, `heading ${n}`, `<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${[360, 240, 200, 160][n - 1]}" w:after="80" w:line="240" w:lineRule="auto"/><w:outlineLvl w:val="${n - 1}"/></w:pPr><w:rPr><w:rFonts w:ascii="Calibri Light" w:hAnsi="Calibri Light" w:cs="Calibri Light"/>${n === 4 ? "<w:i/><w:iCs/>" : ""}<w:color w:val="${n < 3 ? "2F5496" : "1F3763"}"/><w:sz w:val="${[32, 26, 24, 22][n - 1]}"/><w:szCs w:val="${[32, 26, 24, 22][n - 1]}"/></w:rPr>`]),
  ["AbstractTitle", "Abstract Title", '<w:basedOn w:val="Normal"/><w:next w:val="Abstract"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="60"/></w:pPr><w:rPr><w:b/><w:bCs/></w:rPr>'],
  ["Abstract", "Abstract", '<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="432" w:right="432"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'],
  ["Quote", "Quote", '<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:ind w:left="567" w:right="567"/></w:pPr>'],
  ["ListParagraph", "List Paragraph", '<w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/><w:ind w:left="720"/></w:pPr>'],
  ["Caption", "caption", '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:before="80" w:after="200" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:rPr><w:i/><w:iCs/><w:color w:val="44546A"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>'],
  ["Figure", "Figure", '<w:basedOn w:val="Normal"/><w:next w:val="Caption"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>'],
  ["Equation", "Equation", '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="60" w:after="160" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>'],
  ["TableText", "Table Text", '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="30" w:after="30" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'],
  ["SourceCode", "Source Code", '<w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:noProof/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>'],
  ["Bibliography", "Bibliography", '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="100"/><w:ind w:left="567" w:hanging="567"/></w:pPr>'],
  ["FootnoteText", "footnote text", '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'],
  ["CommentText", "annotation text", '<w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:rPr><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr>'],
  ["FootnoteReference", "footnote reference", "<w:rPr><w:vertAlign w:val=\"superscript\"/></w:rPr>", "character"],
  ["CommentReference", "annotation reference", '<w:rPr><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>', "character"],
  ["Hyperlink", "Hyperlink", '<w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr>', "character"],
  ["TableNormal", "Normal Table", '<w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr>', "table"],
];
const FIRST = new Set(["Normal", "TableNormal"]);
const styleXml = ([id, name, body, kind = "paragraph"]: (typeof STYLES)[number], as = id, map: (x: string) => string = (x) => x) => `<w:style w:type="${kind}"${FIRST.has(id) ? ' w:default="1"' : ""} w:styleId="${as}"><w:name w:val="${name}"/>${body.replace(/(<w:(?:basedOn|next) w:val=")([^"]*)/g, (_, a, x) => a + map(x))}</w:style>`;

/** Another file's styles, with ours added for what it has no name for. */
function borrow(look: Map<string, string>): { xml: string; id: (x: string) => string; page: string; extra: [string, string][]; wide: number } {
  const top = kids(readXml(look.get("word/styles.xml") ?? ""), "w:styles")[0];
  if (!top) throw new Error("That file has no styles to use.");
  const by = new Map(kids(top, "w:style").map((n) => [(kid(n, "w:name")?.at["w:val"] ?? "").toLowerCase(), n.at["w:styleId"]])), taken = new Set(by.values()), ids = new Map<string, string>();
  for (const [id, name] of STYLES) ids.set(id, by.get(name.toLowerCase()) ?? (taken.has(id) ? `${id}LE` : id));
  // Numbers come from this file's own lists, not from theirs.
  for (const n of kids(top, "w:style")) { const p = kid(n, "w:pPr"); if (p) p.kids = p.kids.filter((k) => typeof k === "string" || k.name !== "w:numPr"); }
  const own = STYLES.filter(([, name]) => !by.has(name.toLowerCase())).map((x) => styleXml(x, ids.get(x[0]), (i) => ids.get(i) ?? i).replace(' w:default="1"', "")).join("");
  const last = kids(readXml(look.get("word/document.xml") ?? "<w:document/>"), "w:document")[0], ends: Node[] = [], find = (n: Node | undefined) => { for (const k of kids(n)) if (k.name === "w:sectPr") ends.push(k); else if (k.name === "w:body") find(k); };
  find(last);
  const sect = ends.at(-1), size = kid(sect, "w:pgSz"), edge = kid(sect, "w:pgMar"), num = (n: Node | undefined, k: string, d: number) => Number(n?.at[k]) || d;
  const extra: [string, string][] = []; const theme = look.get("word/theme/theme1.xml"); if (theme) extra.push(["word/theme/theme1.xml", theme]);
  return { xml: write(top).replace(/<\/w:styles>$/, () => `${own}</w:styles>`), id: (x) => ids.get(x) ?? x, extra, page: size && edge ? [size, edge].map(write).join("") : PAGE, wide: size && edge ? num(size, "w:w", 11906) - num(edge, "w:left", 1440) - num(edge, "w:right", 1440) : 9026 };
}
const PAGE = '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>';

export function toWord(s: string, d: Doc, o: WordOptions): Worded {
  const list = blocks(s, d), own = o.look ? borrow(o.look) : null, st = (x: string) => own?.id(x) ?? x, wide = own?.wide ?? 9026;
  const lines: Line[] = [], /** Word keeps these after everything else. */ noteLines: Line[] = [], lost: Worded["lost"] = [], has: Worded["has"] = { equations: 0, floats: 0, refs: 0, pictures: [] }, miss = (what: string, say: string) => { if (!lost.some((l) => l.what === what && l.say === say)) lost.push({ what, say }); };
  const rels: string[] = [], media: [string, Uint8Array<ArrayBuffer>][] = [], notes: string[] = [], comments: string[] = [], noteRels: string[] = [];
  let ids = 1, marks = 1, codes = 0;
  const date = o.when.toISOString().replace(/\.\d+Z$/, "Z");
  const rel = (type: string, to: string, out = false, into = rels) => { const id = `rId${into.length + 100}`; into.push(`<Relationship Id="${id}" Type="${REL}/${type}" Target="${esc(to)}"${out ? ' TargetMode="External"' : ""}/>`); return id; };

  // --- numbers: Word counts for itself wherever it would come to the same ---
  const heads = list.filter((b) => b.k === "head"), roman = d.roman;
  const letters = (n: number) => String.fromCharCode(64 + n), ROMAN: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]], rom = (n: number) => { let r = ""; for (const [v, t] of ROMAN) while (n >= v) { r += t; n -= v; } return r; };
  const at = [0, 0, 0], after = [0, 0, 0];
  let appendix = false, counts = true;
  const isApp = new Map<Block, boolean>();
  for (const b of heads) {
    if (b.k !== "head" || !b.num || b.level > 3) continue;
    if (b.level === 1 && !appendix && at[0] && b.num.startsWith("A") && !(roman && at[0] === 0)) appendix = true;
    const c = appendix ? after : at; c[b.level - 1]++; c.fill(0, b.level); isApp.set(b, appendix);
    const say = appendix ? [letters(c[0]), ...c.slice(1, b.level)].join(".") : roman ? [rom(c[0]), `${rom(c[0])}-${letters(c[1])}`, `${rom(c[0])}-${letters(c[1])}${c[2]}`][b.level - 1] : c.slice(0, b.level).join(".");
    if (b.num !== say) counts = false;
  }
  const tally: Record<string, number> = {}, seqs = new Map<Block, string>();
  for (const b of list) if (b.k === "figure" || b.k === "table" || b.k === "eq") {
    if (!b.num) continue;
    const n = (tally[b.k] = (tally[b.k] ?? 0) + 1), how = b.num === String(n) ? "ARABIC" : b.num === rom(n) ? "ROMAN" : "";
    if (how) seqs.set(b, how); else tally[b.k] = -1e9;
  }
  /** Where each label can be found, as Word marks places. */
  const targets = new Map<string, { mark: string; head: boolean }>();
  for (const b of list) { const l = b.k === "eq" ? (b.labels.length === 1 && /^\d+$/.test(b.num) ? b.labels : []) : b.k === "head" || b.k === "figure" || b.k === "table" ? (b.label && b.num ? [b.label] : []) : []; for (const k of l) targets.set(k, { mark: `_Ref${String(710000000 + targets.size)}`, head: b.k === "head" && counts && b.level <= 3 }); }
  const cites = new Map<string, string>();
  for (const b of list) if (b.k === "refs") for (const i of b.items) cites.set(i.key, `_Cite${710000000 + cites.size}`);
  const bookmark = (name: string | undefined, x: string) => { if (!name) return x; const id = marks++; return `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${x}<w:bookmarkEnd w:id="${id}"/>`; };

  // --- words ---
  const props = (f: Look, style = "", size = "") => `${style ? `<w:rStyle w:val="${st(style)}"/>` : ""}${f.tt ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : ""}${f.bf ? "<w:b/><w:bCs/>" : ""}${f.em ? "<w:i/><w:iCs/>" : ""}${f.sc ? "<w:smallCaps/>" : ""}${f.so ? "<w:strike/>" : ""}${size}${f.ul && !style ? '<w:u w:val="single"/>' : ""}${f.sup || f.sub ? `<w:vertAlign w:val="${f.sup ? "superscript" : "subscript"}"/>` : ""}`;
  const pr = (x: string) => (x ? `<w:rPr>${x}</w:rPr>` : "");
  const word = (t: string, p: string, gone = false) => (t ? `<w:r>${pr(p)}${t.split("\n").map((x) => (x ? `<w:${gone ? "delText" : "t"} xml:space="preserve">${esc(x)}</w:${gone ? "delText" : "t"}>` : "")).join("<w:br/>")}</w:r>` : "");
  const field = (code: string, t: string, p: string, gone = false) => `<w:r>${pr(p)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${pr(p)}<w:${gone ? "delInstrText" : "instrText"} xml:space="preserve"> ${code} </w:${gone ? "delInstrText" : "instrText"}></w:r><w:r>${pr(p)}<w:fldChar w:fldCharType="separate"/></w:r>${word(t, p, gone)}<w:r>${pr(p)}<w:fldChar w:fldCharType="end"/></w:r>`;
  const formula = (src: string, display: boolean) => { const m = math(src, display, d); if (!m.html) { codes++; return null; } try { return omml(m.html); } catch { codes++; return null; } };
  let inNote = false;
  const bitXml = (b: Bit, gone: boolean): string => {
    const p = props(b.f, b.url ? "Hyperlink" : "");
    let x: string;
    if (b.k === "text") x = word(b.t, p, gone);
    else if (b.k === "br") x = `<w:r>${pr(p)}<w:br/></w:r>`;
    else if (b.k === "math") x = formula(b.src, false) ?? word(b.src, props({ tt: true }), gone);
    else if (b.k === "code") { miss("Some LaTeX", "can’t be read as words, so it is sent as code"); x = word(b.t, props({ tt: true }), gone); }
    else if (b.k === "cite") { const to = cites.get(b.keys[0]), t = word(b.t, p, gone); x = word(b.before, p, gone) + (to && !gone && b.keys.length ? `<w:hyperlink w:anchor="${to}" w:history="1">${t}</w:hyperlink>` : t) + word(b.after, p, gone); }
    else if (b.k === "ref") {
      const n = b.keys.length === 1 ? d.labels.get(b.keys[0]) : undefined, to = targets.get(b.keys[0] ?? ""), i = n ? b.t.lastIndexOf(n) : -1;
      if (n && to && i >= 0) { has.refs++; x = word(b.t.slice(0, i), p, gone) + field(`REF ${to.mark} ${to.head ? "\\r " : ""}\\h`, n, p, gone) + word(b.t.slice(i + n.length), p, gone); } else x = word(b.t, p, gone);
    } else { const id = notes.length + 1; notes.push(""); const was = inNote; inNote = true; notes[id - 1] = `<w:footnote w:id="${id}">${para(b.bits, "FootnoteText", { in: "note", lead: `<w:r><w:rPr><w:rStyle w:val="${st("FootnoteReference")}"/></w:rPr><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>` })}</w:footnote>`; inNote = was; x = `<w:r><w:rPr><w:rStyle w:val="${st("FootnoteReference")}"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`; }
    return b.url && !gone && b.k === "text" ? `<w:hyperlink r:id="${rel("hyperlink", b.url, true, inNote ? noteRels : rels)}" w:history="1">${x}</w:hyperlink>` : x;
  };

  // --- what goes along with the words ---
  const edits = o.edits.flatMap((n) => (n.on && n.now !== null && !n.command ? [{ n, l: wording(s, n) }] : [])), sentEdits = new Set<Note>(), sentTasks = new Set<Note>();
  const saying = (n: Note) => { const id = comments.length, by = n.by || "Author", say = (t: string, who = "") => `<w:p><w:pPr><w:pStyle w:val="${st("CommentText")}"/></w:pPr>${who ? word(`${who}: `, "<w:b/>") : ""}${word(t, "")}</w:p>`; comments.push(`<w:comment w:id="${id}" w:author="${esc(by)}" w:date="${date}" w:initials="${esc(by.split(/\s+/).map((x) => x[0]).join("").slice(0, 3))}">${say(n.text || "To do")}${n.replies.map((r) => say(r.text, r.by || "Reply")).join("")}</w:comment>`); sentTasks.add(n); return id; };
  const tail = (id: number) => `<w:commentRangeEnd w:id="${id}"/><w:r><w:rPr><w:rStyle w:val="${st("CommentReference")}"/></w:rPr><w:commentReference w:id="${id}"/></w:r>`;
  interface How { in: Line["in"]; lead?: string; ppr?: string; mark?: string; /** Letters put before the words, such as “Table 1. ”. */ said?: string; /** The end of what this is, for tasks that aren't about particular words. */ until?: number }
  function para(bits: Bit[], style: string, h: How): string {
    const line = flow(bits, h.in); if (h.said) line.text = h.said + line.text, line.at.unshift(...Array(h.said.length).fill(-1)), line.to.unshift(...Array(h.said.length).fill(-1));
    (h.in === "note" ? noteLines : lines).push(line);
    const spots = bits.filter((b) => b.from >= 0), a = spots[0]?.from ?? -1, z = Math.max(-1, ...spots.map((b) => b.to));
    const mine = a < 0 ? [] : edits.filter((e) => e.l.some((c) => c.from >= a && c.to <= z)), about = a < 0 ? [] : o.tasks.filter((n) => !sentTasks.has(n) && (n.on ? n.on.from >= a && n.on.to <= z : n.from >= a && n.from <= Math.max(z, h.until ?? z)));
    const changes = mine.flatMap((e) => e.l.map((c) => ({ ...c, by: e.n.by || "Author" }))).sort((x, y) => x.from - y.from); for (const e of mine) sentEdits.add(e.n);
    const cuts = [...new Set([...changes.flatMap((c) => [c.from, c.to]), ...about.flatMap((n) => (n.on ? [n.on.from, n.on.to] : []))])].sort((x, y) => x - y);
    const pieces = !cuts.length ? bits : bits.flatMap((b): Bit[] => { if (b.k !== "text" || b.from < 0 || b.t.length !== b.to - b.from) return [b]; const c = [b.from, ...cuts.filter((x) => x > b.from && x < b.to), b.to]; return c.slice(1).map((e, i) => ({ ...b, from: c[i], to: e, t: b.t.slice(c[i] - b.from, e - b.from) })); });
    let out = "", c = 0;
    const open = new Map<Note, number>(), whole = about.filter((n) => !n.on).map((n) => saying(n)), done = new Set<Note>();
    const stamp = (by: string) => `w:id="${90000 + ids++}" w:author="${esc(by)}" w:date="${date}"`, put = (x: (typeof changes)[number]) => { if (x.insert) out += `<w:ins ${stamp(x.by)}>${read(x.insert, 0, d).length ? [...(/^\s/.test(x.insert) ? [" "] : [])].map((t) => word(t, "")).join("") + read(x.insert, 0, d).map((b) => bitXml({ ...b, from: -1, to: -1 }, false)).join("") + (/\S\s+$/.test(x.insert) ? word(" ", "") : "") : word(" ", "")}</w:ins>`; };
    const upTo = (p: number) => { while (c < changes.length && changes[c].to <= p) put(changes[c++]); for (const n of about) if (n.on && open.has(n) && !done.has(n) && n.on.to <= p) { out += tail(open.get(n)!); done.add(n); } };
    for (const b of pieces) {
      if (b.from >= 0) { upTo(b.from); for (const n of about) if (n.on && !open.has(n) && n.on.from <= b.from) { const id = saying(n); open.set(n, id); out += `<w:commentRangeStart w:id="${id}"/>`; } }
      const cut = b.from >= 0 && changes[c] && changes[c].from <= b.from && b.to <= changes[c].to, x = bitXml(b, !!cut);
      out += cut ? `<w:del ${stamp(changes[c].by)}>${x}</w:del>` : x;
    }
    upTo(Number.MAX_SAFE_INTEGER);
    return `<w:p><w:pPr>${style === "Normal" ? "" : `<w:pStyle w:val="${st(style)}"/>`}${h.ppr ?? ""}</w:pPr>${whole.map((id) => `<w:commentRangeStart w:id="${id}"/>`).join("")}${h.lead ?? ""}${bookmark(h.mark, out)}${whole.map(tail).join("")}</w:p>`;
  }
  const bare = (x: string, style: string, ppr = "", t = "") => { lines.push({ text: t, at: Array(t.length).fill(-1), to: Array(t.length).fill(-1), in: "text" }); return `<w:p><w:pPr><w:pStyle w:val="${st(style)}"/>${ppr}</w:pPr>${x}</w:p>`; };

  // --- lists ---
  const nums: { abs: number; level: number; start: number }[] = [], stack: { ordered: boolean; num: number; n: number }[] = [];
  const point = (i: Item | undefined): string => {
    if (!i) { stack.length = 0; return ""; }
    const deep = Math.min(i.depth, 9);
    if (!i.first) return `<w:ind w:left="${360 * deep + 360 * (deep > 1 ? deep - 1 : 0) + 360 * 0 + (deep === 1 ? 360 : 0)}"/>`;
    stack.length = Math.min(stack.length, deep);
    const was = stack[deep - 1];
    if (!was || was.ordered !== i.ordered || (i.ordered && i.n !== was.n + 1)) { let num = 3; if (i.ordered) { nums.push({ abs: 1, level: deep - 1, start: i.n }); num = 3 + nums.length; } while (stack.length < deep) stack.push({ ordered: false, num: 3, n: 0 }); stack[deep - 1] = { ordered: i.ordered, num, n: i.n }; } else was.n = i.n;
    return `<w:numPr><w:ilvl w:val="${deep - 1}"/><w:numId w:val="${stack[deep - 1].num}"/></w:numPr>`;
  };

  // --- floats ---
  const label = (b: Block & { k: "figure" | "table" }, name: string) => {
    if (!b.num) return "";
    const how = seqs.get(b), n = how ? field(`SEQ ${name} \\* ${how}`, b.num, "") : word(b.num, "");
    return word(`${name} `, "") + bookmark(b.label ? targets.get(b.label)?.mark : undefined, n) + word(". ", "");
  };
  const caption = (b: Block & { k: "figure" | "table" }, name: string, keep: boolean) => (b.cap || b.num ? para(b.cap ?? [], "Caption", { in: "caption", lead: label(b, name), said: b.num ? `${name} ${b.num}. ` : "", ppr: keep ? '<w:keepNext/><w:spacing w:before="200" w:after="80"/>' : "", until: b.to }) : "");
  const plain = (l: Bit[] | null) => (l ? flow(l, "caption").text.replace(/\ufffc/g, "").trim() : "");
  const drawing = (p: WordPic, share: number, alt: string) => {
    const name = `image${media.length + 1}.${p.ext}`, id = rel("image", `media/${name}`), n = media.length + 1; media.push([`word/media/${name}`, p.bytes]);
    const most = wide * 635, cx = Math.round(Math.min(most, share > 0 ? most * share : p.w * 9525)), high = 13.5 / 2.54 * 914400 * 1.35, cy = cx * p.h / p.w, by = cy > high ? high / cy : 1, size = `cx="${Math.round(cx * by)}" cy="${Math.round(cy * by)}"`;
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${size}/><wp:docPr id="${n}" name="Picture ${n}" descr="${esc(alt)}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${size}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
  };
  const code = (t: string) => bare(word(t.replace(/\t/g, "    "), ""), "SourceCode", "", t);
  function figure(b: Block & { k: "figure" }): string {
    has.floats++;
    const name = b.num ? `Figure ${b.num}` : "A figure", alt = plain(b.cap) || name, got: string[] = [];
    if (b.pics.length) {
      const sizes = [...b.src.matchAll(/\\includegraphics\*?(?:\[([^\]]*)\])?\{([^}]*)\}/g)], boxes = [...b.src.matchAll(/\\begin\{(?:subfigure|minipage)\}(?:\[[^\]]*\])*\{([\d.]*)\\/g)].map((m) => Number(m[1]) || 1);
      b.pics.forEach((p, i) => { const pic = o.pics.get(p); if (!pic) { miss(name, `is missing its picture, ${p}, which can’t be found`); return; } const w = /width\s*=\s*([\d.]*)\s*\\(?:linewidth|textwidth|columnwidth|hsize)/.exec(sizes[i]?.[1] ?? ""), cm = /width\s*=\s*([\d.]+)\s*(cm|mm|in|pt)/.exec(sizes[i]?.[1] ?? ""), k = cm ? Number(cm[1]) * ({ cm: 567, mm: 56.7, in: 1440, pt: 20 } as Record<string, number>)[cm[2]] / wide : w ? (w[1] === "" ? 1 : Number(w[1])) : 0; got.push(drawing(pic, Math.min(k * (boxes[i] ?? 1), b.pics.length > 1 ? Math.max(.98 / b.pics.length, k * (boxes[i] ?? 1) > .98 / b.pics.length && b.pics.length <= 3 ? .98 / b.pics.length : 0) : 1), alt)); });
    } else { const pic = o.pics.get(`picture:${b.from}`); if (pic) { got.push(drawing(pic, readPlot(b.src) ? .85 : 0, alt)); has.pictures.push(name); } else { miss(name, "is drawn with LaTeX, so its code is sent instead"); return code(b.src) + caption(b, "Figure", false); } }
    return (got.length ? bare(got.join(""), "Figure") : "") + caption(b, "Figure", false);
  }
  function table(b: Block & { k: "table" }): string {
    has.floats++;
    if (!b.rows.length) { miss(b.num ? `Table ${b.num}` : "A table", "can’t be read, so its code is sent instead"); return code(b.src) + caption(b, "Table", false); }
    // First, so that its words are listed in the order Word has them.
    const top = caption(b, "Table", true), n = Math.max(1, ...b.rows.map((r) => r.cells.reduce((k, c) => k + c.wide, 0))), size = Array(n).fill(4) as number[];
    b.rows.forEach((r, i) => { let c = 0; r.cells.forEach((x, k) => { if (x.wide === 1) size[c] = Math.max(size[c], Math.min(48, flow(b.cells[i][k], "table").text.length + 2)); c += x.wide; }); });
    const all = size.reduce((a, x) => a + x, 0), full = Math.min(wide, all * 125), w = size.map((x) => Math.round(x / all * full));
    const line = (side: string, on: number) => `<w:${side} w:val="single" w:sz="${on}" w:space="0" w:color="auto"/>`, open = Array(n).fill(0) as number[];
    const rows = b.rows.map((r, i) => {
      let c = 0, x = "";
      const last = i === b.rows.length - 1, ends = r.head && !b.rows[i + 1]?.head;
      r.cells.forEach((q, k) => {
        const col = Math.min(c, n - 1), cw = w.slice(c, c + q.wide).reduce((a, y) => a + y, 0) || w[col]; c += q.wide;
        const held = open[col] > 0 && !b.cells[i][k].length; if (held) open[col]--; else open[col] = q.tall - 1;
        x += `<w:tc><w:tcPr><w:tcW w:w="${cw}" w:type="dxa"/>${q.wide > 1 ? `<w:gridSpan w:val="${q.wide}"/>` : ""}${held ? "<w:vMerge/>" : q.tall > 1 ? '<w:vMerge w:val="restart"/>' : ""}<w:tcBorders>${i === 0 ? line("top", 10) : r.rule && !b.rows[i - 1]?.head ? line("top", 4) : ""}${last ? line("bottom", 10) : ends ? line("bottom", 6) : ""}</w:tcBorders></w:tcPr>${para(b.cells[i][k], "TableText", { in: "table", ppr: `${last ? "" : "<w:keepNext/>"}<w:jc w:val="${{ l: "left", c: "center", r: "right" }[q.al]}"/>` })}</w:tc>`;
      });
      while (c < n) { x += `<w:tc><w:tcPr><w:tcW w:w="${w[c]}" w:type="dxa"/></w:tcPr>${bare("", "TableText")}</w:tc>`; c++; }
      return `<w:tr><w:trPr><w:cantSplit/>${r.head ? "<w:tblHeader/>" : ""}</w:trPr>${x}</w:tr>`;
    }).join("");
    return `${top}<w:tbl><w:tblPr><w:tblStyle w:val="${st("TableNormal")}"/><w:tblW w:w="${full}" w:type="dxa"/><w:jc w:val="center"/></w:tblPr><w:tblGrid>${w.map((x) => `<w:gridCol w:w="${x}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>${bare("", "Normal", '<w:spacing w:after="120" w:line="120" w:lineRule="exact"/>')}`;
  }
  function equation(b: Block & { k: "eq" }): string {
    has.equations++;
    const m = formula(b.src, true);
    if (!m) { miss("An equation", "can’t be read, so its code is sent instead"); return code(b.src); }
    const body = `<m:oMathPara><m:oMathParaPr><m:jc m:val="center"/></m:oMathParaPr>${m}</m:oMathPara>`, show = () => { lines.push({ text: "\ufffc", at: [b.from], to: [b.to], in: "text" }); return `<w:p><w:pPr><w:pStyle w:val="${st("Equation")}"/></w:pPr>${body}</w:p>`; };
    if (!b.num) return show();
    // A table of three columns with no lines is the one layout where the number keeps to the margin and Word can still count.
    const how = seqs.get(b), n = how ? field(`SEQ Equation \\* ${how}`, b.num, "") : word(b.num, ""), side = Math.round(wide * .1), cell = (w: number, x: string) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${x}</w:tc>`, left = cell(side, bare("", "Equation"));
    return `<w:tbl><w:tblPr><w:tblStyle w:val="${st("TableNormal")}"/><w:tblW w:w="${wide}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${side}"/><w:gridCol w:w="${wide - side * 2}"/><w:gridCol w:w="${side}"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${left}${cell(wide - side * 2, show())}${cell(side, bare(word("(", "") + bookmark(b.labels.length === 1 ? targets.get(b.labels[0])?.mark : undefined, n) + word(")", ""), "Equation", '<w:jc w:val="right"/>', `(${b.num})`))}</w:tr></w:tbl>`;
  }

  // --- the paper, in order ---
  let body = "", wasTable = false;
  for (const [i, b] of list.entries()) {
    const ppr = point(b.item), next = list[i + 1]?.from ?? d.bodyTo;
    let x = "";
    if (b.k === "title") { x = para(b.title, "Title", { in: "title" }) + b.people.map((p) => para(p, "Author", { in: "title" })).join("") + b.places.map((p) => para(p, "Author", { in: "title" })).join("") + (b.date ? bare(word(b.date, ""), "Author", "", b.date) : ""); }
    else if (b.k === "head") {
      const lv = Math.min(b.level, 4), auto = b.num && counts && lv <= 3, mark = b.label ? targets.get(b.label)?.mark : undefined, typed = b.num && !auto;
      x = para(b.bits, `Heading${lv}`, { in: "heading", ppr: auto ? `<w:numPr><w:ilvl w:val="${lv - 1}"/><w:numId w:val="${isApp.get(b) ? 2 : 1}"/></w:numPr>` : "", ...(auto || !typed ? { mark } : { lead: bookmark(mark, word(b.num, "")) + word("\u2003", ""), said: `${b.num}\u2003` }), until: next });
    } else if (b.k === "para") { const title = b.look === "env" && flow(b.bits, "text").text.length < 30; x = para(b.bits, title ? "AbstractTitle" : b.item ? "ListParagraph" : b.look === "abstract" ? "Abstract" : b.look === "quote" ? "Quote" : "Normal", { in: "text", ppr, until: next }); }
    else if (b.k === "eq") x = equation(b);
    else if (b.k === "code") { if (!b.listing) miss("Some LaTeX", "can’t be read as words, so it is sent as code"); x = code(b.t); }
    else if (b.k === "figure") x = figure(b);
    else if (b.k === "table") x = table(b);
    else if (b.items.length) x = para([{ k: "text", t: "References", f: {}, from: -1, to: -1 }], "Heading1", { in: "refs" }) + b.items.map((r) => para(r.mark ? [{ k: "text", t: `${r.mark} `, f: {}, from: -1, to: -1 }, ...r.bits] : r.bits, "Bibliography", { in: "refs", mark: cites.get(r.key) })).join("");
    if (wasTable && x.startsWith("<w:tbl>")) x = bare("", "Normal", '<w:spacing w:after="0" w:line="120" w:lineRule="exact"/>') + x;
    wasTable = x.endsWith("</w:tbl>"); body += x;
  }
  if (wasTable) body += bare("", "Normal");
  if (codes) miss(codes === 1 ? "A formula" : `${codes} formulas`, "can’t be read, so the LaTeX is sent instead");
  if (sentEdits.size < o.edits.length) { const n = o.edits.length - sentEdits.size; miss(`${n} suggested edit${n === 1 ? "" : "s"}`, `can’t be sent, because the words ${n === 1 ? "it changes" : "they change"} can’t be found in the paper`); }

  // --- the other parts ---
  const level = (i: number, fmt: string, t: string, by: string, style = "") => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/>${style}<w:lvlText w:val="${t}"/><w:lvlJc w:val="left"/><w:pPr>${by}</w:pPr>${fmt === "bullet" ? '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/></w:rPr>' : ""}</w:lvl>`, hang = (l: number, h: number) => `<w:ind w:left="${l}" w:hanging="${h}"/>`, nine = (f: (i: number) => string) => Array.from({ length: 9 }, (_, i) => f(i)).join("");
  const headed = (first: string) => nine((i) => { const h = [460, 620, 780][i] ?? 900, flat = roman && first !== "A"; return level(i, i === 0 ? (first === "A" ? "upperLetter" : flat ? "upperRoman" : "decimal") : flat ? (i === 1 ? "upperLetter" : "decimal") : "decimal", flat ? ["%1", "%1-%2", "%1-%2%3"][i] ?? `%${i + 1}` : Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join("."), hang(h, h)); });
  const numbering = `${XML}<w:numbering ${W}>${[["0", headed("1")], ["3", headed("A")], ["1", nine((i) => level(i, ["decimal", "lowerLetter", "lowerRoman"][i % 3], `%${i + 1}.`, hang(720 * (i + 1), 360)))], ["2", nine((i) => level(i, "bullet", ["•", "–", "·"][i % 3], hang(720 * (i + 1), 360)))]].map(([id, x]) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="multilevel"/>${x}</w:abstractNum>`).join("")}<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="3"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="2"/></w:num>${nums.map((x, i) => `<w:num w:numId="${i + 4}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="${x.level}"><w:startOverride w:val="${x.start}"/></w:lvlOverride></w:num>`).join("")}</w:numbering>`;
  const styles = own ? XML + own.xml : `${XML}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault></w:docDefaults>${STYLES.map((x) => styleXml(x)).join("")}</w:styles>`;
  const people = list.find((b) => b.k === "title"), title = people?.k === "title" ? plain(people.title) : "", authors = people?.k === "title" ? people.people.map(plain).join("; ") : "";
  const parts: Worded["parts"] = [];
  const kinds: string[] = [], add = (path: string, x: string, type: string) => { parts.push([path, x]); kinds.push(`<Override PartName="/${path}" ContentType="${type}"/>`); };
  for (const [t, f] of [["styles", "styles.xml"], ["numbering", "numbering.xml"], ["settings", "settings.xml"], ["footnotes", "footnotes.xml"], ...(comments.length ? [["comments", "comments.xml"]] : []), ...(own?.extra.length ? [["theme", "theme/theme1.xml"]] : [])]) rel(t, f);
  add("word/document.xml", `${XML}<w:document ${NS}><w:body>${body}<w:sectPr>${own?.page ?? PAGE}</w:sectPr></w:body></w:document>`, `${CT}.wordprocessingml.document.main+xml`);
  add("word/styles.xml", styles, `${CT}.wordprocessingml.styles+xml`);
  add("word/numbering.xml", numbering, `${CT}.wordprocessingml.numbering+xml`);
  add("word/settings.xml", `${XML}<w:settings ${W}><w:zoom w:percent="100"/>${o.track ? "<w:trackRevisions/>" : ""}<w:defaultTabStop w:val="720"/><w:footnotePr><w:footnote w:id="-1"/><w:footnote w:id="0"/></w:footnotePr><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`, `${CT}.wordprocessingml.settings+xml`);
  add("word/footnotes.xml", `${XML}<w:footnotes ${NS}><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>${notes.join("")}</w:footnotes>`, `${CT}.wordprocessingml.footnotes+xml`);
  if (comments.length) add("word/comments.xml", `${XML}<w:comments ${NS}>${comments.join("")}</w:comments>`, `${CT}.wordprocessingml.comments+xml`);
  for (const [p, x] of own?.extra ?? []) add(p, x, `${CT}.theme+xml`);
  add("docProps/core.xml", `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>${esc(authors)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${date}</dcterms:created></cp:coreProperties>`, "application/vnd.openxmlformats-package.core-properties+xml");
  add("docProps/custom.xml", `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="LatexEnhanced"><vt:lpwstr>${esc(o.id)}</vt:lpwstr></property></Properties>`, `${CT}.custom-properties+xml`);
  const relsOf = (l: string[]) => `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.join("")}</Relationships>`;
  parts.push(["word/_rels/document.xml.rels", relsOf(rels)]);
  if (noteRels.length) parts.push(["word/_rels/footnotes.xml.rels", relsOf(noteRels)]);
  parts.push(["_rels/.rels", relsOf([`<Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/>`, '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>', `<Relationship Id="rId3" Type="${REL}/custom-properties" Target="docProps/custom.xml"/>`])]);
  // Word looks for this one first.
  parts.unshift(["[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>${kinds.join("")}</Types>`]);
  return { parts: [...parts, ...media], lines: [...lines, ...noteLines], lost, has, sent: { edits: sentEdits.size, tasks: sentTasks.size } };
}
/** The parts of a .docx its look comes from. */
export const LOOKS = (name: string) => name === "word/styles.xml" || name === "word/document.xml" || name === "word/theme/theme1.xml";
export const packed = (l: Worded["parts"]): [string, Uint8Array<ArrayBuffer>][] => l.map(([n, x]) => [n, typeof x === "string" ? new TextEncoder().encode(x) : x]);
