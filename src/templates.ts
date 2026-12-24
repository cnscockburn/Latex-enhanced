/** The formats a new paper can start from. Each is ordinary LaTeX in src/templates, with a picture of its printed page beside it. */
import { fileStem } from "./pictures";
import { safe } from "./piece";

export interface Template { id: string; name: string; group: string; /** What it looks like, and what it is for. */ about: string; /** What the title is called here. */ title: string; sample: string; files: [string, string][]; pages: string[] }
const texts = import.meta.glob<string>("./templates/**/*.tex", { query: "?raw", import: "default", eager: true });
const shots = import.meta.glob<string>("./templates/previews/*.png", { query: "?url", import: "default", eager: true });
const make = (id: string, name: string, group: string, about: string, sample: string, title = "Title"): Template => {
  const at = `./templates/${id}`, many = Object.keys(texts).filter((p) => p.startsWith(`${at}/`));
  return { id, name, group, about, sample, title, files: many.length ? many.map((p) => [p.slice(at.length + 1), texts[p]]) : [["main.tex", texts[`${at}.tex`]]], pages: Object.keys(shots).filter((p) => p.startsWith(`./templates/previews/${id}-`)).sort().map((p) => shots[p]) };
};
const P = "Papers", J = "For a journal", O = "Other documents";
export const templates: Template[] = [
  make("essay", "Essay", P, "One narrow column in Palatino, with section numbers in the margin. For essays and other long reading.", "How Skills Fade Without Practice"),
  make("columns", "Two columns", P, "Two columns in Charter, with sans serif headings and a blue rule. For preprints and conference papers.", "Spaced Practice and Long-Term Memory"),
  make("classic", "Classic", P, "Latin Modern with wide margins, the standard LaTeX look. For mathematics and physics.", "Fitting a Line by Least Squares"),
  make("ieee", "IEEE", J, "The IEEE’s own two-column class, for its journals and transactions.", "Optimal Control of a Linear System"),
  make("elsevier", "Elsevier", J, "Elsevier’s own class, in its layout for review. The published version will look different.", "Reaction Rates at Low Temperature"),
  make("apa", "APA 7", J, "A manuscript in APA style, double spaced with a title page. For psychology, education and the social sciences.", "Trust in Automated Advice"),
  make("report", "Report", O, "A full colour title page, then plain pages with a wide left margin. For reports with findings and recommendations.", "Reducing Response Times"),
  make("thesis", "Thesis", O, "Large chapter numbers and wide line spacing. Each chapter is its own file, so chapters are easy to reorder.", "How Experts Come to Trust Automation"),
  make("notes", "Lecture notes", O, "Libertinus, with green labels for theorems, definitions and examples. For teaching or study.", "Notes on Real Analysis"),
  make("letter", "Letter", O, "A single page with your name at the top. For cover letters and other formal letters.", "Our submission to your journal", "Subject"),
];
/** Where the writing starts: the first empty place. */
export const firstGap = (doc: string) => { const m = /(\\begin\{abstract\}|\\abstract\{)\n(?=\n)|\\(section|chapter)\*?\{[^}\n]*\}\n(\\label\{[^}\n]*\}\n)?\n(?=\n|$|\\chapter|[\ue000-\ue003])|^Dear .*\n\n(?=\n)/m.exec(doc); return m ? m.index + m[0].length : null; };
export const folderFor = (title: string) => fileStem(title.toLowerCase()).slice(0, 48).replace(/-+$/, "") || "new-paper";
/** The files of a new paper. Example text is left in only if asked for. */
export function start(t: Template, o: { title: string; author: string; example: boolean }): Map<string, string> {
  const say = (s: string, none: string) => safe(s.trim().replace(/\s+/g, " ")) || none;
  return new Map(t.files.map(([path, raw]) => {
    let s = raw.replaceAll("\r\n", "\n");
    s = o.example ? s.replace(/^%%(example|end)\n/gm, "") : s.replace(/^%%example\n[\s\S]*?^%%end\n/gm, "\n").replace(/\n{3,}(?=\\end\{document\})/, "\n\n\n").replace(/(\\label\{ch:.*\})\s+$/, "$1\n\n");
    if (!o.example) s = s.replace("Dear Dr Patel,", "Dear [name],");
    return [path, s.replaceAll("@title@", () => say(o.title, "Untitled")).replaceAll("@author@", () => say(o.author, ""))];
  }));
}

