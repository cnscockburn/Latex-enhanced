/**
 * Checks references against Crossref, the register most journals put their DOIs in.
 * Only a cited work's DOI, or its title, first author and year, is ever sent.
 * arXiv papers, and DOIs Crossref doesn't hold, are looked up with DataCite.
 */
import { names, yearOf, type Entry } from "./bib";
import { decode } from "./bibtext";
import { leads, type Lead } from "./gather";

export interface Work { doi: string; title: string; subtitle: string; authors: string[]; years: string[]; journal: string[]; volume: string; number: string; pages: string; type: string; /** Its arXiv number. */ eprint?: string }
export interface Difference { field: string; theirs: string; missing: boolean }
export type Result =
  | { state: "unchecked" | "busy" | "nodoi" | "elsewhere" | "nomatch" }
  /** `tried`: the right one was looked for, and not found. */
  | { state: "unregistered"; tried?: boolean }
  | { state: "failed"; why: string }
  | { state: "found"; work: Work }
  | { state: "wrong"; work: Work; tried?: boolean }
  | { state: "checked"; differs: Difference[]; adds: Difference[] };

type Raw = Record<string, any>;
const tidy = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[n as "amp"]!).replace(/\s+/g, " ").trim();
export function readWork(m: Raw): Work {
  const year = (k: string) => String(m[k]?.["date-parts"]?.[0]?.[0] ?? "");
  return {
    doi: String(m.DOI ?? ""), title: tidy(m.title?.[0]), subtitle: tidy(m.subtitle?.[0]), type: String(m.type ?? ""),
    authors: (m.author ?? []).map((a: Raw) => (a.family ? tidy(`${a.family}${a.given ? `, ${a.given}` : ""}`) : tidy(a.name))).filter(Boolean),
    years: [...new Set(["published-print", "issued", "published", "published-online"].map(year).filter(Boolean))],
    journal: [...(m["container-title"] ?? []), ...(m["short-container-title"] ?? [])].map(tidy), volume: tidy(m.volume), number: tidy(m.issue), pages: tidy(m.page),
  };
}

const flat = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/ø/gi, "o").replace(/ł/gi, "l").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (s: string | undefined) => decode(s ?? "", "text").text.replace(/\$/g, "");
function alike(a: string, b: string): number {
  const x = flat(a).split(" "), y = flat(b).split(" "), left = [...y];
  let n = 0;
  for (const w of x) { const i = left.indexOf(w); if (i >= 0) { n++; left.splice(i, 1); } }
  return (2 * n) / (x.length + y.length);
}
/** Same title, allowing for capitals, punctuation and a subtitle left out on either side. */
export function sameTitle(mine: string, w: Work): boolean {
  const a = flat(mine).replaceAll(" ", ""), b = flat(w.title).replaceAll(" ", ""), c = flat(`${w.title} ${w.subtitle}`).replaceAll(" ", "");
  const short = Math.min(a.length, b.length);
  return a === b || a === c || (short > 12 && (a.startsWith(b) || b.startsWith(a)) && /[:?.!–—-]/.test(mine + w.title)) || alike(mine, `${w.title} ${w.subtitle}`) > 0.92 || alike(mine, w.title) > 0.92;
}
function sameJournal(mine: string, theirs: string[]): boolean {
  const key = (s: string) => flat(s).split(" ").filter((w) => !/^(the|of|and|in|on|for|a)$/.test(w)), a = key(mine);
  const forms = theirs.flatMap((t) => [t, t.split(/:\s/)[0]]), m = key(mine.split(/:\s/)[0]);
  return forms.some((t) => { const b = key(t); return a.join() === b.join() || m.join() === b.join() || (a.length === b.length && a.every((w, i) => b[i].startsWith(w) || w.startsWith(b[i]))); });
}
/** A surname as it is compared: no accents, no “Jr.”. */
const surname = (s: string) => flat(s).replace(/ (jr|sr|ii|iii|iv)$/, "");
const range = (s: string) => { const [a, b] = s.replace(/\s/g, "").split(/[-–—]+/); return b ? `${a}-${b.length < a.length && /^\d+$/.test(a + b) ? a.slice(0, a.length - b.length) + b : b}` : a; };

