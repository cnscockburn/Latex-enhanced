/** How citations, cross-references, author lines and maths read outside LaTeX. */
import { closeBrace, expand, type Doc, type Obj } from "./parse";

/** How a citation prints: the linked part, and any brackets around it. */
export function citeText(keys: string[], src: string, d: Doc): { text: string; before: string; after: string; missing: boolean } {
  const m = /^\\([a-zA-Z]+)\*?((?:\[[^\]]*\])*)/.exec(src), cmd = (m?.[1] ?? "").toLowerCase(), opts = [...(m?.[2] ?? "").matchAll(/\[([^\]]*)\]/g)].map((x) => x[1].replaceAll("~", " "));
  const post = opts.at(-1) ?? "", pre = opts.length > 1 ? opts[0] : "";
  let missing = false;
  const who = keys.map((k) => { const b = d.bib.get(k); if (!b) missing = true; const l = b && /^(.*?)\((.*?)\)/.exec(b.label); return { k: k || "?", label: b?.label, name: b?.entry && d.numeric ? "" : l?.[1].trim(), year: l?.[2] }; });
  if (cmd === "citeauthor" || cmd === "citeyear" || cmd === "citeyearpar") {
    const t = who.map((w) => (cmd === "citeauthor" ? w.name : w.year) || w.label || w.k).join("; ");
    return { text: t, before: "", after: "", missing };
  }
  const after = post ? `, ${post}` : "";
  if (d.numeric) return { text: who.map((w, i) => `[${w.label ?? w.k}${i === who.length - 1 ? after : ""}]`).join(", "), before: pre ? `${pre} ` : "", after: "", missing };
  if (/^(citet|textcite)/.test(cmd) || (cmd === "cite" && d.textual)) return { text: who.map((w) => (w.name ? `${w.name} (${w.year}${after})` : w.label ?? w.k)).join("; "), before: "", after: "", missing };
  return { text: who.map((w) => (w.name ? `${w.name} ${w.year}` : w.label ?? w.k)).join("; "), before: `(${pre ? `${pre} ` : ""}`, after: `${after})`, missing };
}

export function refText(o: Pick<Obj, "keys">, cmd: string, d: Doc): { text: string; missing: boolean } {
  const n = o.keys?.map((k) => d.labels.get(k)) ?? [];
  const t = n.map((x, i) => x ?? o.keys![i]).join(", ") || "?", name = d.names.get(o.keys?.[0] ?? "") ?? "", many = n.length > 1 ? "s" : "";
  const text = cmd.startsWith("\\eqref") ? `(${t})` : /^\\([cC]|auto)ref/.test(cmd) && name ? `${cmd.startsWith("\\cref") ? name.toLowerCase() : name}${many} ${t}` : t;
  return { text, missing: !n.length || n.some((x) => x === undefined) };
}

/** Words a new paper starts with until its own are written. They would print, so they are shown as gaps and Export lists them. */
export const unfilled = (t: string) => /^\s*Untitled\s*$|Your department and institution|Your university|\[name\]/.test(t);
/** Author names, and affiliations, from the many ways templates write them. Thanks notes stay in the source. */
export function byline(src: string): { people: string[]; places: string[] } {
  let s = src.replace(/(?<!\\)%.*\n?\s*/g, "");
  const places: string[] = [], people: string[] = [];
  const pull = (re: RegExp, into: string[] | null) => { for (let m = re.exec(s); m; m = re.exec(s)) { const a = m.index + m[0].length, b = closeBrace(s, a); if (b < 0) break; into?.push(s.slice(a + 1, b - 1).replace(/\\\\/g, ", ").trim()); s = s.slice(0, m.index) + s.slice(b); } };
  pull(/\\(thanks|footnote|IEEEmembership|orcid|orcidlink|email)\s*(?=\{)/, null);
  pull(/\\IEEEauthorblockA\s*(?=\{)/, places);
  pull(/\\(affil|affiliation|institute)\s*(?:\[[^\]]*\])?(?=\{)/, places);
  pull(/\\IEEEauthorblockN\s*(?=\{)/, people);
  if (!people.length) for (const p of s.split(/\\(?:and|And|AND)\b/)) { const [name, ...rest] = p.split("\\\\").map((x) => x.trim()); if (name) people.push(name); const r = rest.filter(Boolean).join(", "); if (r) places.push(r); }
  return { people: people.filter(Boolean), places: places.filter(Boolean) };
}

/** The formula alone, in what a maths renderer knows: no delimiters or labels, and the simpler environments. */
export function mathSource(src: string): string {
  return src
    .replace(/(?<!\\)%.*\n?/g, "")
    .replace(/\\ensuremath\b\s*/g, "").replace(/\\label\{[^}]*\}|\\(nonumber|notag)\b/g, "")
    .replace(/^\s*(\$\$?|\\\[|\\\()|(\$\$?|\\\]|\\\))\s*$/g, "")
    .replace(/\\(begin|end)\{(equation|displaymath|math|multline)\*?\}/g, "")
    .replace(/\\(begin|end)\{(align|eqnarray|flalign)\*?\}/g, "\\$1{aligned}")
    .replace(/\\(begin|end)\{alignat\*?\}(\{\d+\})?/g, "\\$1{aligned}")
    .replace(/\\(begin|end)\{gather\*?\}/g, "\\$1{gathered}")
    .trim();
}
/** The formula with the paper's own commands written out, for somewhere that hasn't got them. */
export function spelled(src: string, d: Doc): string {
  let s = src;
  for (const x of d.macros.matchAll(/\\DeclareMathOperator(\*?)\s*\{?\\([a-zA-Z]+)\}?\s*\{([^{}]*)\}/g)) s = s.replace(new RegExp(`\\\\${x[2]}(?![a-zA-Z])`, "g"), () => `\\operatorname${x[1]}{${x[3]}}`);
  // A command can stand for others, but not for ever.
  for (let n = 0; n < 200 && s.length < 20000; n++) {
    let hit = false;
    for (const m of s.matchAll(/\\([a-zA-Z]+)/g)) {
      const def = d.defs.get(m[1]);
      if (!def || (m[1] === "implies" || new RegExp(`\\\\${m[1]}(?![a-zA-Z])`).test(def.body))) continue;
      let to = m.index + m[0].length;
      const start = to;
      if (def.opt !== undefined && s[to] === "[") to = closeBrace(s, to, s.length, "[", "]");
      for (let k = def.opt === undefined ? 0 : 1; k < def.nargs && to > 0; k++) {
        while (s[to] === " ") to++;
        // One letter will do where braces are left out.
        if (s[to] !== "{") { const one = /^(\\[a-zA-Z]+|\S)/.exec(s.slice(to))?.[0]; if (!one) { to = -1; break; } s = `${s.slice(0, to)}{${one}}${s.slice(to + one.length)}`; }
        to = closeBrace(s, to);
      }
      if (to < start) continue;
      const body = expand(s.slice(m.index, to).replace(/\}\s+\{/g, "}{"), d);
      if (body === null) continue;
      const after = s.slice(to);
      s = s.slice(0, m.index) + body.replace(/^\\ensuremath\{([\s\S]*)\}$/, "$1") + (/\\[a-zA-Z]+$/.test(body) && /^[a-zA-Z]/.test(after) ? " " : "") + after; hit = true;
      break;
    }
    if (!hit) break;
  }
  return s;
}