/** What another kind of file says about itself, as LaTeX. */
export interface Filling { title: string; authors: string[]; places: string[]; whose?: string[]; date: string; abstract: string; keywords: string; body: string; packages: string[]; cites: boolean; /** The entries for refs.bib. */ bib: string }
/** Formats that suit writing brought in from elsewhere. */
export const fillable = templates.filter((t) => t.id !== "letter");
/** A paper in this format holding what was brought in. `at` is where the body starts in main.tex. */
export function fill(t: Template, x: Filling): { files: Map<string, string>; at: number; lost: { what: string; say: string }[] } {
  let s = start({ ...t, files: t.files.filter(([p]) => p === "main.tex") }, { title: "\ue010", author: "\ue011", example: false }).get("main.tex")!;
  const lost: { what: string; say: string }[] = [], mine = new Set(x.whose).size > 1 ? x.whose! : null, line = x.title.replace(/\\footnote\{(?:[^{}]|\{[^{}]*\})*\}|\\\\\n?/g, " ").trim() || "Untitled";
  // A format with a title block of its own has no table for \and to divide.
  const all = mine ? [...new Set(mine.filter(Boolean))] : x.places;
  // One line under several names can't show who is where, so it says.
  const places = all.map((p) => (mine ? `${p} (${x.authors.filter((_, i) => mine[i] === p).join(", ")})` : p)).join(mine ? "; " : ", ");
  const block = /^(ieee|apa)$/.test(t.id) || /\\preauthor|\\renewcommand\{?\\maketitle/.test(s), apart = !block && !!mine;
  const who = t.id === "elsevier" ? x.authors.join("}\n\\author{") : apart ? x.authors.map((a, i) => (mine![i] ? `${a}\\\\ ${mine![i]}` : a)).join(" \\and ") : block || places ? x.authors.join(", ").replace(/, ([^,]*)$/, x.authors.length > 2 ? ", and $1" : " and $1") : x.authors.join(" \\and ");
  s = s.replaceAll("\ue010", () => line).replaceAll("\ue011", () => who);
  if (places) {
    if (t.id === "apa") s = s.replace(/\\affiliation\{[^}]*\}/, () => `\\affiliation{${places}}`);
    else if (t.id === "elsevier" && mine) { let n = 0; s = s.replace(/^\\author\{/gm, (m) => { const p = mine[n++]; return p ? `\\author[${all.indexOf(p) + 1}]{` : m; }).replace(/(\\author(?:\[\d+\])?\{.*\}\n)(?!\\author)/, (_, a: string) => a + all.map((p, i) => `\\affiliation[${i + 1}]{organization={${p}}}\n`).join("")); }
    else if (t.id === "elsevier") s = s.replace(/(\\author\{.*\}\n)(?!\\author)/, (_, a: string) => `${a}\\affiliation{organization={${places}}}\n`);
    else if (/^(ieee|thesis)$/.test(t.id)) lost.push({ what: "The affiliation", say: "isn’t shown in this format" });
    else if (!apart) s = s.replace(/^\\author\{(.*)\}$/m, (_, a: string) => `\\author{${a}\\\\ ${places}}`);
  }
  if (x.date) s = s.replace("\\date{\\today}", () => `\\date{${x.date}}`);
  let from = s.indexOf("\\begin{document}");
  const own = /^\\(section|chapter|input)\b/m.exec(s.slice(from))!, end = s.indexOf("\\end{document}");
  from += own.index;
  let top = s.slice(0, from), key = x.keywords;
  const keys = /\\begin\{(IEEEkeywords|keyword)\}\n+\\end\{\1\}\n*/;
  top = top.replace(/\\begin\{abstract\}\n+\\end\{abstract\}\n*|\\abstract\{\n+\}\n*/, (m) => (x.abstract ? (m.startsWith("\\abstract") ? `\\abstract{\n${x.abstract}\n}\n\n` : `\\begin{abstract}\n${x.abstract}\n\\end{abstract}\n\n`) : ""));
  if (keys.test(top)) { top = top.replace(keys, (_, n: string) => (key ? `\\begin{${n}}\n${n === "keyword" ? key.replace(/,\s*/g, " \\sep ") : key}\n\\end{${n}}\n\n` : "")); key = ""; }
  let lead = "";
  if (x.abstract && !top.includes(x.abstract)) lead += /^(columns|thesis)$/.test(t.id) ? `\\${t.id === "thesis" ? "chapter" : "section"}*{Abstract}\n\n${x.abstract}\n\n` : `\\begin{abstract}\n${x.abstract}\n\\end{abstract}\n\n`;
  if (key) lead += `\\noindent\\textbf{Keywords:} ${key}\n\n`;
  const style = t.id === "ieee" ? "IEEEtran" : t.id === "elsevier" ? "elsarticle-harv" : t.id === "apa" ? "apalike" : "plainnat", refs = x.bib.trim() ? `\n\\bibliographystyle{${style}}\n\\bibliography{refs}\n` : "";
  // Before hyperref, which wants to be last.
  const has = new Set([...top.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]*)\}/g)].flatMap((m) => m[1].split(",").map((k) => k.trim()))), want = [...x.packages.filter((p) => !has.has(p)), ...(x.cites && t.id !== "ieee" && t.id !== "elsevier" ? ["natbib"] : [])], opts: Record<string, string> = { ulem: "[normalem]", natbib: "[round]" };
  if (want.length) { const lines = want.map((p) => `\\usepackage${opts[p] ?? ""}{${p}}\n`).join(""), h = top.search(/^\\usepackage(\[[^\]]*\])?\{hyperref\}|^\\hypersetup/m), d = top.indexOf("\\begin{document}"), at = h >= 0 ? h : d; top = top.slice(0, at) + lines + top.slice(at); }
  top += lead;
  return { files: new Map([["main.tex", `${top}${x.body}\n${refs}\n${s.slice(end)}`], ...(refs ? [["refs.bib", `${x.bib.trim()}\n`] as [string, string]] : [])]), at: top.length, lost };
}