export function compare(e: Entry, w: Work): Result {
  const f = e.fields, title = words(f.title);
  if (title && w.title && !sameTitle(title, w) && alike(title, `${w.title} ${w.subtitle}`) < 0.6) return { state: "wrong", work: w };
  const all: Difference[] = [], say = (field: string, theirs: string, has: boolean) => all.push({ field, theirs, missing: !has });
  if (w.title && !(title && sameTitle(title, w))) say("title", w.title, !!title);
  if (w.authors.length) {
    const mine = names(f.author ?? "").map((n) => surname(words(n.last))), theirs = w.authors.map((a) => surname(a.includes(", ") && !/ and /.test(a) ? a.split(",")[0] : a)), cut = mine.at(-1) === "others";
    const list = cut ? mine.slice(0, -1) : mine;
    // Part of a double surname counts, and so does an organisation listed among its own committees.
    const same = (a: string, b: string) => a === b || ` ${a} `.includes(` ${b} `) || ` ${b} `.includes(` ${a} `), given = names(f.author ?? "").map((n) => flat(words(n.first)).split(" ")[0]);
    // “Samuel” for “Steven” is a mistake; “S.” or “Rob” for “Robert” is not.
    const clash = (i: number) => { const x = given[i], y = flat(w.authors[i]?.split(", ")[1] ?? "").split(" ")[0]; return !!x && !!y && !x.startsWith(y) && !y.startsWith(x); };
    const body = list.length === 1 && !given[0] && theirs.includes(list[0]);
    if (body) { /* the same */ } else if (mine.length ? (!cut && list.length !== theirs.length) || list.some((n, i) => !theirs[i] || !same(n, theirs[i]) || clash(i)) : !f.editor) say("author", w.authors.join("\n"), !!mine.length);
  }
  const year = yearOf(e);
  if (w.years.length && !w.years.includes(year)) say(f.date && !f.year ? "date" : "year", w.years[0], year !== "n.d.");
  const journal = f.journal ?? f.journaltitle;
  if (e.type === "article") {
    if (w.type === "journal-article" && w.journal.length && !(journal && sameJournal(words(journal), w.journal))) say(f.journaltitle ? "journaltitle" : "journal", w.journal[0], !!journal);
    if (w.volume && words(f.volume) !== w.volume) say("volume", w.volume, !!f.volume);
    const issue = f.number ?? f.issue;
    if (w.number && range(words(issue)) !== range(w.number)) say(f.issue && !f.number ? "issue" : "number", w.number, !!issue);
  }
  if (w.pages && range(words(f.pages)) !== range(w.pages) && range(words(f.pages)).split("-")[0] !== w.pages && !/book|report|misc/.test(e.type)) say("pages", w.pages.replace(/-+/g, "–"), !!f.pages);
  return { state: "checked", differs: all.filter((d) => !d.missing), adds: all.filter((d) => d.missing) };
}

