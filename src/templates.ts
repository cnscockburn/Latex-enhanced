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
    return [path, s.replaceAll("@title@", () => say(o.title, "Untitled")).replaceAll("@author@", () => say(o.author, ""))];
  }));
}
