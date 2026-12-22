/** Reads .bib files. Positions are kept so an entry can be edited where it lives. */
export interface Entry { key: string; type: string; from: number; to: number; fields: Record<string, string>; spans: Record<string, FieldSpan> }
/** Where a field is written. `from` to `to` is inside its brackets or quotes; with `how` empty (a bare word, or pieces joined by #) it is all of it. */
export interface FieldSpan { at: number; from: number; to: number; end: number; how: "{" | '"' | "" }

function group(s: string, i: number): number {
  let depth = 0;
  for (; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i + 1;
  }
  return -1;
}
const MONTHS: Record<string, string> = { jan: "Jan.", feb: "Feb.", mar: "Mar.", apr: "Apr.", may: "May", jun: "Jun.", jul: "Jul.", aug: "Aug.", sep: "Sep.", oct: "Oct.", nov: "Nov.", dec: "Dec." };

let lastText = "", last: Entry[] = [];
export function readBib(s: string): Entry[] {
  if (s === lastText) return last;
  const out: Entry[] = [], strings: Record<string, string> = { ...MONTHS };
  const re = /@(\w+)\s*\{/g;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const open = m.index + m[0].length - 1, end = group(s, open), type = m[1].toLowerCase();
    if (end < 0) continue;
    re.lastIndex = end;
    if (type === "comment" || type === "preamble") continue;
    let i = open + 1, key = "";
    if (type !== "string") { const k = /^\s*([^,\s}]+)\s*,?/.exec(s.slice(i, end)); if (!k) continue; key = k[1]; i += k[0].length; }
    const fields: Record<string, string> = {}, spans: Record<string, FieldSpan> = {};
    for (;;) {
      const f = /^[\s,]*([\w-]+)\s*=\s*/.exec(s.slice(i, end - 1));
      if (!f) break;
      const at = i + f[0].search(/[\w-]/);
      i += f[0].length;
      const start = i;
      let value = "", pieces = 0;
      for (;;) {
        pieces++;
        if (s[i] === "{") { const e = group(s, i); if (e < 0) { i = end; break; } value += s.slice(i + 1, e - 1); i = e; }
        else if (s[i] === '"') { let e = i + 1, d = 0; while (e < end && (s[e] !== '"' || d)) { if (s[e] === "\\") e++; else if (s[e] === "{") d++; else if (s[e] === "}") d--; e++; } value += s.slice(i + 1, e); i = e + 1; }
        else { const w = /^[^\s,#}]+/.exec(s.slice(i, end))?.[0]; if (!w) break; value += strings[w.toLowerCase()] ?? w; i += w.length; }
        const join = /^\s*#\s*/.exec(s.slice(i, end));
        if (!join) break;
        i += join[0].length;
      }
      const whole = pieces === 1 && (s[start] === "{" || s[start] === '"');
      fields[f[1].toLowerCase()] = value.replace(/\s+/g, " ").trim();
      spans[f[1].toLowerCase()] = whole ? { at, from: start + 1, to: i - 1, end: i, how: s[start] as "{" } : { at, from: start, to: i, end: i, how: "" };
    }
    if (type === "string") { for (const k in fields) strings[k] = fields[k]; } else out.push({ key, type, from: m.index, to: end, fields, spans });
  }
  lastText = s; last = out;
  return out;
}

interface Name { first: string; last: string }
export function names(s: string): Name[] {
  const out: string[] = [];
  let d = 0, a = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === "{") d++; else if (s[i] === "}") d--; else if (!d && /^\sand\s/i.test(s.slice(i, i + 5))) { out.push(s.slice(a, i)); a = i + 5; i += 4; } }
  out.push(s.slice(a));
  return out.map((n) => n.trim()).filter(Boolean).map((n) => {
    if (n.startsWith("{") && group(n, 0) === n.length) return { first: "", last: n };
    const c = n.split(/\s*,\s*/);
    if (c.length > 1) return { last: c[0], first: c[c.length - 1] };
    const w = n.split(" ");
    let k = w.length - 1;
    while (k > 1 && /^[a-z]/.test(w[k - 1])) k--;
    return { first: w.slice(0, k).join(" "), last: w.slice(k).join(" ") };
  });
}
const who = (e: Entry) => names(e.fields.author ?? e.fields.editor ?? e.fields.organization ?? e.fields.institution ?? "");
export const yearOf = (e: Entry) => e.fields.year ?? /^\d{4}/.exec(e.fields.date ?? "")?.[0] ?? "n.d.";
/** “Smith and Jones”, or “Smith et al.” */
export function shortNames(e: Entry): string {
  const n = who(e);
  if (!n.length) return e.fields.title ?? e.key;
  if (n.length > 2 || n.some((x) => x.last === "others")) return `${n[0].last} et al.`;
  return n.map((x) => x.last).join(" and ");
}
export const sortKey = (e: Entry) => `${who(e).map((n) => n.last).join(" ") || e.fields.title || e.key} ${yearOf(e)}`.replace(/[{}\\]/g, "").toLowerCase();

/** The entry as LaTeX text, laid out as a reference. */
export function reference(e: Entry): string {
  const f = e.fields, initials = (s: string) => s.split(/[\s~]+/).filter(Boolean).map((w) => w.split("-").map((p) => (/^[{\\]/.test(p) ? p : `${p[0]}.`)).join("-")).join(" ");
  const n = who(e), full = n.map((x) => (x.last === "others" ? "et al." : `${initials(x.first)} ${x.last}`.trim()));
  const by = full.length > 6 ? `${full[0]} et al.` : full.length > 2 ? `${full.slice(0, -1).join(", ")}${full.at(-1) === "et al." ? " " : ", and "}${full.at(-1)}` : full.join(full.at(-1) === "et al." ? " " : " and ");
  const where = f.journal ?? f.journaltitle ?? f.booktitle, book = !where && /book|thesis|report|proceedings|manual/.test(e.type);
  const pages = f.pages?.replace(/-+/g, "--");
  const rest = [
    where && `${f.booktitle ? "in " : ""}\\emph{${where}}`, f.volume && `vol. ${f.volume}`, (f.number ?? f.issue) && `no. ${f.number ?? f.issue}`,
    pages && `${/--|,/.test(pages) ? "pp." : "p."} ${pages}`, f.edition && `${f.edition} ed.`, f.publisher ?? f.school ?? (n.length && f.author ? f.institution : undefined), !where && f.eprint && `arXiv:${f.eprint}`, f.howpublished, yearOf(e),
  ].filter(Boolean).join(", ");
  const title = f.title ? (book ? `\\emph{${f.title}}, ` : `“${f.title}${/[?!.]$/.test(f.title) ? "" : ","}” `) : "";
  return `${by ? `${by}, ` : ""}${title}${rest}.`;
}