/** The bare DOI, however it was written. */
export const cleanDoi = (s: string | undefined) => (s ?? "").trim().replace(/^(https?:\/\/)?(dx\.)?doi\.org\//i, "").replace(/^doi:\s*/i, "").replace(/\\_/g, "_").replace(/[{}\s]/g, "");

// --- asking, one question at a time ---
type Known = Work | "unregistered" | "elsewhere" | "nomatch" | "busy" | { why: string };
const byDoi = new Map<string, Known>(), bySearch = new Map<string, Known>();
let line: Promise<unknown> = Promise.resolve(), listeners: (() => void)[] = [];
export const onChecked = (f: () => void) => { listeners.push(f); };
const tell = () => listeners.forEach((f) => f());
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Crossref asks for one request at a time, and no more than a few a second. */
function ask(url: string): Promise<Response> {
  const go = async (again = true): Promise<Response> => {
    await pause(230);
    const r = await fetch(url, { signal: AbortSignal.timeout(20000), referrerPolicy: "no-referrer", credentials: "omit" });
    if (r.status === 429 && again) { await pause(3000); return go(false); }
    return r;
  };
  const next = line.then(() => go());
  line = next.catch(() => {});
  return next;
}
async function remember(into: Map<string, Known>, key: string, f: () => Promise<Known>) {
  into.set(key, "busy"); tell();
  try { into.set(key, await f()); } catch (e) { into.set(key, { why: (e as Error).name === "TimeoutError" ? "Crossref took too long to answer." : "Crossref could not be reached." }); }
  tell();
}
const searchKey = (e: Entry) => flat([words(e.fields.title), names(e.fields.author ?? e.fields.editor ?? "")[0]?.last ?? "", yearOf(e)].join(" "));

export function resultFor(e: Entry): Result {
  const doi = cleanDoi(e.fields.doi).toLowerCase(), k = doi ? byDoi.get(doi) : undefined, s = bySearch.get(searchKey(e));
  const show = (x: Known): Result => (typeof x === "string" ? { state: x } : "why" in x ? { state: "failed", why: x.why } : { state: "found", work: x });
  if (doi && k && typeof k === "object" && !("why" in k)) { const c = compare(e, k); return c.state !== "wrong" ? c : s === "nomatch" ? { ...c, tried: true } : s && !(typeof s === "object" && "doi" in s && s.doi.toLowerCase() === doi) ? show(s) : c; }
  if (doi && k === "unregistered" && s === "nomatch") return { state: k, tried: true };
  if (doi) return k === "unregistered" && s ? show(s) : k ? show(k) : { state: "unchecked" };
  return s ? show(s) : { state: "nodoi" };
}
export async function check(e: Entry): Promise<void> {
  const doi = cleanDoi(e.fields.doi);
  if (!doi) return search(e);
  await remember(byDoi, doi.toLowerCase(), async () => {
    const at = encodeURIComponent(doi), r = await ask(`https://api.crossref.org/works/${at}`);
    if (r.ok) return readWork((await r.json()).message);
    if (r.status !== 404) throw new Error(String(r.status));
    // Not Crossref's. arXiv and some others register theirs with someone else.
    const h = await ask(`https://doi.org/api/handles/${at}`);
    if (h.status !== 404 && !h.ok) throw new Error(String(h.status));
    return h.ok ? "elsewhere" : "unregistered";
  });
}
export async function search(e: Entry): Promise<void> {
  const title = words(e.fields.title), first = words(names(e.fields.author ?? e.fields.editor ?? "")[0]?.last), year = Number(yearOf(e));
  if (!title) return;
  await remember(bySearch, searchKey(e), async () => {
    const r = await ask(`https://api.crossref.org/works?rows=5&query.bibliographic=${encodeURIComponent([title, first, year || ""].join(" ").trim())}`);
    if (!r.ok) throw new Error(String(r.status));
    return pick(title, first, year, ((await r.json()).message.items as Raw[]).map(readWork), e.type === "book") ?? "nomatch";
  });
}
/** The one that is certainly the same work, published versions before preprints. */
export function pick(title: string, first: string, year: number, list: Work[], book = false): Work | null {
  // A journal article with a book's title is a review of it.
  const ok = list.filter((w) => w.title && (!book || /book|monograph|report/.test(w.type)) && sameTitle(title, w) && (!first || w.authors.some((a) => flat(a.split(",")[0]).endsWith(flat(first)) || flat(first).endsWith(flat(a.split(",")[0])))) && (!year || w.years.some((y) => Math.abs(Number(y) - year) <= 1)));
  return ok.sort((a, b) => Number(a.type === "posted-content") - Number(b.type === "posted-content"))[0] ?? null;
}
/** Works for something typed: a DOI, or any words from a title. */
export async function lookup(q: string): Promise<Work[]> {
  const one = leads(q).list[0];
  if (one && one.kind !== "bibtex") { const w = await fetchWork(one); return w ? [w] : []; }
  const r = await ask(`https://api.crossref.org/works?rows=6&query.bibliographic=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error(String(r.status));
  return ((await r.json()).message.items as Raw[]).map(readWork).filter((w) => w.title);
}
/** Reads a DataCite record. */
export function readCite(a: Raw): Work {
  const doi = String(a.doi ?? ""), title = (a.titles ?? []).find((t: Raw) => !t.titleType) ?? a.titles?.[0], sub = (a.titles ?? []).find((t: Raw) => t.titleType === "Subtitle"), eprint = /^10\.48550\/arxiv\.(.+)$/i.exec(doi)?.[1], kind = String(a.types?.resourceTypeGeneral ?? "");
  return {
    doi: eprint ? `10.48550/arXiv.${eprint}` : doi, title: tidy(title?.title), subtitle: tidy(sub?.title), type: { JournalArticle: "journal-article", ConferencePaper: "proceedings-article", Book: "book", BookChapter: "book-chapter", Report: "report", Dissertation: "dissertation" }[kind] ?? "posted-content",
    authors: (a.creators ?? []).map((c: Raw) => (c.familyName ? tidy(`${c.familyName}${c.givenName ? `, ${c.givenName}` : ""}`) : tidy(c.name))).filter(Boolean),
    years: a.publicationYear ? [String(a.publicationYear)] : [], journal: a.container?.title ? [tidy(a.container.title)] : [], volume: tidy(a.container?.volume), number: tidy(a.container?.issue), pages: tidy([a.container?.firstPage, a.container?.lastPage].filter(Boolean).join("-")), ...(eprint ? { eprint } : {}),
  };
}
/** The work with this DOI or arXiv number, or null if nobody holds its details. */
export async function fetchWork(l: Exclude<Lead, { kind: "bibtex" }>): Promise<Work | null> {
  if (l.kind === "doi") {
    const r = await ask(`https://api.crossref.org/works/${encodeURIComponent(l.id)}`);
    if (r.ok) { const w = readWork((await r.json()).message); if (w.title) return w; } else if (r.status !== 404) throw new Error(String(r.status));
  }
  const r = await ask(`https://api.datacite.org/dois/${encodeURIComponent(l.kind === "arxiv" ? `10.48550/arXiv.${l.id}` : l.id)}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  const w = readCite((await r.json()).data.attributes);
  return w.title ? w : null;
}
/** An entry's details, to compare with others. */
export const asWork = (e: Entry): Work => ({ doi: cleanDoi(e.fields.doi), title: words(e.fields.title), subtitle: "", authors: names(e.fields.author ?? e.fields.editor ?? "").map((n) => words(n.first ? `${n.last}, ${n.first}` : n.last)), years: [yearOf(e)], journal: [], volume: "", number: "", pages: "", type: "", eprint: e.fields.eprint });
/** The reference that is this work already. `sure` is false when only the title and first author agree, as with a preprint and its published paper. */
export function twin(w: Work, bib: Map<string, { entry?: Entry }>): { key: string; sure: boolean } | null {
  const doi = cleanDoi(w.doi).toLowerCase(), first = surname(w.authors[0]?.split(",")[0] ?? "");
  let near: string | null = null;
  for (const [key, { entry: e }] of bib) {
    if (!e) continue;
    const m = asWork(e), num = (m.eprint ?? /arXiv:\s*([\w.\/-]+)/i.exec(e.fields.howpublished ?? e.fields.journal ?? "")?.[1] ?? /^10\.48550\/arxiv\.(.+)/i.exec(m.doi)?.[1])?.replace(/v\d+$/, "");
    if ((doi && m.doi.toLowerCase() === doi) || (w.eprint && num === w.eprint)) return { key, sure: true };
    if (!near && w.title && m.title && sameTitle(m.title, w) && (!first || !m.authors.length || surname(m.authors[0].split(",")[0]) === first)) near = key;
  }
  return near ? { key: near, sure: false } : null;
}
/** Keeps what Crossref said about a work, so it needn't be asked again. */
export const learn = (w: Work) => { if (!w.eprint) byDoi.set(w.doi.toLowerCase(), w); };
let running = 0;
export const checking = () => running > 0;
export function stopChecking() { running = 0; tell(); }
export async function checkAll(list: Entry[]) {
  const mine = (running = Date.now());
  for (const e of list) {
    if (running !== mine) return;
    const s = resultFor(e).state;
    if (s === "unchecked" || s === "nodoi" || s === "failed") await check(e);
  }
  if (running === mine) stopChecking();
}
