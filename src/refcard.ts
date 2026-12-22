/** One reference as a form: its words in ordinary type, with a check against Crossref beside the DOI. */
import type { Entry } from "./bib";
import { dropField, setField, wordsOf, type Edit } from "./bibtext";
import { check, cleanDoi, resultFor, search, type Difference, type Work } from "./crossref";
import { el } from "./render";

const TYPES: Record<string, string> = { article: "Journal article", inproceedings: "Conference paper", incollection: "Book chapter", book: "Book", phdthesis: "PhD thesis", mastersthesis: "Master’s thesis", techreport: "Report", misc: "Other" };
const NAMES: Record<string, string> = { title: "Title", author: "Authors, one per line", editor: "Editors, one per line", doi: "DOI", journal: "Journal", journaltitle: "Journal", booktitle: "Published in", year: "Year", date: "Date", volume: "Volume", number: "Issue", issue: "Issue", pages: "Pages", publisher: "Publisher", address: "Place", location: "Place", edition: "Edition", isbn: "ISBN", url: "Link", eprint: "Preprint number", eprinttype: "Preprint server", institution: "Institution", school: "University", howpublished: "How published" };
export const nameOf = (f: string) => NAMES[f] ?? f[0].toUpperCase() + f.slice(1);
const SHORT = new Set(["year", "date", "volume", "number", "issue", "pages", "month"]);
const WANTED: Record<string, string[]> = {
  article: ["journal", "volume", "number", "pages", "year"], inproceedings: ["booktitle", "pages", "year", "publisher"], incollection: ["booktitle", "editor", "pages", "year", "publisher"],
  book: ["publisher", "edition", "year", "isbn"], phdthesis: ["school", "year"], mastersthesis: ["school", "year"], techreport: ["institution", "number", "year"], misc: ["year", "howpublished"],
};
const ALIAS: Record<string, string> = { journal: "journaltitle", year: "date", number: "issue", school: "institution" };

export interface Host {
  /** The entry as it now is, and the .bib text it is in. */
  now(): { e: Entry; bib: string; base: number } | null;
  change(edit: Edit, event: string): void;
  undo(): void; redo(): void;
}

export class RefCard {
  readonly dom = el("div", "card");
  private inputs = new Map<string, HTMLTextAreaElement>();
  private verdict = el("div", "verdict");
  private type = el("select");
  private shape = "";
  private told = "";
  constructor(private host: Host) { this.verdict.setAttribute("role", "status"); this.sync(); }
  focus() { this.inputs.get("title")?.focus({ preventScroll: true }); }

  private fields(e: Entry): string[] {
    const want = ["doi", "title", "author", ...(WANTED[e.type] ?? ["year"])].map((f) => (!e.spans[f] && ALIAS[f] && e.spans[ALIAS[f]] ? ALIAS[f] : f)).filter((f) => f !== "author" || e.spans.author || !e.spans.editor);
    return [...want, ...Object.keys(e.spans).filter((f) => !want.includes(f))];
  }
  /** Redraws what has changed, leaving the field being typed in alone unless its words differ. */
  sync() {
    const h = this.host.now();
    if (!h) return;
    const { e, bib } = h, list = this.fields(e), shape = `${e.type}|${list.join()}`;
    if (shape !== this.shape) {
      this.shape = shape;
      const had = [...this.inputs].find(([, i]) => i === document.activeElement);
      this.build(e, list);
      if (had) { const i = this.inputs.get(had[0]); i?.focus({ preventScroll: true }); i?.setSelectionRange(had[1].selectionStart, had[1].selectionEnd); }
    }
    for (const [f, i] of this.inputs) {
      const want = wordsOf(bib, e, f);
      if (i.value === want) continue;
      const end = i.value.length - i.selectionEnd, on = document.activeElement === i;
      i.value = want;
      if (on) { const p = Math.max(0, want.length - end); i.setSelectionRange(p, p); }
    }
    this.judge();
  }
  private set(f: string, want: string, event = "input.type") {
    const h = this.host.now();
    if (!h) return;
    const edit = setField(h.bib, h.e, f, want);
    if (edit) this.host.change({ ...edit, from: edit.from + h.base, to: edit.to + h.base }, event);
    this.sync();
  }
  private drop(f: string) {
    const h = this.host.now(), edit = h && dropField(h.bib, h.e, f);
    if (edit) this.host.change({ ...edit, from: edit.from + h.base, to: edit.to + h.base }, "delete");
  }
  private build(e: Entry, list: string[]) {
    const old = this.inputs;
    this.inputs = new Map();
    this.type.replaceChildren(...[...new Set([...Object.keys(TYPES), e.type])].map((t) => { const o = el("option", "", TYPES[t] ?? e.type); o.value = t; return o; }));
    this.type.value = e.type; this.type.setAttribute("aria-label", "Kind of reference");
    this.type.onchange = () => { const h = this.host.now(); if (h) this.host.change({ from: h.base + h.e.from + 1, to: h.base + h.e.from + 1 + h.e.type.length, insert: this.type.value }, "input"); };
    const key = el("span", "key", e.key);
    key.title = "The name used by \\cite";
    this.dom.replaceChildren(el("div", "kind", this.type, key));
    for (const f of list) {
      const i = old.get(f) ?? this.input(f);
      this.inputs.set(f, i);
      this.dom.append(el("label", `f f-${f}${SHORT.has(f) ? " short" : ""}`, el("span", "", nameOf(f)), i));
      if (f === "doi") this.dom.append(this.verdict);
    }
  }
  private input(f: string): HTMLTextAreaElement {
    const i = el("textarea");
    i.rows = 1; i.spellcheck = f === "title";
    i.oninput = () => this.set(f, i.value);
    i.onkeydown = (k) => {
      const z = k.key.toLowerCase();
      if ((k.ctrlKey || k.metaKey) && (z === "z" || z === "y")) { k.preventDefault(); if (z === "y" || k.shiftKey) this.host.redo(); else this.host.undo(); this.sync(); }
      else if (k.key === "Enter" && !/^(author|editor)$/.test(f)) k.preventDefault();
    };
    i.onblur = () => {
      const h = this.host.now();
      if (!h || !h.e.spans[f]) return;
      if (!i.value.trim()) this.drop(f);
      else if (f === "doi" && cleanDoi(i.value) !== i.value) this.set(f, cleanDoi(i.value));
      else if (/\n\s*$/.test(i.value)) this.set(f, i.value.replace(/\s+$/, ""));
    };
    return i;
  }

