/** Reads a table out of whatever was copied: a spreadsheet, a web page, Word, Markdown, CSV or LaTeX. */
import { readGrid } from "./grid";
import { safe } from "./piece";

/** Cells as LaTeX. Null if what was copied isn't a table. */
export function readTable(html: string, text: string): string[][] | null {
  const plain = text.replace(/\r\n?/g, "\n").replace(/^\n+|\s+$/g, "");
  return fromLatex(plain) ?? fromHtml(html) ?? fromMarkdown(plain) ?? fromTabs(plain) ?? fromCommas(plain);
}
const even = (rows: string[][]): string[][] | null => {
  const wide = Math.max(0, ...rows.map((r) => r.length)), kept = rows.filter((r) => r.some((c) => c));
  return kept.length && wide ? kept.map((r) => [...r, ...Array<string>(wide - r.length).fill("")]) : null;
};
function fromLatex(t: string): string[][] | null {
  if (!/\\begin\{(tabular|longtable)/.test(t)) return null;
  const g = readGrid(t);
  return g && even(g.rows.map((r) => r.cells.map((c) => t.slice(c.from, c.to))));
}
/** Only when the table is what was copied, not a page that happens to have one in it. */
function fromHtml(html: string): string[][] | null {
  if (!/<table/i.test(html) || typeof DOMParser === "undefined") return null;
  const d = new DOMParser().parseFromString(html, "text/html"), tables = [...d.querySelectorAll("table")].filter((t) => !t.parentElement?.closest("table"));
  if (tables.length !== 1) return null;
  const outside = d.body.cloneNode(true) as HTMLElement;
  outside.querySelectorAll("table, style, script").forEach((n) => n.remove());
  if ((outside.textContent ?? "").trim().length > 200) return null;
  const rows: string[][] = [], down: (string | undefined)[][] = [];
  tables[0].querySelectorAll("tr").forEach((tr, r) => {
    const row: string[] = [];
    for (const c of tr.children) {
      if (!/^T[DH]$/.test(c.tagName)) continue;
      while (down[r]?.[row.length] !== undefined) row.push("");
      const wide = Math.min(30, Number(c.getAttribute("colspan")) || 1), tall = Math.min(200, Number(c.getAttribute("rowspan")) || 1), at = row.length;
      for (let i = 0; i < wide; i++) { row.push(i ? "" : words(c)); for (let j = 1; j < tall; j++) (down[r + j] ??= [])[at + i] = ""; }
    }
    rows.push(row);
  });
  return even(rows);
}
const WRAP: Record<string, string> = { B: "textbf", STRONG: "textbf", I: "emph", EM: "emph", SUP: "textsuperscript", SUB: "textsubscript", CODE: "texttt" };
function words(n: Element): string {
  const walk = (x: Node): string => {
    if (x.nodeType === 3) return safe((x.textContent ?? "").replace(/\s+/g, " "));
    if (!(x instanceof Element) || /^(STYLE|SCRIPT)$/.test(x.tagName)) return "";
    if (x.tagName === "BR") return " ";
    const inner = [...x.childNodes].map(walk).join(""), w = WRAP[x.tagName];
    return w && inner.trim() ? `\\${w}{${inner.trim()}}` : /^(P|DIV)$/.test(x.tagName) ? `${inner} ` : inner;
  };
  return [...n.childNodes].map(walk).join("").replace(/[\s\u00a0]+/g, " ").trim();
}
function fromMarkdown(t: string): string[][] | null {
  const lines = t.split("\n").map((l) => l.trim());
  if (lines.length < 2 || !/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(lines[1]) || !lines.every((l) => l.includes("|"))) return null;
  const cells = (l: string) => l.replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
  const latex = (c: string) => (c.match(/\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|[^*`]+|[*`]/g) ?? []).map((x) => (/^\*\*.+\*\*$/.test(x) ? `\\textbf{${safe(x.slice(2, -2))}}` : /^\*.+\*$/.test(x) ? `\\emph{${safe(x.slice(1, -1))}}` : /^`.+`$/.test(x) ? `\\texttt{${safe(x.slice(1, -1))}}` : safe(x))).join("");
  return even([lines[0], ...lines.slice(2)].map((l) => cells(l).map(latex)));
}
/** Splits on a character, leaving “quoted, parts” whole. */
function split(t: string, by: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) { if (c !== '"') cell += c; else if (t[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === by || c === "\n") { rows.at(-1)!.push(cell); cell = ""; if (c === "\n") rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.map((r) => r.map((c) => safe(c.trim().replace(/\s*\n\s*/g, " "))));
}
const fromTabs = (t: string) => (t.includes("\t") ? even(split(t, "\t")) : null);
function fromCommas(t: string): string[][] | null {
  for (const by of [",", ";"]) {
    const rows = split(t, by), wide = rows[0].length;
    // Sentences have commas too, so every line must have the same few, and the cells must be short.
    if (rows.length > 1 && wide > 1 && rows.every((r) => r.length === wide) && rows.flat().every((c) => c.length < 60) && (wide > 2 || rows.flat().some((c) => isNumber(c)))) return even(rows);
  }
  return null;
}
export const isNumber = (c: string) => /^\$?[-+−–]?[£$€]?\d[\d, ]*(\.\d+)?\s*(\\?%|\\,?[a-z]+)?\$?$|^[-+−]?\.\d+$/i.test(c.trim());
/** Which way each column should line up: numbers to the right. */
export const aligns = (rows: string[][]): ("l" | "r")[] => (rows[0] ?? []).map((_, c) => { const x = rows.slice(1).map((r) => r[c]).filter(Boolean); return x.length && x.filter(isNumber).length >= x.length * 0.7 ? "r" : "l"; });
/** The same cells for other programs to read. */
export const asTabs = (rows: string[][]) => rows.map((r) => r.map((c) => (/["\t\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join("\t")).join("\n");
