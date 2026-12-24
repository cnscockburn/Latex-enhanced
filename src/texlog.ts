/** What LaTeX said while making the pages, in plain sentences. */
export interface Problem {
  /** `stop` breaks the page, `gap` leaves a ?? on it, `look` is only about appearance, `need` is something to install. */
  kind: "stop" | "gap" | "look" | "need";
  say: string; path?: string; line?: number;
  /** A citation or label nothing answers to, or two do. */ key?: string; miss?: "cite" | "label" | "twice"; /** How far into the margin, in mm. */ over?: number; /** It waits for the person to trust the folder. */ trust?: boolean; /** The package to install. */ pack?: string; /** What was begun and never ended, and its line in some file. */ begun?: { env: string; line: number }; /** LaTeX's own words. */ raw: string;
}
const q = (s: string) => `“${s}”`;
function plain(msg: string, seen: string): Omit<Problem, "raw" | "path" | "line"> | null {
  const m = msg.replace(/^LaTeX Error: /, "").replace(/^Package (\S+) Error: /, "").replace(/\s+/g, " ").trim(), at = (re: RegExp) => re.exec(m);
  let x: RegExpExecArray | null;
  if (/^Undefined control sequence/.test(m)) { const c = /\\(?:[a-zA-Z@]+|.)\s*$/.exec(seen)?.[0].trim(); return { kind: "stop", say: c ? `LaTeX doesn’t know ${c}. Check its spelling, or add the package it comes from.` : "There is a command here LaTeX doesn’t know." }; }
  if ((x = at(/^File [`'](.+?)' not found/))) { const p = /^(.+)\.(sty|cls|def|bbx|cbx|ldf)$/.exec(x[1]); return p ? { kind: "need", pack: p[1], say: p[2] === "cls" ? `This paper’s format, ${p[1]}, isn’t installed.` : `This paper uses ${p[1]}, which isn’t installed.` } : { kind: "stop", say: `There’s no file called ${x[1]}.` }; }
  if ((x = at(/^(?:Font|I can't find file|I couldn't open).*?[`']?([\w./-]+)['`]?.*not (?:loadable|found)/))) return { kind: "need", say: `A font this paper uses, ${x[1]}, isn’t installed.` };
  if ((x = at(/^Environment (\S+) undefined/))) return { kind: "stop", say: `LaTeX doesn’t know the environment ${q(x[1])}. Check its spelling, or add the package it comes from.` };
  if ((x = at(/^\\begin\{(.+?)\} on input line (\d+) ended by \\end\{(.+?)\}/))) return { kind: "stop", ...(x[3] === "document" ? { begun: { env: x[1], line: Number(x[2]) }, say: `${q(x[1])} is begun but never ended.` } : { say: `${q(x[1])} is begun, but ${q(x[3])} is ended here.` }) };
  if (/^Missing \$ inserted/.test(m)) { const c = /[_^]\s*$/.exec(seen)?.[0].trim(); return { kind: "stop", say: c ? `${q(c)} only works in maths. Put it between dollar signs, or write \\${c} for the character itself.` : "Some maths here is missing a dollar sign." }; }
  if (/^Display math should end with \$\$|^Bad math environment delimiter/.test(m)) return { kind: "stop", say: "Maths begins or ends in the wrong place here." };
  if (/^Missing \} inserted|^Missing \{ inserted|^Extra \}|^Too many \}|^Paragraph ended before|^File ended while scanning|^Argument of .* has an extra/.test(m)) return { kind: "stop", say: "A curly bracket near here is never matched." };
  if (/^Missing \\(right|left|endgroup|cr)|^Extra \\(right|left)/.test(m)) return { kind: "stop", say: "A \\left or \\right near here is never matched." };
  if (/^Extra alignment tab/.test(m)) return { kind: "stop", say: "This row has more cells than the table has columns." };
  if (/^Misplaced alignment tab/.test(m)) return { kind: "stop", say: "“&” only works in tables. Write \\& for the character itself." };
  if (/^Misplaced \\(noalign|omit)/.test(m)) return { kind: "stop", say: "A line across the table, such as \\midrule, needs \\\\ before it." };
  if (/macro parameter character #/.test(m)) return { kind: "stop", say: "“#” has a special meaning. Write \\# for the character itself." };
  if ((x = at(/^Unicode character (.+?) \(U\+/))) return { kind: "stop", say: `The font can’t print ${q(x[1])}. Write it as a command, or choose another character.` };
  if (/^Double (superscript|subscript)/.test(m)) return { kind: "stop", say: `There are two ${m.includes("super") ? "superscripts" : "subscripts"} in a row. Use curly brackets to group them.` };
  if ((x = at(/^Command (\\\S+) already defined/))) return { kind: "stop", say: `${x[1]} already means something else. Choose another name.` };
  if ((x = at(/^Option clash for package (.+?)\./))) return { kind: "stop", say: `The package ${x[1]} is loaded twice with different options.` };
  if (/^There's no line here to end/.test(m)) return { kind: "stop", say: "There’s a \\\\ here with no line before it." };
  if (/^Something's wrong--perhaps a missing \\item/.test(m)) return { kind: "stop", say: "A list here has something before its first \\item, or has no items." };
  if (/^Unknown graphics extension|^Cannot determine size of graphic/.test(m)) return { kind: "stop", say: "LaTeX can’t read this picture. Use a PDF, PNG or JPEG." };
  if (/^TeX capacity exceeded/.test(m)) return { kind: "stop", say: "Something here never ends. A command may use itself, or a file may include itself." };
  if (/^Can be used only in preamble/.test(m)) return { kind: "stop", say: "This only works in the document setup. A file included in a paper can’t have a \\documentclass or setup of its own." };
  if (/^(Emergency stop|==> Fatal|That makes 100 errors|\s*$)/.test(m)) return null;
  return { kind: "stop", say: `${m.replace(/\.+$/, "")}.` };
}

/** `files` are the paper's own, with their text if there is any to check against. Each problem says where it is, when LaTeX knew. */
export function readLog(log: string, files: string[], texts?: Map<string, string>): Problem[] {
  // Some programs break every line at 79 characters.
  let whole = log.replaceAll("\r\n", "\n").split("\n");
  if (!whole.some((l) => l.length > 79)) whole = whole.join("\n").replace(/^(.{79})\n/gm, "$1").split("\n");
  const lines = whole, out: Problem[] = [], had = new Set<string>();
  const ours = (p: string) => { const t = p.replaceAll("\\", "/").replace(/^\.\//, ""); return files.find((f) => t === f) ?? files.filter((f) => t.endsWith(`/${f}`)).sort((a, b) => b.length - a.length)[0]; };
  const put = (p: Problem) => { const k = `${p.say}|${p.path}|${p.line ?? ""}`; if (!had.has(k)) { had.add(k); out.push(p); } };
  // LaTeX names the file only by brackets, which text in the log can upset. A key shows whether the place is right.
  const split = new Map([...(texts ?? [])].map(([p, t]) => [p, t.split("\n")])), near = (path: string | undefined, line: number, key: string) => !!path && !!split.get(path)?.slice(Math.max(0, line - 4), line + 1).some((l) => l.includes(key));
  const place = (key: string, line: number | undefined) => { const p = now(); return !texts || !line || near(p, line, key) ? p : files.find((f) => near(f, line, key)) ?? p; };
  const open: (string | undefined)[] = [], now = () => open.findLast((f) => f !== undefined);
  let last: Problem | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], err = /^(.*?\.\w{2,4}):(\d+): (.*)$/.exec(l) ?? (/^! /.test(l) ? [l, "", "", l.slice(2)] : null);
    if (err) {
      // The words up to the break in "l.12 ..." are what LaTeX had read when it gave up.
      let seen = "", j = i + 1, more = "";
      if (/not found|Error:/.test(err[3]) && lines[j] && !/^(See|Type|$)/.test(lines[j])) more = lines[j];
      for (; j < Math.min(lines.length, i + 14); j++) { const at = /^l\.(\d+) ?(.*)$/.exec(lines[j]); if (at) { seen = at[2]; err[2] ||= at[1]; break; } if (j > i + 1 && /^.*?\.tex:\d+: /.test(lines[j])) { j--; break; } }
      const p = plain(err[3] + (/[.!]$/.test(err[3]) ? "" : ` ${more}`), seen), path = err[1] ? ours(err[1]) : now(), line = Number(err[2]) || undefined;
      // One slip often sets off several complaints on the same line. The first is the true one.
      if (p && !(last && last.path === path && last.line === line && p.kind === "stop") && !(p.kind === "need" && out.some((o) => o.pack && o.pack === p.pack))) { last = { ...p, raw: err[3], path, line: path ? line : undefined }; put(last); }
      if (seen) i = j;
      continue;
    }
    let m = /^(?:LaTeX|Package natbib|Package biblatex) Warning: Citation [`'](.+?)'(?: on page \S+)? undefined/.exec(l) ?? /^LaTeX Warning: Citation [`'](.+?)' .*undefined/.exec(l);
    if (m) { const line = Number(/input line (\d+)/.exec(l)?.[1]) || undefined; put({ kind: "gap", miss: "cite", key: m[1], say: `No reference is called ${q(m[1])}`, path: place(m[1], line), line, raw: l }); continue; }
    m = /^LaTeX Warning: Reference [`'](.+?)'.*undefined on input line (\d+)/.exec(l);
    if (m) { put({ kind: "gap", miss: "label", key: m[1], say: `Nothing is labelled ${q(m[1])}`, path: place(m[1], Number(m[2])), line: Number(m[2]), raw: l }); continue; }
    m = /^LaTeX Warning: Label [`'](.+?)' multiply defined/.exec(l);
    if (m) { put({ kind: "gap", miss: "twice", key: m[1], say: `Two things are labelled ${q(m[1])}`, raw: l }); continue; }
    m = /^Overfull \\hbox \(([\d.]+)pt too wide\).*?(?:at lines (\d+)--(\d+)|at line (\d+))/.exec(l);
    if (m) {
      const mm = Number(m[1]) * 0.3515;
      const line = Number(m[2] ?? m[4]), at = now();
      if (mm >= 1) put({ kind: "look", over: Math.round(mm), say: `A line sticks out ${mm < 9.5 ? Math.round(mm) : Math.round(mm / 5) * 5} mm into the margin.`, path: at && split.has(at) && split.get(at)!.length < line ? undefined : at, line, raw: l });
      while (lines[i + 1]?.trim()) i++; // the line itself, whose brackets mean nothing
      continue;
    }
    // The words of a loose line follow it too.
    if (/^(Under|Over)full/.test(l)) { while (lines[i + 1]?.trim()) i++; continue; }
    if (/^(LaTeX|Package|Class|Under|\s*\[\]|\(\w+\)\s{3})/.test(l)) continue;
    for (const b of l.matchAll(/\((?:"([^"]+)"|([^\s()]*?\.\w{2,4})(?=[\s()]|$)|([A-Z]:[^()]*?\.(?:tex|sty|cls|def|cfg|clo|bbl|aux|toc|out|fd|ldf)))?|\)/g)) { if (b[0] === ")") open.pop(); else open.push(ours(b[1] ?? b[2] ?? b[3] ?? "")); }
  }
  const rank = { need: 0, stop: 1, gap: 2, look: 3 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
}
/** The program a paper is written for: what it says itself, or what its packages need. */
export function engineOf(setup: string): "pdflatex" | "xelatex" | "lualatex" {
  const said = /^%\s*!TE?X\s+(?:TS-)?program\s*=\s*(\w+)/im.exec(setup)?.[1].toLowerCase(), code = setup.replace(/(?<!\\)%.*/g, "");
  if (said === "xelatex" || said === "lualatex" || said === "pdflatex") return said;
  if (/\\usepackage(\[[^\]]*\])?\{[^}]*\b(luacode|luatexja|luaotfload|lua-ul)\b[^}]*\}|\\directlua/.test(code)) return "lualatex";
  return /\\usepackage(\[[^\]]*\])?\{[^}]*\b(fontspec|unicode-math|polyglossia|mathspec|xeCJK)\b[^}]*\}|\\setmainfont/.test(code) ? "xelatex" : "pdflatex";
}
