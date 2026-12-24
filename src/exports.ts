/** Export to Word and Markdown: what the file will look like, what goes in it, and what can't. */
import { ask } from "./ask";
import { blocks } from "./blocks";
import { unzip, zip } from "./bundle";
import { LOOKS, packed, toWord, type WordPic } from "./docx";
import type { Sent } from "./docxread";
import { drawBlocks } from "./drawn";
import { MARK, mark } from "./exporter";
import { askFile, download } from "./file";
import { picture, shotOf, shotOfGraph, type Shot } from "./images";
import { toMarkdown, type Written } from "./markdown";
import { getSent, inApp, keepSent, replaceBeside, saveMarkdown, saveWord } from "./native";
import type { Note } from "./notes";
import type { Doc } from "./parse";
import { sketchOf } from "./diagrams";
import { readPlot } from "./plot";
import { drawNow } from "./sketch";
import { chart, el, tightenRoots } from "./render";

export interface Paper { text: string; doc: Doc; notes: Note[]; /** What to call the file, without its ending. */ stem: string }
export interface OutDesk { paper: Paper; open(path: string, show?: boolean): void; /** Chooses a file sent back from Word. */ back(): void; /** True while this page is still the one showing. */ live(): boolean }
type Side = { page: HTMLElement; side: HTMLElement };
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`, own = "Couldn’t be read";
const line = (state: "ok" | "look", name: string, say: string) => el("div", `tk-check is-${state}`, el("span", "tk-mark", mark(MARK[state][0])), el("p", "", el("b", "", name), " ", say));
const tick = (on: boolean, says: string, set: (on: boolean) => void) => { const c = el("input"); c.type = "checkbox"; c.checked = on; c.onchange = () => set(c.checked); return el("label", "check", c, says); };
const teller = () => { const p = el("p", "quiet x-said"); p.setAttribute("role", "status"); return Object.assign(p, { say: (...x: (Node | string)[]) => p.replaceChildren(...x) }); };
const saved = (x: OutDesk, path: string | null) => (path === null ? ["Not saved, because no file was chosen."] : inApp ? [`Saved as ${path.split(/[\\/]/).pop()}. `, button("act", () => x.open(path), "Open"), " ", button("act", () => x.open(path, true), "Show in folder")] : [`Downloaded ${path}.`]);

// --- Word ---
let look: { name: string; parts: Map<string, string> } | null = null;
const send = { edits: true, tasks: false, track: true };
/** Where what was sent is kept in a browser. The app keeps its own. */
const SENT = "sent:";
export async function remember(s: Sent) {
  if (inApp) { await keepSent(s.id, JSON.stringify(s)); return; }
  const old = Object.keys(localStorage).filter((k) => k.startsWith(SENT)).map((k) => [k, Number(/"when":(\d+)/.exec(localStorage.getItem(k)!)?.[1] ?? 0)] as const).sort((a, b) => b[1] - a[1]);
  for (const [k] of old.slice(7)) localStorage.removeItem(k);
  localStorage.setItem(SENT + s.id, JSON.stringify(s));
}
export async function recall(id: string): Promise<Sent | null> { const t = inApp ? await getSent(id) : localStorage.getItem(SENT + id); return t ? JSON.parse(t) as Sent : null; }
/** A diagram as LaTeX draws it, at the size it prints. */
async function shotOfSketch(src: string, d: Doc): Promise<Shot | null> { const k = sketchOf(src, d), x = k && k.lost === null ? await drawNow(k.code) : null; return x && { ...x, w: x.w * 4 / 3, h: x.h * 4 / 3 }; }
/** Everything the figures need, as Word can show it. */
async function gather(p: Paper): Promise<Map<string, WordPic>> {
  const out = new Map<string, WordPic>();
  for (const b of blocks(p.text, p.doc)) if (b.k === "figure") {
    const g = b.plot ? readPlot(b.src) : null;
    if (g) out.set(`picture:${b.from}`, await shotOfGraph(chart(g)));
    else if (b.plot && !b.pics.length) { const s = await shotOfSketch(b.src, p.doc); if (s) out.set(`picture:${b.from}`, s); }
    else for (const n of b.pics) if (!out.has(n)) { const s = await shotOf(n).catch(() => null); if (s) out.set(n, s); }
  }
  return out;
}
export function wordPage(x: OutDesk): Side {
  const { text, doc, notes } = x.paper, page = el("div", "w-page"), side = el("aside", "tell"), said = teller(), edits = notes.filter((n) => n.kind === "edit" && n.on && n.now !== null), tasks = notes.filter((n) => n.kind === "todo" && !n.done);
  const list = blocks(text, doc);
  let pics: Map<string, WordPic> | null = null, busy = false;
  const make = (id: string) => toWord(text, doc, { pics: pics ?? new Map(), edits: send.edits ? edits : [], tasks: send.tasks ? tasks : [], track: send.track, look: look?.parts, id, when: new Date() });
  const paint = () => {
    const w = send.edits ? edits.flatMap((n) => (n.now !== null && n.on ? [{ ...n.on, now: n.now }] : [])).sort((a, b) => a.from - b.from) : [];
    page.replaceChildren(...drawBlocks(list, doc, { picture: (n) => picture(n, null), edits: w, fields: true }).map((d) => d.n)); tightenRoots(page);
  };
  const save = async () => {
    if (busy) return; busy = true; draw(); said.say("Making the Word file…");
    try {
      pics ??= await gather(x.paper);
      const id = crypto.randomUUID().replaceAll("-", ""), w = make(id), bytes = await zip(packed(w.parts)), name = `${x.paper.stem}.docx`;
      let at: string | null = name;
      if (inApp) at = await saveWord(name, bytes); else download(bytes, name);
      let kept = true;
      if (at) await remember({ id, name, when: Date.now(), lines: w.lines.map((l) => l.text) }).catch(() => { kept = false; });
      said.say(...saved(x, at), ...(kept ? [] : [" A copy couldn’t be kept, so changes nobody tracked won’t be found when it comes back."]));
    } catch (e) { said.say(`Not saved: ${(e as Error).message}`); }
    busy = false; draw();
  };
  const draw = () => {
    if (!x.live()) return;
    const w = make("0".repeat(32)), own2 = look, graph = w.has.pictures;
    const go = button("act r-go", () => void save(), "Save the Word file…"); go.disabled = busy;
    side.replaceChildren(
      el("section", "", el("h3", "o-kind", "Styles"), el("div", "o-row", el("span", "", own2 ? `From ${own2.name}` : "Plain Word headings and text"), own2 ? button("act", () => { look = null; draw(); }, "Use plain styles") : button("act", () => void borrow(), "Use my own .docx…"))),
      ...(edits.length || tasks.length ? [el("section", "", el("h3", "", "Tasks and suggested edits"), ...(edits.length ? [tick(send.edits, `Send ${many(edits.length, "suggested edit")} as ${edits.length === 1 ? "a tracked change" : "tracked changes"}`, (v) => { send.edits = v; paint(); draw(); })] : []), ...(tasks.length ? [tick(send.tasks, `Send ${many(tasks.length, "task")} as ${tasks.length === 1 ? "a comment" : "comments"}`, (v) => { send.tasks = v; draw(); })] : []))] : []),
      el("section", "", el("h3", "", "In the Word file"),
        ...(w.has.equations ? [line("ok", "Equations", "can be edited in Word, and keep their numbers")] : []),
        ...(w.has.floats ? [line("ok", "Figures, tables and cross-references", "are numbered by Word and stay in step")] : []),
        ...(list.some((b) => b.k === "refs") ? [line("ok", "References", "are written out in the paper’s style")] : []),
        ...(graph.length ? [line("look", graph.length === 1 ? graph[0] : `${graph.length} figures`, `${graph.length === 1 ? "is sent as a picture" : "are sent as pictures"}, because Word can’t draw ${graph.length === 1 ? "it" : "them"}`)] : []),
        ...(pics ? w.lost.map((l) => line("look", l.what, l.say)) : [el("p", "quiet", "Getting the pictures ready…")])),
      el("section", "", tick(send.track, "Have Word track the changes people make", (v) => { send.track = v; }), el("div", "o-go", go, el("p", "quiet", "A copy is kept so changes made in Word can be brought back.")), said),
      el("section", "", el("h3", "", "When it comes back"), el("p", "", "Tracked changes become suggested edits, and comments become tasks."), button("act", () => x.back(), "Open the marked-up file…")));
  };
  const borrow = async () => {
    const f = await askFile(".docx,.dotx"); if (!f) return;
    try { const dec = new TextDecoder(), parts = await unzip(new Uint8Array(await f.arrayBuffer()), LOOKS); if (!parts.has("word/styles.xml")) throw new Error("no styles"); look = { name: f.name, parts: new Map([...parts].map(([k, v]) => [k, dec.decode(v)])) }; said.say(); draw(); }
    catch { said.say(`${own}: ${f.name} isn’t a Word file with styles in it. Choose another.`); }
  };
  page.tabIndex = 0; page.setAttribute("role", "region"); page.setAttribute("aria-label", "The page as Word will have it");
  draw(); paint(); void gather(x.paper).then((p) => { pics = p; draw(); }).catch((e) => said.say(`A picture couldn’t be made ready: ${(e as Error).message}`));
  return { page, side };
}

// --- Markdown ---
const md = { keys: true, long: false, bare: true };
export function markdownPage(x: OutDesk): Side {
  const { text, doc, notes, stem } = x.paper, page = el("pre", "m-page"), side = el("aside", "tell"), said = teller(), name = `${stem}.md`, cite = doc.objs.find((o) => o.kind === "cite" && o.keys?.length);
  let w: Written, busy = false;
  const paint = () => {
    w = toMarkdown(text, doc, { keys: md.keys, long: md.long, notes: md.bare ? [] : notes });
    const code = /^(#{1,6} .*)$|(-?@[\w:.+/-]+\w|\[-?@[^\]\n]*\])|(<!--[\s\S]*?-->)/gm, out: (Node | string)[] = [];
    let p = 0; for (const m of w.text.matchAll(code)) { out.push(w.text.slice(p, m.index), el("span", m[3] ? "md-n" : "md-k", m[0])); p = m.index + m[0].length; }
    page.replaceChildren(...out, w.text.slice(p));
  };
  const save = async () => {
    if (busy) return; busy = true; draw(); said.say("Making the files…");
    try {
      const enc = new TextEncoder(), files: [string, Uint8Array<ArrayBuffer>][] = [[name, enc.encode(w.text)]], gone: string[] = [];
      for (const p of w.pics) { const g = p.name === null ? readPlot(p.src) : null, s: Shot | null = g ? await shotOfGraph(chart(g)) : p.name ? await shotOf(p.name).catch(() => null) : await shotOfSketch(p.src, doc); if (s) { if (!files.some(([n]) => n === p.path)) files.push([p.path, s.bytes]); } else gone.push(p.path); }
      if (w.bib) files.push(["refs.bib", enc.encode(w.bib.text)]);
      let at: string | null = null;
      if (inApp) {
        const r = await saveMarkdown(files);
        if (r?.clash.length) {
          const l = r.clash, yes = await ask(`Replace ${l.length === 1 ? l[0] : `${l.length} files`}?`, `${l.length === 1 ? "It is" : `${l.slice(0, 4).join(", ")}${l.length > 4 ? " and others are" : " are"}`} already in that folder, with something else in ${l.length === 1 ? "it" : "them"}. If ${l.length === 1 ? "it belongs" : "they belong"} to a paper, save the Markdown in another folder instead.`, [["no", "Don’t save"], ["yes", l.length === 1 ? "Replace it" : "Replace them"]]);
          if (yes !== "yes") { said.say("Not saved. The files in that folder are as they were."); busy = false; draw(); return; }
          at = await replaceBeside();
        } else at = r?.path ?? null;
      } else if (files.length === 1) { download(files[0][1], name); at = name; } else { at = `${stem}.zip`; download(await zip(files), at); }
      said.say(...saved(x, at), ...(at && gone.length ? [` ${gone.join(", ")} couldn’t be saved, because the picture isn’t in the paper’s folder.`] : []));
    } catch (e) { said.say(`Not saved: ${(e as Error).message}`); }
    busy = false; draw();
  };
  const draw = () => {
    if (!x.live()) return;
    const go = button("act r-go", () => void save(), "Save the Markdown…"), way = (on: boolean, says: string) => { const b = button("", () => { md.keys = on; paint(); draw(); side.querySelector<HTMLElement>(".seg [aria-checked=true]")?.focus(); }, says); b.setAttribute("role", "radio"); b.setAttribute("aria-checked", String(md.keys === on)); return b; };
    go.disabled = busy;
    const seg = cite && el("div", "seg o-seg", ...(() => { const k = cite.keys![0], c = blocks(text, doc).flatMap((b) => (b.k === "para" ? b.bits : [])).find((b) => b.k === "cite"); return [way(true, `[@${k}]`), way(false, c?.k === "cite" ? c.before + c.t + c.after : "(Author 2020)")]; })());
    if (seg) { seg.setAttribute("role", "radiogroup"); seg.setAttribute("aria-label", "Citations"); }
    const row = (file: string, what: string) => el("li", "", el("span", "o-file", file), el("span", "", what)), first = w.pics.slice(0, 6);
    side.replaceChildren(
      el("section", "", el("h3", "", "What is saved"), el("ul", "o-files", row(name, "The paper"), ...first.map((p) => row(p.path, `${p.num || "A figure"}${p.name === null || /\.pdf$/i.test(p.name) || !/\.\w+$/.test(p.name) && p.path.endsWith(".png") ? ", drawn as a picture" : ""}`)), ...(w.pics.length > 6 ? [row(`${w.pics.length - 6} more`, "Pictures")] : []), ...(w.bib ? [row("refs.bib", w.bib.n === 1 ? "The reference it cites" : `The ${w.bib.n} references it cites`)] : []))),
      ...(seg ? [el("section", "", el("h3", "", "Citations"), seg, el("p", "quiet", "The first can be read back in by this app, Zettlr and Obsidian."))] : []),
      el("section", "", tick(md.long, "Put each paragraph on one line", (v) => { md.long = v; paint(); draw(); }), ...(notes.length ? [tick(md.bare, "Leave out tasks and notes", (v) => { md.bare = v; paint(); draw(); })] : [])),
      ...(w.lost.length ? [el("section", "o-lost", ...w.lost.map((l) => line("look", l.what, l.say)))] : []),
      el("section", "", el("div", "o-go", go, button("act", () => void navigator.clipboard.writeText(w.text).then(() => said.say("Copied."), () => said.say("The text couldn’t be copied. Save it instead.")), "Copy the text")), said));
  };
  page.tabIndex = 0; page.setAttribute("role", "region"); page.setAttribute("aria-label", "The paper as Markdown");
  paint(); draw();
  return { page, side };
}
