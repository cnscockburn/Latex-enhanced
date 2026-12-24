// Makes the docs site from docs/*.md: node tools/docs.mjs [folder], or npm run docs. It writes plain files with relative links,
// so the site works at any address. It stops if a link, heading or picture isn't there.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
const out = process.argv[2] ?? "site";
/** The pages in order, as they are listed at the side. */
const GROUPS = [
  ["", ["index"]],
  ["Start", ["install", "first-paper"]],
  ["Write", ["writing", "elements", "references"]],
  ["Shape and review", ["planning", "reviewing"]],
  ["Keep and share", ["versions", "export"]],
  ["Look up", ["shortcuts", "file-format", "safety", "problems"]],
];
const HOME = "Overview", order = GROUPS.flatMap(([, l]) => l), wrong = [];
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const curl = (t) => t.replace(/(^|[\s(])"/g, "$1“").replace(/"/g, "”").replace(/'/g, "’");
const KEYS = /^(Ctrl|Alt|Shift|Esc|Enter|Tab|Backspace|F\d+)(\+(Shift|Alt|[A-Z]|Enter))*$/;
const src = new Map(order.map((n) => [n, readFileSync(`docs/${n}.md`, "utf8").replace(/\r/g, "")]));
const titleOf = (n) => /^# (.+)$/m.exec(src.get(n))[1];
const heads = new Map(order.map((n) => [n, new Set([...src.get(n).matchAll(/^##+ (.+)$/gm)].map((m) => slug(m[1])))]));
for (const f of readdirSync("docs")) if (f.endsWith(".md") && !src.has(f.slice(0, -3))) wrong.push(`docs/${f} isn't listed in tools/docs.mjs`);

function words(t, page) {
  const kept = [], keep = (h) => `\u0001${kept.push(h) - 1}\u0001`;
  t = t.replace(/`` (.+?) ``|`([^`]+)`/g, (_, a, b) => { const c = a ?? b; return keep(KEYS.test(c) ? c.split("+").map((k) => `<kbd>${k}</kbd>`).join("+") : `<code>${esc(c)}</code>`); });
  t = esc(curl(t)).replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, say, to) => {
    if (!/^https:/.test(to)) {
      const [, name, at] = /^([a-z-]*)(?:\.md)?(?:#(.+))?$/.exec(to) ?? [], n = name || page;
      if (!src.has(n) || (at && !heads.get(n).has(at))) wrong.push(`docs/${page}.md: nothing at ${to}`);
      to = `${name ? `${name}.html` : ""}${at ? `#${at}` : ""}`;
    }
    return `<a href="${to}">${say}</a>`;
  }).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  return t.replace(/\u0001(\d+)\u0001/g, (_, i) => kept[i]);
}
function picture(alt, name, page, first) {
  for (const f of [`${name}.webp`, `${name}-dark.webp`]) if (!existsSync(`docs/pictures/${f}`)) wrong.push(`docs/${page}.md: no picture ${f}`);
  return `<picture><source srcset="pictures/${name}-dark.webp" media="(prefers-color-scheme: dark)"><img src="pictures/${name}.webp" alt="${esc(curl(alt))}" width="2040" height="1290"${first ? "" : ' loading="lazy"'}></picture>`;
}
/** The part of Markdown the docs use: headings, paragraphs, lists, tables, code, notes and pictures. */
function body(page) {
  const w = (t) => words(t, page), cells = (l) => l.slice(1, -1).split("|").map((c) => w(c.trim()));
  // A code block may hold empty lines, so it is taken whole.
  return src.get(page).trim().split(/^(```\n[^]*?\n```)$/m).flatMap((x) => (x.startsWith("```") ? [x] : x.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean))).map((b) => {
    let m;
    if ((m = /^(#{1,3}) (.+)$/.exec(b))) return m[1] === "#" ? `<h1>${w(m[2])}</h1>` : `<h${m[1].length} id="${slug(m[2])}">${w(m[2])}</h${m[1].length}>`;
    if ((m = /^```\n([^]*)\n```$/.exec(b))) return `<pre tabindex="0"><code>${esc(m[1])}</code></pre>`;
    if ((m = /^!\[(.+)\]\((.+)\)$/.exec(b))) return picture(m[1], m[2], page, page === "index");
    if (b.startsWith("> ")) return `<p class="note">${w(b.slice(2))}</p>`;
    if (b.startsWith("- ")) return `<ul>${b.split("\n").map((l) => `<li>${w(l.slice(2))}</li>`).join("")}</ul>`;
    if (/^1\. /.test(b)) return `<ol>${b.split("\n").map((l) => `<li>${w(l.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>`;
    if (b.startsWith("|")) { const [h, , ...rows] = b.split("\n"); return `<div class="table" tabindex="0" role="region" aria-label="Table"><table><thead><tr>${cells(h).map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; }
    if (/^#|^```|^\||^!\[/.test(b)) wrong.push(`docs/${page}.md: can't read “${b.slice(0, 40)}”`);
    return `<p${page === "index" && /^(\[[^\]]+\]\([^)]+\) ?)+$/.test(b) ? ' class="go"' : ""}>${w(b)}</p>`;
  }).join("\n");
}
const name = (n) => (n === "index" ? HOME : curl(titleOf(n)));
const side = (now) => GROUPS.map(([g, l]) => `${g ? `<h2>${g}</h2>` : ""}<ul>${l.map((n) => `<li><a href="${n}.html"${n === now ? ' aria-current="page"' : ""}>${esc(name(n))}</a></li>`).join("")}</ul>`).join("\n");
function shell(now, title, main, about) {
  const i = order.indexOf(now), step = (n, say) => (n ? `<a href="${n}.html"><span>${say}</span> ${esc(name(n))}</a>` : "<span></span>");
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<link rel="icon" href="data:,">
<link rel="preload" href="fonts/serif.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="style.css">
</head>
<body${now === "index" ? ' class="home"' : ""}>
<a class="skip" href="#main">Skip to the text</a>
<header><a class="name" href="index.html">Latex-enhanced</a><a class="to-pages" href="#pages">All pages</a></header>
<div class="sheet">
<main id="main">
${main}
${i < 0 ? "" : `<nav class="steps" aria-label="Next and previous">${step(order[i - 1], "Previous")}${step(order[i + 1], "Next")}</nav>`}
</main>
<nav id="pages" aria-label="All pages">
${side(now)}
</nav>
</div>
</body>
</html>
`;
}
const pages = order.map((n) => { const about = src.get(n).split(/\n{2,}/).slice(1).find((b) => /^[A-Z]/.test(b)) ?? titleOf(n); return [`${n}.html`, shell(n, n === "index" ? "Latex-enhanced: a LaTeX editor for Windows" : `${name(n)} · Latex-enhanced`, body(n), curl(about.replace(/\[([^\]]+)\]\([^)]+\)|[`*]/g, "$1").replace(/\n/g, " ")))]; });
pages.push(["404.html", shell("", "Page not found · Latex-enhanced", '<h1>There is no page at this address</h1>\n<p>It may have moved. Choose a page from the list, or go to the <a href="index.html">overview</a>.</p>', "There is no page at this address.")]);
if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }

rmSync(`${out}/pictures`, { recursive: true, force: true });
mkdirSync(`${out}/fonts`, { recursive: true });
for (const [f, t] of pages) writeFileSync(`${out}/${f}`, t);
writeFileSync(`${out}/.nojekyll`, "");
cpSync("docs/style.css", `${out}/style.css`);
cpSync("docs/pictures", `${out}/pictures`, { recursive: true });
const font = (pack, file, to) => cpSync(`node_modules/@fontsource/${pack}/files/${pack}-latin-${file}-normal.woff2`, `${out}/fonts/${to}.woff2`);
font("libertinus-serif", 400, "serif"); font("libertinus-serif", 600, "serif-bold"); font("libertinus-sans", 400, "sans"); font("libertinus-sans", 700, "sans-bold"); font("jetbrains-mono", 400, "mono");
for (const p of ["libertinus-serif", "jetbrains-mono"]) cpSync(`node_modules/@fontsource/${p}/LICENSE`, `${out}/fonts/${p}-licence.txt`);
console.log(`${pages.length} pages in ${out}/`);