  /** What Crossref says. */
  judge() {
    const h = this.host.now();
    if (!h) return;
    const { e } = h, r = resultFor(e), doi = cleanDoi(e.fields.doi), told = JSON.stringify([r, doi]);
    if (told === this.told) return;
    this.told = told;
    const line = (cls: string, ...kids: (Node | string)[]) => el("p", cls, ...kids);
    const act = (t: string, f: () => void) => { const b = el("button", "act", t); b.type = "button"; b.onclick = f; return b; };
    const now = (f: (e: Entry) => Promise<void>) => () => { const n = this.host.now(); if (n) void f(n.e); };
    const open = () => { const a = el("a", "act", "Open the article"); a.href = `https://doi.org/${encodeURI(doi)}`; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
    const work = (w: Work) => el("span", "work", `“${w.title}”, ${w.authors.length ? `${w.authors[0].split(",")[0]}${w.authors.length > 1 ? " et al." : ""}, ` : ""}${w.years[0] ?? ""}`);
    const none = () => line("quiet", "Crossref has no certain match for this title, author and year.");
    const find = () => act("Find the right DOI", now(search));
    const row = (d: Difference) => el("div", "diff", el("span", "what", nameOf(d.field).split(",")[0]), el("span", "theirs", ...(d.field === "author" ? d.theirs.split("\n").map((a) => el("span", "who", a)) : [d.theirs])), act("Use", () => this.set(d.field, d.theirs, "input")));
    this.verdict.dataset.state = r.state === "checked" ? (r.differs.length ? "differs" : "good") : r.state;
    this.verdict.replaceChildren(...((): Node[] => {
      switch (r.state) {
        case "nodoi": return [line("", "No DOI yet. ", act("Find it on Crossref", now(search)))];
        case "unchecked": return [line("", act("Check with Crossref", now(check)), open())];
        case "busy": return [line("quiet", "Asking Crossref…")];
        case "failed": return [line("bad", `${r.why} `, act("Try again", now(check)))];
        case "unregistered": return [line("bad", "This DOI doesn’t exist. ", ...(r.tried ? [] : [find()])), ...(r.tried ? [none()] : [])];
        case "elsewhere": return [line("", "This DOI is real, but Crossref doesn’t hold its details, so the rest can’t be compared. ", open())];
        case "nomatch": return [line("", "Crossref has no certain match, so this may not have a DOI there.")];
        case "found": return [line("", doi ? "Crossref lists this work as:" : "Found on Crossref:"), line("", work(r.work)), line("", el("span", "doi", r.work.doi), act("Use this DOI", () => { this.set("doi", r.work.doi, "input"); now(check)(); }))];
        case "wrong": return [line("bad", "This DOI belongs to something else:"), line("", work(r.work)), r.tried ? none() : line("", find())];
        case "checked": return [
          line(r.differs.length ? "bad" : "good", r.differs.length ? "Crossref has something different:" : "Matches Crossref", ...(r.differs.length ? [] : [open()])), ...r.differs.map(row),
          ...(r.adds.length ? [line("quiet", "Crossref also has:"), ...r.adds.map(row)] : []), ...(r.differs.length ? [line("", open())] : []),
        ];
      }
    })());
  }
}
