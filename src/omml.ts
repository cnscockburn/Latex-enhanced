/** Formulas as Word writes them, from the MathML the page is drawn with, so they can be edited in Word. Pure. */
import { esc, kids, inner, readXml, type Node } from "./xml";

const BIG = /^[∑∏∐⋃⋂⨁⨂⨀⋁⋀∫∬∭∮⨆⨄]$/, LIMIT = /^(lim|max|min|sup|inf|arg\s?max|arg\s?min|det|gcd|Pr|lim\s?sup|lim\s?inf)$/, STOP = /^[=<>≤≥≈≡∼≃≠∝→⇒⇔∈,;.:]$/, PLUS = /^[+−±]$/;
const ACCENT: Record<string, string> = { "ˆ": "\u0302", "^": "\u0302", "˜": "\u0303", "~": "\u0303", "˙": "\u0307", "¨": "\u0308", "ˇ": "\u030c", "˘": "\u0306", "´": "\u0301", "`": "\u0300", "→": "\u20d7", "⃗": "\u20d7", "¯": "\u0305", "‾": "\u0305" };
const run = (t: string, how = "") => (t ? `<m:r>${how ? `<m:rPr>${how}</m:rPr>` : ""}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t xml:space="preserve">${esc(t)}</m:t></m:r>` : "");
const UP = '<m:sty m:val="p"/>', box = (n: string, x: string) => `<m:${n}>${x || run("\u200b")}</m:${n}>`;
const text = (n: Node | undefined) => (n ? inner(n).trim() : ""), bare = (n: Node | undefined): Node | undefined => { let x = n; while (x && /^(mrow|mstyle|mpadded)$/.test(x.name) && kids(x).length === 1) x = kids(x)[0]; return x; };
const isMo = (n: Node | undefined, re: RegExp) => n?.name === "mo" && re.test(text(n));
/** A big operator, with or without its limits. */
const big = (n: Node | undefined): Node | null => { const x = bare(n); if (!x) return null; if (isMo(x, BIG)) return x; return /^(msub|msup|msubsup|munder|mover|munderover)$/.test(x.name) && isMo(bare(kids(x)[0]), BIG) ? x : null; };

