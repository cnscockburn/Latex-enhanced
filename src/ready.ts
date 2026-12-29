/** Works out what is left to do before a paper is sent. Pure: it is told what it can't see for itself. */
import { unfilled } from "./print";
import { cleanDoi } from "./crossref";
import { drawsOf, lostDiagrams } from "./diagrams";
import { STYLE, type Flag } from "./flags";
import { mentions, stemOf } from "./pictures";
import type { Note } from "./notes";
import type { Doc } from "./parse";
import type { Issue } from "./survey";
import type { Problem } from "./texlog";

export interface Rules { /** The most words allowed, or 0. */ limit: number; blind: boolean }
export interface Point { say: string; /** Only worth listing if asked. */ quiet?: boolean; /** Where to look, in the joined text. */ at?: number; /** A place outside the text. */ go?: "flags" | "pdf" | "spelling" | "pictures" | "refs" | "words" }
export interface Check { name: string; /** `fix` should be put right, `look` is worth a look, `ok` is done, `wait` can't be told yet. */ state: "ok" | "look" | "fix" | "wait"; say: string; points: Point[] }
export interface Facts {
  text: string; doc: Doc; notes: Note[]; /** Editing flags not dismissed or already tasks. */ flags: Flag[]; issues: Issue[]; rules: Rules; words: number;
  /** Words that look misspelt, or null if spelling is off. */ slips: number | null;
  /** What LaTeX said, or null if the PDF hasn't been made since the last change. */ problems: Problem[] | null; /** Whether LaTeX can be used here. */ press: boolean;
  /** Pictures in the folder, without the paper's own path, or null if they can't be seen. */ pictures: string[] | null; missing: string[];
}
const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : more}`;
const plain = (t: string) => t.replace(/\\[a-zA-Z]+\*?|[{}~$]/g, " ").replace(/\s+/g, " ").trim();
/** Types of reference that nearly always have a DOI. */
const HAS_DOI = /^(article|inproceedings|conference)$/i;

/** Places that give away who wrote it. */
export function names(text: string, d: Doc): Point[] {
  const out: Point[] = [], a = d.fields.get("author"), bare = (t: string) => t.replace(/(?<!\\)%[^\n]*/g, (c) => " ".repeat(c.length)), body = bare(text.slice(d.bodyFrom, d.bodyTo)), who = a ? bare(text.slice(a.from, a.to)) : "";
  if (a && plain(who.replace(/\\(thanks|footnote)\{[^}]*\}/g, "")) && !/anonym/i.test(who)) out.push({ say: `The title page names ${plain(who.trim().split(/\\and|\\\\|\\thanks|\\footnote/)[0]).slice(0, 60)}`, at: d.objs.find((o) => o.kind === "title")?.from ?? a.from });
  const add = (re: RegExp, say: (m: RegExpExecArray) => string) => { for (const m of body.matchAll(re)) out.push({ say: say(m), at: d.bodyFrom + m.index }); };
  add(/\\(?:section|subsection|paragraph)\*?\{\s*(Acknowledge?ments?|Funding|Author contributions?)[^}]*\}|\\begin\{(acks|acknowledge?ments?)\}/gi, (m) => `“${m[1] ?? "Acknowledgements"}” can show who you are`);
  add(/\b(?:our|my)\s+(?:own\s+)?(?:previous|earlier|prior|past)\s+(?:work|paper|study|studies|research|results|findings)\b|\b(?:we|I)\s+(?:have\s+)?(?:previously|earlier)\s+(?:showed|shown|reported|argued|found|described|proposed|demonstrated)\b/gi, (m) => `“${m[0].replace(/\s+/g, " ")}” points to your own work`);
  add(/https?:\/\/(?:www\.)?(?:github|gitlab)\.com\/[\w.-]+/gi, (m) => `A link to ${m[0].replace(/^https?:\/\/(www\.)?/, "")} can show who you are`);
  return out;
}

export function checks(f: Facts): Check[] {
  const { doc: d, text } = f, out: Check[] = [], open = f.notes.filter((n) => (n.kind === "todo" && !n.done && !n.command)), edits = f.notes.filter((n) => n.kind === "edit"), printed = f.notes.filter((n) => n.command && n.kind === "todo"), kept = f.notes.filter((n) => !n.command && (n.kind === "note" || n.kind === "aim" || n.done));
  const note = (n: Note): Point => ({ say: n.text || (n.now ? `Change to “${plain(n.now).slice(0, 60)}”` : n.quote ? `Delete “${plain(n.quote).slice(0, 60)}”` : n.label), at: n.from });
  const put = (name: string, state: Check["state"], say: string, points: Point[] = []) => out.push({ name, state, say, points });
  put("Tasks", open.length ? "look" : "ok", open.length ? `${many(open.length, "task")} not done` : "All done", open.map(note));
  put("Suggested edits", edits.length ? "look" : "ok", edits.length ? `${many(edits.length, "edit")} not accepted or rejected` : "None left", edits.map(note));
  const blank: Point[] = ["title", "affiliation"].flatMap((k) => { const x = d.fields.get(k); return x && unfilled(text.slice(x.from, x.to)) ? [{ say: k === "title" ? "The title is still “Untitled”" : "Where you work is not filled in", at: d.objs.find((o) => o.kind === "title")?.from ?? x.from }] : []; });
  const dear = text.slice(d.bodyFrom, d.bodyTo).search(/^Dear \[name\]/m); if (dear >= 0) blank.push({ say: "“Dear [name]” needs a name", at: d.bodyFrom + dear });
  if (blank.length) put("Not filled in", "fix", `${many(blank.length, "gap")} would show in the PDF`, blank);
  if (printed.length) put("Comments that print", "fix", `${many(printed.length, "comment")} would show in the PDF`, printed.map(note));
  const gaps = f.flags.filter((x) => x.rule === "gap" || x.rule === "twice").length;
  const style = f.flags.filter((x) => STYLE.has(x.rule)).length, rest = f.flags.length - style;
  put("Editing flags", gaps ? "fix" : f.flags.length ? "look" : "ok", [rest ? many(rest, "flag") : "", style ? `${many(style, "flag")} about style` : ""].filter(Boolean).join(", and ") || "None left", f.flags.length ? [{ say: "Go through them", go: "flags" }] : []);
  if (!f.press) put("PDF", "wait", "Needs the Windows app");
  else if (!f.problems) put("PDF", "wait", "Not made since the last change", [{ say: "Make the PDF", go: "pdf" }]);
  else {
    // A missing label or reference is listed once, under the citations.
    const listed = (p: Problem) => !!p.key && f.issues.some((i) => i.text.includes(`“${p.key}”`));
    const bad = f.problems.filter((p) => p.kind !== "look" && !listed(p)), wide = f.problems.filter((p) => p.kind === "look");
    put("PDF", bad.length ? "fix" : wide.length ? "look" : "ok", bad.length ? many(bad.length, "problem") : wide.length ? `${many(wide.length, "line")} running into the margin` : "No problems", [...bad, ...wide].slice(0, 12).map((p) => ({ say: p.say, go: "pdf" })));
  }
  put("Citations and cross-references", f.issues.some((i) => /doesn’t exist|isn’t in/.test(i.text)) ? "fix" : f.issues.length ? "look" : "ok", f.issues.length ? `${many(f.issues.length, "thing")} to check` : "All in order", f.issues.map((i) => ({ say: i.text, at: i.at })));
  const cited = d.cited.flatMap((k) => { const b = d.bib.get(k); return b?.entry ? [{ e: b.entry, k }] : []; }), no = cited.filter(({ e }) => HAS_DOI.test(e.type) && !cleanDoi(e.fields.doi) && !e.fields.eprint && !/arxiv/i.test(`${e.fields.journal} ${e.fields.howpublished}`));
  if (cited.length) put("DOIs", no.length ? "look" : "ok", no.length ? `${many(no.length, "article has", "articles have")} no DOI` : "Every cited article has one", no.map(({ e, k }) => ({ say: plain(e.fields.title ?? k), go: "refs" })));
  if (f.slips !== null) put("Spelling", f.slips ? "look" : "ok", f.slips ? `${many(f.slips, "word")} to check` : "Nothing to check", f.slips ? [{ say: "Go through them", go: "spelling" }] : []);
  // LaTeX prints nothing for a diagram it can't find, and doesn't mention it.
  const lost = lostDiagrams(text, d);
  if (d.diagrams.size || lost.length) put("Diagrams", lost.length ? "fix" : "ok", lost.length ? `${many(lost.length, "diagram is", "diagrams are")} missing` : "All found", lost.map((n) => ({ say: `${n} isn’t in ${d.library?.path ?? "the paper"}`, at: drawsOf(text, d, n)[0]?.from })));
  if (f.pictures) {
    const used = new Set(mentions(text).map((m) => stemOf(m.name).toLowerCase())), idle = f.pictures.filter((p) => { const s = stemOf(p).toLowerCase(); return ![...used].some((u) => s === u || s.endsWith(`/${u}`)); });
    put("Pictures", f.missing.length ? "fix" : "ok", f.missing.length ? `${many(f.missing.length, "picture is", "pictures are")} missing` : idle.length ? `${many(idle.length, "picture")} in the folder not used, and not sent` : "All found", [...f.missing.map((p): Point => ({ say: `${p} isn’t in the folder`, go: "pictures" })), ...idle.map((p): Point => ({ say: p, go: "pictures", quiet: true }))]);
  }
  if (f.rules.limit) { const over = f.words - f.rules.limit; put("Length", over > 0 ? "fix" : "ok", over > 0 ? `${many(over, "word")} over the limit` : `${many(-over, "word")} under the limit`, over > 0 ? [{ say: "See the word count", go: "words" }] : []); }
  if (f.rules.blind) { const who = names(text, d); put("Blind review", who.length ? "fix" : "ok", who.length ? `${many(who.length, "place")} may show who wrote it` : "Nothing found that names you", who); }
  put("Your notes", "ok", kept.length ? `${many(kept.length, "note")} in the file, never printed and left out when you send` : "None in the file");
  const rank = { fix: 0, look: 1, wait: 2, ok: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state]);
}