function row(l: Node[]): string {
  let out = "";
  for (let i = 0; i < l.length; i++) {
    const n = l[i], op = big(n);
    if (op) {
      // What it adds up goes inside it, as far as the next sign that ends it.
      let j = i + 1;
      while (j < l.length && !isMo(l[j], STOP) && !(isMo(l[j], PLUS) && j > i + 1)) j++;
      out += nary(op, l.slice(i + 1, j)); i = j - 1; continue;
    }
    if (l[i + 1]?.name === "mo" && text(l[i + 1]) === "\u2061") {
      let j = i + 2;
      while (l[j]?.name === "mspace") j++;
      const arg = l[j]; i = arg && !isMo(arg, STOP) ? j : j - 1;
      out += `<m:func>${box("fName", one(n, true))}${box("e", arg && i === j ? one(arg) : "")}</m:func>`; continue;
    }
    out += one(n);
  }
  return out;
}
function nary(n: Node, of: Node[]): string {
  const k = kids(n), alone = n.name === "mo", sign = alone ? text(n) : text(bare(k[0])), low = /^(msub|munder)$/.test(n.name) ? k[1] : /over$|subsup$/.test(n.name) ? k[1] : undefined, high = /^(msup|mover)$/.test(n.name) ? k[1] : /over$|subsup$/.test(n.name) ? k[2] : undefined;
  return `<m:nary><m:naryPr><m:chr m:val="${esc(sign)}"/><m:limLoc m:val="${/^mu|^mo/.test(n.name) && !alone ? "undOvr" : "subSup"}"/>${low ? "" : '<m:subHide m:val="1"/>'}${high ? "" : '<m:supHide m:val="1"/>'}</m:naryPr><m:sub>${low ? one(low) : ""}</m:sub><m:sup>${high ? one(high) : ""}</m:sup>${box("e", row(of))}</m:nary>`;
}
function fenced(l: Node[]): string | null {
  const a = l[0], z = l.at(-1);
  if (l.length < 2 || !isFence(a, "prefix") || !isFence(z, "postfix")) return null;
  // Bars between them that stretch too, as in a set.
  const parts: Node[][] = [[]];
  for (const n of l.slice(1, -1)) if (n.name === "mo" && n.at.stretchy === "true" && (n.at.fence === "true" || n.at.form === "infix") && /^[|∣‖]$/.test(text(n))) parts.push([]); else parts.at(-1)!.push(n);
  return `<m:d><m:dPr><m:begChr m:val="${esc(text(a))}"/>${parts.length > 1 ? '<m:sepChr m:val="|"/>' : ""}<m:endChr m:val="${esc(text(z))}"/></m:dPr>${parts.map((p) => box("e", row(p))).join("")}</m:d>`;
}
const isFence = (n: Node | undefined, form: string) => n?.name === "mo" && n.at.fence === "true" && n.at.form === form && n.at.stretchy === "true";
function one(n: Node, name = false): string {
  const k = kids(n), t = text(n);
  switch (n.name) {
    case "mi": return run(t, [...t].length > 1 || name ? UP : n.at.mathvariant === "normal" ? UP : "");
    case "mn": return run(t);
    case "mo": return t === "\u2061" || t === "\u2062" || t === "\u2063" ? "" : run(t);
    case "mtext": case "ms": return run(inner(n), "<m:nor/>");
    case "mspace": { const w = Number.parseFloat(n.at.width ?? "0") / (/pt$/.test(n.at.width ?? "") ? 10 : 1); return w >= .8 ? run("\u2003".repeat(Math.min(4, Math.round(w)))) : w >= .2 ? run("\u2005") : w > .1 ? run("\u2009") : ""; }
    case "mfrac": return `<m:f>${/^0/.test(n.at.linethickness ?? "") ? '<m:fPr><m:type m:val="noBar"/></m:fPr>' : ""}${box("num", one(k[0]))}${box("den", one(k[1]))}</m:f>`;
    case "msqrt": return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${box("e", row(k))}</m:rad>`;
    case "mroot": return `<m:rad>${box("deg", one(k[1]))}${box("e", one(k[0]))}</m:rad>`;
    case "msub": return `<m:sSub>${box("e", one(k[0], name))}${box("sub", one(k[1]))}</m:sSub>`;
    case "msup": return `<m:sSup>${box("e", one(k[0], name))}${box("sup", one(k[1]))}</m:sSup>`;
    case "msubsup": return `<m:sSubSup>${box("e", one(k[0], name))}${box("sub", one(k[1]))}${box("sup", one(k[2]))}</m:sSubSup>`;
    case "mover": case "munder": {
      const over = n.name === "mover", s = text(k[1]), chr = k[1].name === "mo" ? s : "";
      if (over && (n.at.class === "tml-overline" || chr === "‾" || chr === "¯")) return `<m:bar><m:barPr><m:pos m:val="top"/></m:barPr>${box("e", one(k[0]))}</m:bar>`;
      if (!over && (n.at.class === "tml-underline" || /^[_‾̲]$/.test(chr))) return `<m:bar><m:barPr><m:pos m:val="bot"/></m:barPr>${box("e", one(k[0]))}</m:bar>`;
      if (over && ACCENT[chr]) return `<m:acc><m:accPr><m:chr m:val="${ACCENT[chr]}"/></m:accPr>${box("e", one(k[0]))}</m:acc>`;
      if (/^[⏟⏞⎵⎴←→↔]$/.test(chr)) return `<m:groupChr><m:groupChrPr><m:chr m:val="${chr}"/><m:pos m:val="${over ? "top" : "bot"}"/>${over ? '<m:vertJc m:val="bot"/>' : ""}</m:groupChrPr>${box("e", one(k[0]))}</m:groupChr>`;
      return over ? `<m:limUpp>${box("e", one(k[0], name))}${box("lim", one(k[1]))}</m:limUpp>` : `<m:limLow>${box("e", one(k[0], name || LIMIT.test(text(k[0]))))}${box("lim", one(k[1]))}</m:limLow>`;
    }
    case "munderover": return `<m:limUpp>${box("e", `<m:limLow>${box("e", one(k[0]))}${box("lim", one(k[1]))}</m:limLow>`)}${box("lim", one(k[2]))}</m:limUpp>`;
    case "mtable": {
      const rows = k.map((r) => kids(r)), cell = (c: Node) => row(kids(c)), wide = Math.max(1, ...rows.map((r) => r.length));
      // Lines set under each other keep the place they are lined up at.
      if (n.at.displaystyle === "true") return `<m:eqArr>${rows.map((r) => box("e", r.map((c, i) => (i % 2 ? run("&") : i ? run("&") : "") + cell(c)).join(""))).join("")}</m:eqArr>`;
      const jc = Array.from({ length: wide }, (_, i) => { const c = rows[0]?.[i]?.at.class ?? ""; return /left/.test(c) ? "left" : /right/.test(c) ? "right" : "center"; });
      return `<m:m><m:mPr><m:mcs>${jc.map((j) => `<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="${j}"/></m:mcPr></m:mc>`).join("")}</m:mcs></m:mPr>${rows.map((r) => `<m:mr>${Array.from({ length: wide }, (_, i) => box("e", r[i] ? cell(r[i]) : "")).join("")}</m:mr>`).join("")}</m:m>`;
    }
    case "menclose": return `<m:borderBox>${box("e", row(k))}</m:borderBox>`;
    case "mphantom": return `<m:phant><m:phantPr><m:show m:val="0"/></m:phantPr>${box("e", row(k))}</m:phant>`;
    case "annotation": case "annotation-xml": return "";
    default: return fenced(k) ?? row(k);
  }
}
/** `<m:oMath>` for a formula. Commas and full stops that end it stay with it. */
export function omml(mathml: string): string { const m = kids(readXml(mathml))[0]; return `<m:oMath>${fenced(kids(m)) ?? row(kids(m))}</m:oMath>`; }
