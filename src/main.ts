import "@fontsource/libertinus-serif/latin-400.css";
import "@fontsource/libertinus-serif/latin-400-italic.css";
import "@fontsource/libertinus-serif/latin-600.css";
import "@fontsource/libertinus-serif/latin-600-italic.css";
import "@fontsource/libertinus-serif/latin-ext-400.css";
import "@fontsource/libertinus-serif/latin-ext-400-italic.css";
import "@fontsource/libertinus-serif/latin-ext-600.css";
import "@fontsource/libertinus-serif/greek-400.css";
import "@fontsource/libertinus-sans/latin-400.css";
import "@fontsource/libertinus-sans/latin-400-italic.css";
import "@fontsource/libertinus-sans/latin-700.css";
import "@fontsource/libertinus-sans/latin-ext-400.css";
import "@fontsource/libertinus-sans/greek-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./temml.css";
import "./style.css";
import { EditorState } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { undo } from "@codemirror/commands";
import { Adder, adding } from "./add";
import { closePanel, currentRegion, extensions, fileAt, model, noteDesk, notesIn, onFocusPanel, quietly, style, leftOut } from "./editor";
import { ask } from "./ask";
import { saveAsBox } from "./saveas";
import { Starter } from "./starter";
import { Importer } from "./importer";
import { firstGap } from "./templates";
import { appShelf, asked, beforeClose, dress, inApp, openSaved, saveZip } from "./native";
import { styles, unzip, withoutNotes, zip } from "./bundle";
import { CountSheet, LookSheet, PaperMenu, type Row, type Tally } from "./menu";
import { Find, found } from "./find";
import { lit, Tasks } from "./tasks";
import { browserShelf, differs, Keeper, offer, readCopy } from "./spare";
import { dropWord, howMany, nextSlip, openAt, ownWords, speak, speaking, spelling, useWords, type Speech } from "./spell";
import { Pages } from "./pages";
import { fromOthers, ReturnBox } from "./returned";
import { matchWord, readWord, WANTED, type Sent } from "./docxread";
import { toWord } from "./docx";
import { recall } from "./exports";
import { Exporter, type ExportDesk, type Parcel } from "./exporter";
import { change, drafting, Review } from "./review";
import { modeOf, type Mode } from "./mode";
import { SelBar } from "./selbar";
import { engineOf } from "./texlog";
import { Versions, type Desk } from "./versions";
import { needsTrust, since, type Version } from "./git";
import { askFile, askFolder, canMake, decode, newFolder, download, encode, idOf, open, recents, remember, save, type Opened, type Place, type Recent } from "./file";
import { forget, gallery, keepPicture, lost, prepare, refreshPictures, setFolder } from "./images";
import { Library, type Shelf } from "./library";
import { DiagramLibrary, type DiagramShelf } from "./diagramlib";
import { addDiagram, adopt, figureOf, prelude, removeDiagram, renameDiagram, setCode, strays } from "./diagrams";
import type { PlanDesk } from "./planview";
import { startWriting, type Thing } from "./plan";
import { redraw, setEasel } from "./sketch";
import { safe } from "./piece";
import { blankTable } from "./grid";
import { figure, fileStem, mentions, renamed, swapped, stemOf, usesOf } from "./pictures";
import { assemble, join, MARKS, startOf, takeApart, whereIs, type Part } from "./project";
import { OUT, regionAt } from "./parse";
import { Palette, type Item } from "./palette";
import { PlanView, type Scene } from "./map";
import { addInside, aimOf, canHold, dropSection, renameSection, setAim, shiftSection } from "./sections";
import { peek } from "./peek";
import { reference } from "./bib";
import { countWords, survey } from "./survey";
import { typing } from "./typing";
import { correcting } from "./correct";
import { passageAt } from "./trace";
import { add, headingAt, linked, move, nameFor, pathFor, placeOf, split, supply, takeOut, type Spot } from "./arrange";
import { need, slug, unique } from "./elements";
import { blankGraph, type Change } from "./plot";
import { Panel } from "./panel";
import { el, paintRefs, refDesk, richText, tightenRoots } from "./render";
import { checkAll, onChecked } from "./crossref";
import sample from "./sample.tex?raw";

const countEl = document.querySelector<HTMLElement>("#count")!;
const page = document.querySelector<HTMLElement>("#page")!, margin = document.querySelector<HTMLElement>("#margin")!;
const nav = document.querySelector<HTMLElement>("#outline")!, saveEl = document.querySelector<HTMLButtonElement>("#save")!, hereEl = document.querySelector<HTMLElement>("#here")!, notice = document.querySelector<HTMLElement>("#notice")!, nameEl = document.querySelector<HTMLElement>("#name")!, note = document.querySelector<HTMLElement>("#status")!;

// --- settings ---
const defaults = { theme: "auto", size: 19, fade: true, contrast: false, para: false, steady: true, count: true, abstract: true, refs: false, spell: "auto" as Speech, correct: true, name: "" };
let settings = defaults;
try { settings = { ...defaults, ...JSON.parse(localStorage.getItem("settings") ?? "{}") }; } catch { /* use defaults */ }
const dark = matchMedia("(prefers-color-scheme: dark)");
function applySettings() {
  const r = document.documentElement;
  r.dataset.theme = settings.theme === "auto" ? (dark.matches ? "dark" : "light") : settings.theme;
  r.dataset.contrast = settings.contrast ? "high" : "";
  r.style.setProperty("--size", `${settings.size * 1.08}px`); // Libertinus is drawn a little small for its size
  try { localStorage.setItem("settings", JSON.stringify(settings)); } catch { /* private window */ }
  dressUp();
}
/** The window's title and frame, in the app. The first time also shows the window, so it waits for the paper. */
let drawn = false;
function dressUp() { if (drawn) dress(paper.place ? `${nameEl.textContent} in ${paper.place.name}` : nameEl.textContent!, document.documentElement.dataset.theme === "dark"); }
const set = (s: Partial<typeof defaults>) => { settings = { ...settings, ...s }; applySettings(); view.requestMeasure(); refresh(); tally(); talk(); };
dark.addEventListener("change", applySettings);

// --- the paper and its files ---
interface Open { root: string; place: Place | null; handle: Opened["handle"]; parts: Map<string, Part>; missing: string[]; /** Files taken out of the paper, as they were. */ gone: Map<string, string>; /** Files in the folder that it doesn't use. */ loose: string[]; /** Pictures renamed since the last save, whose old files are still there. */ renames: { from: string; to: string }[]; /** Renames already finished, in case one is undone. */ past: { from: string; to: string }[] }
const plain = { bom: false, crlf: false };
let paper: Open = { root: "pendulum.tex", place: null, handle: null, parts: new Map(), missing: [], gone: new Map(), loose: [], renames: [], past: [] };
let savedDoc = "", dirty = false, hush = 0;
function say(t: string, bad = false, ...acts: [string, () => void][]) {
  note.textContent = t; note.classList.toggle("bad", bad); note.classList.toggle("on", !!t);
  clearTimeout(hush);
  for (const [name, run] of acts) { const b = el("button", "act", name); b.type = "button"; b.onclick = () => { say(""); run(); }; note.append(b); }
  if (bad && t) { const b = el("button", "act", "Close"); b.type = "button"; b.onclick = () => say(""); note.append(b); }
  // Long enough to be read.
  else if (t) hush = window.setTimeout(() => note.classList.remove("on"), 3000 + t.length * 45);
}
/** The button beside the paper's name says whether it is saved, and saves it. */
let saving = false, failed = false;
function showSave() {
  const done = !dirty && !!(paper.place || paper.handle);
  saveEl.textContent = saving ? "Saving…" : failed && dirty ? "Not saved. Try again" : done ? "Saved" : "Save";
  saveEl.className = saving ? "" : failed && dirty ? "bad" : done ? "done" : "want"; saveEl.disabled = saving;
}
function showDirty(now: boolean) {
  dirty = now; if (!now) failed = false; showSave();
  document.querySelector("#paper")!.setAttribute("aria-label", `${paper.root}${now ? ", not saved" : ""}. Paper menu`);
}
/** Checks spelling in the language that was chosen, or that the paper says it is in. */
const talk = () => speak(settings.spell, view.state.field(model).doc, view.state.doc.toString());
function markDirty() {
  const now = view.state.doc.length !== savedDoc.length || view.state.doc.toString() !== savedDoc;
  if (now !== dirty) { showDirty(now); pages.behind(now); }
  if (now) keeper.touch(); else void keeper.drop();
  if (note.classList.contains("bad")) say("");
}
/** What is said when the paper's folder, or one of its files, has been moved or deleted. */
const GONE = /no longer (there|in the folder)|could not be found|NotFound/i;
/** Every file to save. One taken out of the paper keeps the changes you made to it first. */
function changed(): [string, string][] {
  const all = takeApart(paper.root, view.state.doc.toString()), gone = [...paper.gone].filter(([p, t]) => !all.has(p) && (paper.parts.has(p) || t.trim().includes("\n")));
  return [...all, ...gone].filter(([p, t]) => paper.parts.get(p)?.text !== t);
}
async function leave(): Promise<boolean> {
  if (!dirty) return true;
  const a = await ask(`Save ${paper.root.split("/").pop()} first?`, "It has changes that aren’t saved yet.", [["save", "Save"], ["lose", "Don’t save"], ["stay", "Cancel"]]);
  if (a === "save") { await saveFile(); return !dirty; }
  if (a !== "lose") return false;
  // Let the copy go too. If you then stay here after all, a new one is made.
  await keeper.drop(); keeper.touch();
  return true;
}

// --- in case it stops before you save ---
const keeper = new Keeper(() => (dirty ? changed().map(([path, now]) => ({ path, now, was: paper.parts.get(path)?.text ?? null })) : []), (e) => say(`Couldn’t keep a recovery copy: ${e.message}`, true));
const shelfOf = (p: Open) => (inApp ? appShelf(p.place?.path ?? "", p.root) : browserShelf(p.place ? idOf(p.place, p.root) : p.root));
addEventListener("visibilitychange", () => { if (document.hidden && dirty) keeper.now(); });
/** Offers work left unsaved the last time this paper was open. */
async function recover() {
  const at = paper, c = readCopy(await keeper.get());
  if (!c || paper !== at) return;
  const files = await differs(c, async (p) => { if (!at.place) return at.parts.get(p)?.text ?? null; const b = await at.place.read(p); return b && decode(b).text; });
  if (paper !== at) return;
  // Without a folder, a paper is known only by its name, and this may be another one.
  if (!at.place && files.some((f) => f.moved)) return;
  // Spacing alone is not worth asking about.
  if (!files.some((f) => f.list.length)) { keeper.own(); void keeper.drop(); return; }
  const yes = await offer(files, since(c.when), view.state.field(model).doc);
  keeper.own();
  if (!yes) { void keeper.drop(); return; }
  const mine = new Map(files.map((f) => [f.path, new TextEncoder().encode(f.now)])), root = mine.get(at.root) ?? encode(at.parts.get(at.root)!.text, plain);
  const p = await assemble(at.root, root, { read: async (q) => mine.get(q) ?? (await at.place?.read(q)) ?? null });
  for (const f of files) if (!p.parts.has(f.path) && at.parts.has(f.path)) at.gone.set(f.path, f.now);
  if (await become(p, at)) say("Recovered. Save to keep it, or undo to remove it.");
}
/** Makes the paper on screen read like another version of it, as one step that can be undone. False if it already does. */
async function become(p: { doc: string; parts: Map<string, Part> }, at: Open): Promise<boolean> {
  // A file only this version uses may still be in the folder: it is changed when you save, not made again.
  for (const q of p.parts.keys()) if (!at.parts.has(q)) { const b = await at.place?.read(q); if (b) at.parts.set(q, decode(b)); }
  await prepare(p.doc, view.state.field(model).doc.graphics);
  const now = view.state.doc.toString();
  if (paper !== at || now === p.doc) return false;
  let a = 0, z = 0;
  while (a < now.length && now[a] === p.doc[a]) a++;
  while (z < now.length - a && z < p.doc.length - a && now[now.length - 1 - z] === p.doc[p.doc.length - 1 - z]) z++;
  view.dispatch({ changes: { from: a, to: now.length - z, insert: p.doc.slice(a, p.doc.length - z) }, filter: false, userEvent: "arrange" });
  return true;
}

async function load(root: string, bytes: Uint8Array, place: Place | null, handle: Opened["handle"] = null) {
  const p = await assemble(root, bytes, place);
  await keeper.drop();
  paper = { root, place, handle, parts: p.parts, missing: p.missing, gone: new Map(), loose: [], renames: [], past: [] };
  savedDoc = p.doc; touched = false; pinned = null; outlineKey = "";
  setFolder(place, root);
  const state = EditorState.create({ doc: p.doc, extensions: all });
  await prepare(p.doc, state.field(model).doc.graphics);
  back.close(); review.close(false); view.setState(state); view.dispatch({ selection: { anchor: 0 }, userEvent: "select" }); showMode(); useWords(place ? idOf(place, root) : root); talk(); finder.again(); tasks.use(place ? idOf(place, root) : root);
  nameEl.textContent = document.title = root.split("/").pop()!;
  showDirty(false); say(""); versions.leave(); exporter.leave(); map.forget();
  notice.hidden = !p.missing.length && !!place || !p.missing.length && !/\\includegraphics/.test(p.doc);
  if (!notice.hidden) {
    if (place) notice.textContent = `Not found in ${place.name}: ${p.missing.join(", ")}.`;
    else {
      const b = el("button", "", "Choose its folder"), n = p.missing.length;
      b.type = "button"; b.onclick = () => attempt(findFolder);
      notice.replaceChildren(n ? `This paper uses ${n === 1 ? "another file" : `${n} other files`}. ` : "This paper has figures in other files. ", b, " to see the whole paper.");
    }
  }
  scrollTo(0, 0);
  { const w = words(); begun = w.body + w.abstract; }
  refresh(true); tally();
  lefts();
  if (place) void Promise.resolve(remember(place, root)).catch(() => {});
  redraw(); drawn = true; dressUp(); pages.fresh(); looked = 0; void newsOf(true);
  keeper.use(shelfOf(paper)); void recover().catch((e) => say(`The recovery copy couldn’t be read: ${(e as Error).message}`, true));
}
/** Reads the paper from disk again, without losing your place in it. */
async function reload() {
  const { root, place } = paper, bytes = await place?.read(root), y = scrollY, words = begun;
  if (!place || !bytes) return;
  await load(root, bytes, place);
  begun = words; tally(); scrollTo(0, y);
}
/** Another program, or git, may have changed the files. If nothing here is unsaved, show what is there now. */
async function catchUp() {
  const at = paper, doc = view.state.doc;
  if (dirty || !at.place || at.renames.length || versions.open) return;
  for (const p of at.parts.keys()) if (await at.place.stale(p)) {
    if (paper !== at || view.state.doc !== doc) return;
    await reload(); say(`${p.split("/").pop()} changed on disk and was reloaded`); return;
  }
}
const attempt = (f: () => Promise<void>) => f().catch((e) => say((e as Error).message, true));
const MD = /\.(md|markdown)$/i;
/** Nothing here is written back to the file, so mixed line endings do no harm. */
const decodeLoosely = (b: Uint8Array) => { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { throw new Error("This file isn’t saved as UTF-8, so its accented letters can’t be read. Convert it to UTF-8, then open it again."); } };
async function openFile() {
  if (!(await leave())) return;
  const f = await open();
  if (f && MD.test(f.name)) await importer.show({ name: f.name, text: decodeLoosely(f.bytes), place: f.place ?? null, path: f.name });
  else if (f) await load(f.name, f.bytes, f.place ?? null, f.handle);
}
/** Makes a new paper's files, in a new folder of their own, and opens it. */
async function newPaper(files: Map<string, string | Uint8Array<ArrayBuffer>>, folder: string): Promise<string | true | null> {
  if (!(await leave())) return null;
  const enc = new TextEncoder(), root = "main.tex", bytes = (t: string | Uint8Array<ArrayBuffer>) => (typeof t === "string" ? enc.encode(t) : t);
  if (!canMake()) { await load(root, bytes(files.get(root)!), null); savedDoc = ""; showDirty(true); begin(); return true; }
  const place = await newFolder(folder);
  for (const [p, t] of files) if (!(await place.add!(p, bytes(t)))) return `There is already a file called ${p} there`;
  await load(root, (await place.read(root))!, place);
  begin();
  return true;
}
/** Puts the cursor where a new paper starts. */
function begin() { const at = firstGap(view.state.doc.toString()); if (at !== null) view.dispatch({ selection: { anchor: at }, effects: quietly.of(null) }); }
/** The open file on its own can't reach its neighbours; the browser needs to be shown their folder. */
async function findFolder() {
  if (!(await leave())) return;
  const place = await askFolder(paper.handle);
  if (!place) return;
  const root = paper.handle && place.dir ? (await place.dir.resolve(paper.handle))?.join("/") : paper.root, bytes = root ? await place.read(root) : null;
  if (!root || !bytes) throw new Error(`${paper.root} isn’t in ${place.name}. Choose the folder that contains it.`);
  await load(root, bytes, place);
}
async function openFolder() {
  if (!(await leave())) return;
  const place = await askFolder();
  if (!place) return;
  const mains: string[] = [];
  for (const f of await place.tex()) if (/^[^%\n]*\\begin\{document\}/m.test(new TextDecoder().decode((await place.read(f))!))) mains.push(f);
  const go = async (f: string) => load(f, (await place.read(f))!, place);
  if (!mains.length) throw new Error(`There’s no complete paper in ${place.name}: no .tex file there has \\begin{document}.`);
  if (mains.length === 1 || mains.includes("main.tex")) await go(mains.includes("main.tex") ? "main.tex" : mains[0]);
  else palette.show(`Which paper in ${place.name}?`, mains.map((f) => ({ name: f, run: () => attempt(() => go(f)) })));
}
async function openRecent(r: Recent) {
  if (!(await leave())) return;
  const place = await r.open(), bytes = await place?.read(r.root);
  if (!place) return;
  if (!bytes) throw new Error(`${r.root} is no longer in ${r.name}.`);
  await load(r.root, bytes, place);
}
async function saveFile() {
  if (saving) return;
  saving = true; showSave();
  try { await saveIt(); } finally { saving = false; showSave(); }
}
/** Everything this paper uses from its folder, besides its own text: pictures, styles and data. `lost` are pictures that couldn't be read. */
async function belongings(): Promise<{ files: Map<string, Uint8Array<ArrayBuffer>>; pictures: number; lost: number }> {
  const place = paper.place, files = new Map<string, Uint8Array<ArrayBuffer>>(), text = view.state.doc.toString(), d = view.state.field(model).doc, base = baseOf(), texts = takeApart(paper.root, text);
  const get = async (p: string) => { if (texts.has(p) || files.has(p)) return; const b = await place?.read(p).catch(() => null); if (b) files.set(p, b as Uint8Array<ArrayBuffer>); };
  const all = (await place?.pictures().catch(() => [])) ?? [], asked = new Set(mentions(text).map((m) => m.name));
  for (const p of all) if (p.startsWith(base) && usesOf(text, p.slice(base.length), d.graphics).length) await get(p);
  const pictures = files.size, lost = [...asked].filter((n) => ![...files.keys()].some((p) => usesOf(text, p.slice(base.length), d.graphics).some((m) => m.name === n))).length;
  for (const s of styles(text.slice(0, d.bodyFrom) + text.slice(d.bodyTo))) await get(`${base}${s}`);
  for (const m of text.matchAll(/\{([\w./ -]+\.(?:csv|tikz|eps|svg))\}/gi)) await get(join(baseOf().replace(/\/$/, ""), m[1]));
  return { files, pictures, lost };
}
/** Puts the whole paper in a new folder. With `stay`, that is only a copy, and this paper stays open. */
async function saveAs(stay: boolean, why?: string): Promise<boolean> {
  if (saving || document.querySelector("dialog.save-as")) return false;
  if (!canMake()) { const text = takeApart(paper.root, view.state.doc.toString()).get(paper.root)!; download(encode(text, paper.parts.get(paper.root)?.format ?? plain), paper.root); return true; }
  const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`, { files, pictures, lost } = await belongings(), texts = takeApart(paper.root, view.state.doc.toString()), tex = [...texts.keys()].filter((p) => /\.tex$/i.test(p)).length;
  const stem = paper.place?.name ?? paper.root.split("/").pop()!.replace(/\.tex$/i, "");
  let made = "";
  const good = await saveAsBox({
    stay, why, name: stay ? `${stem}-copy` : stem,
    has: [some(tex, "LaTeX file"), ...(texts.size > tex ? ["the references"] : []), ...(pictures ? [some(pictures, "picture")] : []), ...(files.size > pictures ? [some(files.size - pictures, "other file")] : []), ],
    lost,
    async save(name) {
      const at = paper, doc = view.state.doc.toString(), now = takeApart(at.root, doc), format = (p: string) => at.parts.get(p)?.format ?? plain, place = await newFolder(name);
      for (const [p, t] of now) if (!(await place.add!(p, encode(t, format(p))))) return `${p} couldn’t be made in ${place.name}`;
      for (const [p, b] of files) await place.add!(p, b);
      made = place.name;
      if (stay || paper !== at) return null;
      const was = at.place ? idOf(at.place, at.root) : at.root, id = idOf(place, at.root);
      // What the app keeps for this paper, such as its dictionary, goes with it.
      try { for (const k of ["words", "flags", "flags-off", "rules", "draws", "back"]) { const v = localStorage.getItem(`${k}:${was}`); if (v !== null) localStorage.setItem(`${k}:${id}`, v); } } catch { /* private window */ }
      await keeper.drop();
      for (const [p, text] of now) at.parts.set(p, { text, format: format(p) });
      paper = { ...at, place, handle: null, gone: new Map(), loose: [], renames: [], past: [] };
      savedDoc = doc; setFolder(place, at.root); useWords(id); tasks.use(id); talk(); versions.leave(); exporter.leave(); map.forget();
      showDirty(view.state.doc.toString() !== doc); keeper.use(shelfOf(paper)); if (dirty) keeper.touch();
      notice.hidden = !at.missing.length; if (!notice.hidden) notice.textContent = `Not found in ${place.name}: ${at.missing.join(", ")}.`;
      void Promise.resolve(remember(place, at.root)).catch(() => {});
      await prepare(doc, view.state.field(model).doc.graphics); redraw(); dressUp(); pages.fresh(); lefts(); void newsOf(); refresh(true);
      return null;
    },
  });
  if (good) say(stay ? `Saved a copy in ${made}` : `Saved in ${made}. That is the paper you are in now.`);
  view.focus();
  return good;
}
async function saveIt() {
  try {
    const list = changed(), format = (p: string) => paper.parts.get(p)?.format ?? plain;
    if (!paper.place) {
      const text = takeApart(paper.root, view.state.doc.toString()).get(paper.root)!;
      if (!list.length && paper.handle) { say(`${paper.root} is already saved`); return; }
      const r = await save(encode(text, format(paper.root)), paper.root.split("/").pop()!, paper.handle);
      if (!r) { say("Not saved, because no file was chosen", true); return; }
      paper.parts.set(r.name, { text, format: format(paper.root) });
      paper = { ...paper, root: r.name, handle: r.handle, place: r.place ?? null };
      nameEl.textContent = document.title = r.name;
      if (r.place) { await r.place.read(r.name); setFolder(r.place, r.name); notice.hidden = true; void Promise.resolve(remember(r.place, r.name)).catch(() => {}); }
      dressUp();
    } else {
      const place = paper.place, stale: string[] = [];
      for (const [p] of list) if (await place.stale(p)) stale.push(p);
      if (stale.length && (await ask("Replace the newer version?", `${stale.join(", ")} changed outside this editor since you opened it. Saving puts your version in its place.`, [["stop", "Don’t save"], ["mine", "Replace"]])) !== "mine") { failed = true; say("Not saved. The newer version on disk was kept.", true); return; }
      for (const [p, text] of list) {
        const b = encode(text, format(p));
        if (!place.write) download(b, p);
        else if (paper.parts.has(p) || !place.add) await place.write(p, b);
        else if (!(await place.add(p, b))) throw new Error(`there is already a file called ${p}. Rename that one, then save again`);
        paper.parts.set(p, { text, format: format(p) });
      }
    }
    savedDoc = view.state.doc.toString(); talk();
    showDirty(false);
    void keeper.drop(); keeper.use(shelfOf(paper));
    await settleNames().catch(() => {});
    const at = paper.place ? ` in ${paper.place.name}` : "", done = list.length > 1 ? `Saved ${list.length} files${at}` : list.length ? `Saved ${(list[0]?.[0] ?? paper.root).split("/").pop()}${at}` : `Nothing has changed since ${paper.root.split("/").pop()} was last saved`;
    say(done); map.again(done);
    pages.saved();
  } catch (e) {
    const lost = GONE.test((e as Error).message), no = lost ? `Not saved: ${(e as Error).message}. Save the paper somewhere else, or put it back and try again.` : `Not saved: ${(e as Error).message}`;
    failed = true; say(no, true, ...(lost && canMake() ? [["Save as…", () => void saveAs(false, "Its old folder has been moved, renamed or deleted. Everything on screen will be saved in a new one.")] as [string, () => void]] : [])); map.again(no);
  }
}
addEventListener("beforeunload", (e) => { if (dirty && !inApp) e.preventDefault(); });
beforeClose(leave);

// --- editor ---
let touched = false;
/** Marks the paragraph the cursor is in, for focusing on one at a time. */
const paragraph = ViewPlugin.fromClass(class {
  deco: DecorationSet;
  constructor(v: EditorView) { this.deco = this.build(v); }
  update(u: ViewUpdate) { if (u.docChanged || u.selectionSet || u.startState.field(model) !== u.state.field(model)) this.deco = this.build(u.view); }
  build(v: EditorView) { return Decoration.set(Decoration.line({ class: "now" }).range(v.state.doc.lineAt(v.lineBlockAt(v.state.selection.main.head).from).from)); }
}, { decorations: (p) => p.deco });
/** Once your line is past the middle of the window it stays put, and the page moves up behind it. */
function steady() {
  view.requestMeasure({
    key: "steady",
    read: () => { const c = view.coordsAtPos(view.state.selection.main.head); return c ? c.bottom - innerHeight * 0.58 : 0; },
    write: (by) => { if (by > 2) window.scrollBy({ top: by, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches || by > 200 ? "instant" : "smooth" }); },
  });
}
let begun = 0, counting = 0;
function words(region = 0) {
  const d = view.state.field(model).doc;
  return countWords(view.state.doc.toString(), d, region, d.cited.map((k) => d.bib.get(k)?.entry).filter((e) => !!e).map((e) => reference(e)).join("\n"));
}
/** Words in this section and in the whole paper, counting what you have chosen to. */
function counts(): Tally {
  const d = view.state.field(model).doc, r = d.regions[Math.min(here(), d.regions.length - 1)], w = words();
  return { sections: r.path.filter((p) => d.regions[p].level).map((p) => { const x = d.regions[p]; return { name: [x.mark, x.title.replace(/\\[a-zA-Z]+\s*|[{}$]/g, "")].filter(Boolean).join(" "), n: words(p).section }; }), body: w.body, abstract: w.abstract, refs: w.refs, total: w.body + (settings.abstract ? w.abstract : 0) + (settings.refs ? w.refs : 0), fresh: w.body + w.abstract - begun };
}
function tally() {
  counting = 0;
  const t = counts(), at = t.sections.at(-1), num = (x: number) => x.toLocaleString("en-GB"), part = (name: string, n: number) => el("span", "", `${name} `, el("b", "", num(n)));
  countEl.hidden = !settings.count;
  countEl.replaceChildren(...(at ? [part("Section", at.n)] : []), part("Paper", t.total));
  countEl.setAttribute("aria-label", `Word count. ${at ? `This section ${num(at.n)}, ` : ""}whole paper ${num(t.total)}`); countEl.title = "Word count. Click to choose what’s included.";
}
const count = () => { if (!counting) counting = window.setTimeout(tally, 350); };
const all = [Review.keys(() => review), drafting, EditorView.domEventHandlers({ contextmenu: (e, v) => openAt(v, e) }), spelling, adding, typing(() => adder.mention()), correcting(() => settings.correct), paragraph, found, lit, fromOthers, extensions(), EditorView.updateListener.of((u) => {
  if (u.docChanged || u.selectionSet) tasks.changed(u);
  if (u.docChanged) { exporter.moved((at) => u.changes.mapPos(at)); map.moved((at) => u.changes.mapPos(at, 1)); }
  back.changed(u);
  selbar.changed(u); review.changed(u); if (u.docChanged) lefts();
  if (modeOf(u.startState) !== modeOf(u.state)) showMode();
  if (u.docChanged) { markDirty(); finder.changed(u.changes); }
  for (const t of u.transactions) for (const e of t.effects) if (e.is(leftOut)) say(e.value);
  if (u.docChanged) { pinned = null; if (u.view.hasFocus) page.classList.add("writing"); count(); if (settings.steady && u.view.hasFocus && u.transactions.some((t) => t.isUserEvent("input"))) steady(); }
  if (u.selectionSet || u.docChanged) { touched ||= u.view.hasFocus || panel.focused; pages.follow(); }
  if (u.docChanged || u.selectionSet || u.focusChanged || u.startState.field(model) !== u.state.field(model)) queueMicrotask(() => refresh(u.docChanged));
  else if (u.geometryChanged) panel.place();
})];
const view = new EditorView({ state: EditorState.create({ doc: "", extensions: all }), parent: document.querySelector("#editor")! });
const adder = new Adder(view, { pictures: () => gallery(paper.root), get keep() { return paper.place?.add ? (f: File, as?: string) => keepPicture(f, paper.root, as) : null; }, findFolder: () => void attempt(findFolder), say, diagram: (done) => diagrams.show(diagramShelf, { pick: done, fresh: !view.state.field(model).doc.diagrams.size && !!paper.place }), task: () => review.start("todo"), suggest: () => review.start("edit"), async newBib() {
    if (!paper.place?.add) return null;
    const base = paper.root.includes("/") ? paper.root.slice(0, paper.root.lastIndexOf("/") + 1) : "";
    for (const n of ["refs", "references", ...Array.from({ length: 50 }, (_, i) => `refs-${i + 2}`)]) if (!(await paper.place.read(`${base}${n}.bib`))) return `${base}${n}.bib`;
    return null;
  } });
refDesk.add = (from) => adder.addWorks(() => from.getBoundingClientRect());
const panel = new Panel(view, {
  picture: (from, now, done) => adder.pickPicture(() => from.getBoundingClientRect(), now, done),
  works: (from, now, done) => adder.pickWorks(() => from.getBoundingClientRect(), now, done, "", () => from.focus({ preventScroll: true })),
  diagram: (now, done) => diagrams.show(diagramShelf, done ? { pick: done } : { edit: now }),
  added: (p) => say(`Added ${p.join(" and ")} to the document setup`),
});
margin.append(panel.dom);
const finder = new Find(view, { toggled: (open) => { if (open) { tasks.close(); back.close(); } page.classList.toggle("finding", open); if (open && pages.full) pages.size(false); }, touch: () => { touched = true; pinned = null; } });
const tasks = new Tasks(view, {
  start: (way) => { if (!caretShown()) view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: "center" }) }); review.start(way); }, name: () => settings.name, named: (name) => set({ name }),
  toggled: (open) => { if (open) { finder.close(); back.close(); } page.classList.toggle("finding", open); tasksEl.setAttribute("aria-pressed", String(open)); if (open && pages.full) pages.size(false); }, touch: () => { touched = true; pinned = null; },
});
const back = new ReturnBox(view, { toggled: (open) => { if (open) { finder.close(); tasks.close(false); if (view.state.field(model).session) closePanel(view, false); if (pages.full) pages.size(false); } page.classList.toggle("finding", open); }, touch: () => { touched = true; pinned = null; } });
const review = new Review(view, { say, by: () => (modeOf(view.state) === "review" ? settings.name.trim() : ""), show: (from) => tasks.showNote(from), opened: () => { selbar.hide(); if (slim.matches) tasks.close(false); } });
const task = { name: "Add a task", title: "Write a task about this (Ctrl+Alt+M)", run: () => review.start("todo") }, wording = { name: "Suggest an edit", title: "Write new wording, to accept or reject later (Ctrl+Alt+E)", run: () => review.start("edit") };
const selbar = new SelBar(view, (words) => (modeOf(view.state) === "view" ? [] : modeOf(view.state) === "review" ? [...(words ? [wording] : []), task, { name: "Add a note", title: "Write a note about this", run: () => review.start("note") }, ...(words ? [{ name: "Suggest deleting", title: "Suggest taking these words out (Delete)", run: () => review.strike() }] : [])] : !words ? [] : [
  { name: "Bold", title: "Bold (Ctrl+B)", run: () => { style("textbf")(view); } }, { name: "Italic", title: "Emphasis (Ctrl+I)", run: () => { style("emph")(view); } },
  task, wording,
]));
noteDesk.tick = (from) => tasks.tick(from); noteDesk.show = (from) => { if (notesIn(view.state).some((n) => n.from === from && n.kind === "point")) showPlan({ at: from }); else tasks.showNote(from); };
margin.prepend(finder.dom, tasks.dom, back.dom);

// --- the printed pages ---
const slim = matchMedia("(max-width: 1080px)"), pressEl = document.querySelector<HTMLElement>("#press")!, barEl = document.querySelector<HTMLElement>("#bar")!;
const pages = new Pages({
  desk() {
    const place = paper.place;
    if (!place?.press) return null;
    const doc = view.state.doc.toString(), d = view.state.field(model).doc;
    return { press: place.press, root: paper.root, engine: engineOf(doc.slice(0, d.bodyFrom)), texts: takeApart(paper.root, doc), where: touched ? whereIs(paper.root, doc, view.state.selection.main.head) : null, label: placeName };
  },
  save: async () => { if (dirty || !paper.place) await saveFile(); return !dirty && !!paper.place; },
  go(path, line, near) {
    const doc = view.state.doc.toString(), d = view.state.field(model).doc, from = startOf(paper.root, doc, path, line);
    if (from === null) return;
    if (from > d.bodyTo) { toRefs(); return; }
    // A paragraph can be one long line, or many: look for the words themselves nearby.
    const a = Math.max(0, doc.lastIndexOf("\n\n", from - 1)), z = doc.indexOf("\n\n", from), part = doc.slice(a, z < 0 ? undefined : z);
    let at = from;
    for (const w of near.split("\n").filter(Boolean)) { const hits = [...part.matchAll(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].map((m) => a + m.index); if (hits.length) { at = hits.reduce((x, y) => (Math.abs(y - from) < Math.abs(x - from) ? y : x)); break; } }
    if (at === from) at += /^\s*/.exec(doc.slice(from))![0].length;
    touched = true; pinned = null; view.focus();
    view.dispatch({ selection: { anchor: at }, effects: [quietly.of(null), EditorView.scrollIntoView(at, { y: "center" })] });
  },
  changed() {
    page.classList.toggle("paged", pages.open); document.documentElement.classList.toggle("full-pages", pages.full);
    for (const n of [barEl, view.dom]) n.inert = pages.full;
    pressEl.setAttribute("aria-pressed", String(pages.open)); pressEl.classList.toggle("busy", pages.busy);
    pressEl.querySelector(".pip-n")!.textContent = pages.trouble && !pages.open ? String(pages.trouble) : "";
    pressEl.setAttribute("aria-label", `PDF preview${pages.trouble ? `, ${pages.trouble} ${pages.trouble === 1 ? "problem" : "problems"}` : ""}`);
    view.requestMeasure();
  },
  send: () => showExport(), narrow: () => slim.matches,
});
margin.append(pages.dom);
slim.addEventListener("change", () => { if (pages.open && slim.matches) pages.size(true); });
/** A place in the paper, as a person would name it. */
function placeName(path: string, line: number): string {
  const doc = view.state.doc.toString(), d = view.state.field(model).doc, at = startOf(paper.root, doc, path, line);
  if (at === null) return path;
  if (at > d.bodyTo) return path.endsWith(".bib") ? "References" : path;
  if (at < d.bodyFrom) return "Document setup";
  const r = d.regions[regionAt(d, at)];
  return r.level ? [r.mark, r.title.replace(/\\[a-zA-Z]+\s*|[{}$]/g, "")].filter(Boolean).join(" ") : "Opening";
}
const canPress = () => {
  if (inApp || paper.place?.press) return true;
  say("The PDF preview needs the Windows app, which uses the LaTeX installed on your computer", true); return false;
};
function showPages() { if (canPress()) { pages.toggle(dirty); if (!pages.open) view.focus(); } }
/** What to call a file made from this paper. */
const fileName = () => { const stem = paper.root.split("/").pop()!.replace(/\.tex$/i, ""); return (/^(main|paper|root|ms|manuscript|article)$/i.test(stem) && paper.place ? paper.place.name : stem).replace(/[<>:"/\\|?*]+/g, "-"); };
/** Makes the PDF if need be, and asks where to keep it. */
async function savePdf(): Promise<string | null> {
  if (!(await pages.ready())) throw new Error("LaTeX couldn’t make the PDF. The preview lists the problems.");
  return paper.place!.press!.save(paper.root, `${fileName()}.pdf`);
}
/** Everything about getting the paper out: the checks, the PDF and the files. */
function showExport(kind?: "pdf" | "word" | "md" | "zip") {
  const desk: ExportDesk = {
    name: paper.place ? `${paper.place.name} / ${paper.root}` : paper.root, id: paper.place ? idOf(paper.place, paper.root) : paper.root, dirty: () => dirty, press: inApp || !!paper.place?.press, pages: () => pages.count,
    async facts() {
      const text = view.state.doc.toString(), { doc } = view.state.field(model), base = baseOf(), all = await paper.place?.pictures?.().catch(() => null);
      return { text, doc, notes: notesIn(view.state), flags: tasks.live(), issues: survey(text, doc, paper.root, paper.missing).issues, words: counts().total, slips: speaking() ? howMany(view) : null, press: inApp || !!paper.place?.press, problems: pages.verdict, pictures: all?.filter((p) => p.startsWith(base)).map((p) => p.slice(base.length)) ?? null, missing: lost([...new Set(mentions(text).map((m) => m.name))]) };
    },
    paper: () => ({ text: view.state.doc.toString(), doc: view.state.field(model).doc, notes: notesIn(view.state), stem: fileName() }), back: () => void attempt(() => fromWord()),
    make: () => pages.ready(), pdf: savePdf, parcel, face: (w) => pages.face(w), preview: () => { if (!pages.open) pages.show(false); }, open: (path, show) => void openSaved(path, show).catch((e) => say((e as Error).message, true)),
    go(p) {
      if (p.at !== undefined) { if (!tasks.showNote(p.at, true)) goNear(p.at); }
      else if (p.go === "flags") tasks.show("flags"); else if (p.go === "pdf") { if (!pages.open) pages.show(false); pages.list_(); } else if (p.go === "spelling") proof(); else if (p.go === "pictures") void library.show(shelf); else if (p.go === "refs") toRefs(); else if (p.go === "words") counter.show(settings.count ? countEl : null);
    },
  };
  exporter.show(desk, kind);
}
/** Opens a file sent back from Word, to go through its changes. */
async function fromWord(given?: File) {
  const f = given ?? (await askFile(".docx")); if (!f) return;
  let parts: Map<string, string>;
  try { const dec = new TextDecoder(); parts = new Map([...(await unzip(new Uint8Array(await f.arrayBuffer()), WANTED))].map(([k, v]) => [k, dec.decode(v)])); } catch { throw new Error(`${f.name} couldn’t be read. Save it as a .docx in Word, then open it again.`); }
  const w = readWord(parts), sent: Sent | null = w.id ? await recall(w.id).catch(() => null) : null, text = view.state.doc.toString(), { doc } = view.state.field(model);
  // The words are worked out the way they are sent, so that the same paragraph reads the same.
  const mine = toWord(text, doc, { pics: new Map(), edits: [], tasks: [], track: false, id: "", when: new Date() }).lines, m = matchWord(text, doc, mine, w, sent, notesIn(view.state));
  if (m.of > 4 && m.hits < m.of * .3) throw new Error(`${f.name} doesn’t match this paper: ${m.hits} of its ${m.of} paragraphs are here. Open the paper it came from, then try again.`);
  if (modeOf(view.state) !== "review") change(view, "review");
  // The change of mode opens Tasks, and this takes its place.
  setTimeout(() => back.show(f.name, w.id, m));
}
/** Shows a place in the paper, and leaves the cursor there. */
function goNear(at: number) { touched = true; pinned = null; view.focus(); view.dispatch({ selection: { anchor: at }, effects: [quietly.of(null), EditorView.scrollIntoView(at, { y: "center" })] }); }
/** Gathers what a journal needs: the sources, the pictures and styles they use, and the finished reference list. */
async function parcel(): Promise<Parcel | null> {
  const place = paper.place;
  if (!place?.press) return null;
  const doc = view.state.doc.toString(), d = view.state.field(model).doc, notes = notesIn(view.state).filter((n) => !n.command), base = baseOf(), texts = takeApart(paper.root, doc), all = await place.pictures();
  // When a picture is there in several kinds, LaTeX takes the one named, or else the first of these.
  const kinds = ["pdf", "png", "jpg", "jpeg"], kind = (p: string) => kinds.indexOf(p.split(".").pop()!.toLowerCase()), found = all.filter((p) => p.startsWith(base) && usesOf(doc, p.slice(base.length), d.graphics).length);
  const used = found.filter((p) => { const uses = usesOf(doc, p.slice(base.length), d.graphics), plainly = uses.some((m) => stemOf(m.name) === m.name); return uses.some((m) => m.name.endsWith(p.slice(stemOf(p).length)) && stemOf(m.name) !== m.name) || (plainly && !found.some((q) => q !== p && stemOf(q) === stemOf(p) && kind(q) < kind(p))); }), own: [string, Uint8Array<ArrayBuffer>][] = [];
  for (const s of styles(doc.slice(0, d.bodyFrom) + doc.slice(d.bodyTo))) { const b = await place.read(`${base}${s}`); if (b) own.push([`${base}${s}`, b as Uint8Array<ArrayBuffer>]); }
  const some = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`, tex = [...texts.keys()].filter((p) => /\.tex$/i.test(p)).length, bib = texts.size - tex;
  return {
    notes: notes.length, has: [some(tex, "LaTeX file"), ...(used.length ? [some(used.length, "picture")] : []), ...(bib ? ["Your references, and the finished reference list"] : []), ...(own.length ? [some(own.length, "style file")] : [])],
    async send(withNotes) {
      const bbl = (await pages.ready()) ? await place.press!.read(paper.root, "bbl") : null;
      const out: [string, Uint8Array<ArrayBuffer>][] = [], inside = [...texts.keys()].every((p) => p.startsWith(base)), as = (p: string) => (inside ? p.slice(base.length) : p);
      for (const [p, t] of withNotes ? texts : takeApart(paper.root, withoutNotes(doc, notes))) out.push([as(p), encode(t, paper.parts.get(p)?.format ?? plain) as Uint8Array<ArrayBuffer>]);
      for (const p of used) { const b = await place.read(p); if (b) out.push([as(p), b as Uint8Array<ArrayBuffer>]); }
      for (const [p, b] of own) out.push([as(p), b]);
      if (bbl) out.push([as(paper.root.replace(/\.tex$/i, ".bbl")), bbl]);
      return saveZip(`${fileName()}.zip`, await zip(out));
    },
  };
}
peek(view);
onChecked(() => { paintRefs(view.contentDOM, view.state.field(model).doc); panel.judged(); view.requestMeasure(); });
onFocusPanel((fresh) => { touched = true; panel.update(); panel.focus(fresh); refresh(); keepClear(); if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => panel.refit())); });

/** In a narrow window the column sits along the bottom: scroll whatever it edits out from under it. */
function keepClear() {
  if (getComputedStyle(panel.dom).position !== "fixed") return;
  view.requestMeasure({
    read: () => {
      const o = view.contentDOM.querySelector(".o.open")?.getBoundingClientRect();
      return o ? Math.min(o.bottom - panel.dom.getBoundingClientRect().top + 16, o.top - 16) : 0;
    },
    write: (by) => { if (by > 0) window.scrollBy(0, by); },
  });
}

const focusRule = el("style");
document.head.append(focusRule);
let outlineKey = "", pinned: number | null = null;
const TOP = 78;
/** The section at the top of the window. */
function reading(): number {
  const { doc } = view.state.field(model), h = TOP + 70 - view.documentTop;
  return h <= 0 ? 0 : regionAt(doc, view.lineBlockAtHeight(h).to);
}
function caretShown(): boolean {
  const c = view.coordsAtPos(Math.min(view.state.selection.main.head, view.state.doc.length));
  return !!c && c.bottom > TOP && c.top < innerHeight;
}
/** The one section everything agrees on: the outline, the top line and the fading. It follows your cursor, or your reading once you scroll away from it. */
const here = () => pinned ?? (touched && caretShown() ? currentRegion(view.state) : reading());

function refresh(redo = false) {
  const { doc, session } = view.state.field(model);
  panel.update();
  page.classList.toggle("reading", !!session);
  const active = settings.fade && modeOf(view.state) === "edit" && touched && (view.hasFocus || panel.focused || adder.open), r = Math.min(here(), doc.regions.length - 1), path = doc.regions[r].path;
  page.classList.toggle("focusing", active);
  page.classList.toggle("para", active && settings.para && pinned === null && caretShown());
  const rule = active ? `#page.focusing .cm-content [data-r]:not([data-r="${r}"]){color:var(--fade);--num:var(--fade)}${path.map((p) => `#page.focusing .cm-content .h[data-r="${p}"]`).join()}{color:var(--ink);--num:var(--accent)}${r ? "#page.focusing .env.blk{color:var(--fade)}" : ""}` : "";
  if (focusRule.textContent !== rule) focusRule.textContent = rule;
  if (redo || !outlineKey) {
    const key = doc.regions.map((x) => x.mark + x.title + x.level).join("|") + doc.macros;
    if (key !== outlineKey) {
      outlineKey = key;
      nav.classList.toggle("roman", doc.roman);
      nav.replaceChildren(...doc.regions.slice(1).map((x, i) => {
        const b = el("button", `lv${x.level}`, el("span", "n", x.mark), el("span", "", richText(x.title, doc)));
        b.type = "button"; b.onclick = () => jump(i + 1);
        return b;
      }));
      hereEl.dataset.r = "";
    }
  }
  const goal = notesIn(view.state).find((m) => m.kind === "aim" && m.region === r)?.text ?? "";
  if (hereEl.dataset.r === String(r) && nav.dataset.aim === goal && nav.dataset.r === String(r)) return;
  hereEl.dataset.r = nav.dataset.r = String(r); count();
  hereEl.hidden = doc.regions.length < 2;
  hereEl.querySelector(".n")!.textContent = r ? doc.regions[r].mark : "";
  hereEl.querySelector(".t")!.replaceChildren(r ? richText(doc.regions[r].title, doc) : "Sections");
  hereEl.setAttribute("aria-label", `Sections. Now in ${r ? doc.regions[r].title : "the opening"}`);
  nav.dataset.aim = goal;
  [...nav.children].forEach((n, i) => {
    const x = doc.regions[i + 1], b = n as HTMLElement;
    b.hidden = x.level > 1 && !(path[1] !== undefined && x.path[1] === path[1]);
    b.classList.toggle("on", path.includes(i + 1));
    b.querySelector(".aim")?.remove();
    if (i + 1 === r && goal) b.lastElementChild!.append(el("span", "aim", goal));
    if (i + 1 === r) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
  });
  const cur = nav.querySelector<HTMLElement>("[aria-current]");
  // Keep it in view, with a little of what comes before and after it.
  if (cur) { const a = cur.getBoundingClientRect().top - nav.getBoundingClientRect().top, h = nav.clientHeight; if (a < 40 || a > h - 90) nav.scrollTop += a - h / 3; }
  else nav.scrollTop = 0;
}
function jump(i: number) {
  const w = view.state.field(model).doc.wraps.find((x) => x.region === i && x.style[0] === "h");
  if (!w) return;
  touched = true; pinned = i;
  view.focus();
  view.dispatch({ selection: { anchor: w.close }, effects: [quietly.of(null), EditorView.scrollIntoView(w.open, { y: "start", yMargin: 20 })] });
  refresh();
}
// Moving by hand lets go of the section last jumped to.
for (const e of ["wheel", "touchmove", "mousedown", "keydown"]) addEventListener(e, (x) => { if (!(x.target as Element).closest?.(".palette, .pop, #outline")) pinned = null; }, { passive: true, capture: true });
let waiting = false;
addEventListener("scroll", () => { if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; refresh(); }); } }, { passive: true });
addEventListener("pointermove", () => page.classList.remove("writing"), { passive: true });
document.addEventListener("focusin", () => refresh());
document.addEventListener("focusout", () => setTimeout(refresh));
new ResizeObserver(() => panel.place()).observe(page);

// --- commands ---
const palette = new Palette(() => view.focus());
const sections = (group?: string): Item[] => {
  const { doc } = view.state.field(model), r = here();
  return doc.regions.slice(1).map((x, i) => ({ name: x.title, title: () => richText(x.title, doc), num: x.mark, level: x.level, group, deep: !!group, current: !group && i + 1 === r, run: () => jump(i + 1) }));
};
/** Ctrl+K. It opens on the few things you are likely to want next; everything else is found by typing. */
function commands(): Item[] {
  const { doc } = view.state.field(model);
  const look = (name: string, s: Partial<typeof defaults>): Item => ({ group: "Settings", name, deep: true, run: () => set(s) });
  const next = (name: string, hint: string | undefined, run: () => void): Item => ({ group: "Paper", name: name.replace("?:", "?"), hint, run, title: () => { const [a, b] = name.split(": "); return el("span", "", a, ...(b ? [" ", el("span", "p-more", b)] : [])); } });
  const m = modeOf(view.state), way = (to: Mode, name: string): Item[] => (m === to ? [] : [{ ...next(name, "Ctrl Shift E", () => change(view, to)), deep: to !== "review" && m === "edit" }]);
  const list: Item[] = [
    ...(dirty || !paper.place ? [next("Save", "Ctrl S", () => void saveFile())] : []),
    next(pages.open ? (dirty ? "Update the PDF preview" : "Close the PDF preview") : "Open the PDF preview", "Ctrl Enter", showPages),
    next("Export: checks, the PDF, and Word, Markdown, and files for a journal", undefined, () => showExport()),
    ...way("edit", "Edit: write in the paper"), ...way("review", "Review: suggest edits and add tasks without changing the paper"), ...way("view", "View: read the paper without tasks, notes or controls"),
    next("Find and replace", "Ctrl F", () => finder.show()),
    { ...next("Check the spelling", "F7", proof), deep: !howMany(view) },
    ...(ownWords().length ? [{ ...next("Dictionary: words added to this paper", undefined, showWords), deep: true }] : []),
    next("Tasks: to do, suggested edits and notes", "Ctrl Shift L", showTasks),
    { ...next("Add a task: about the selected words", "Ctrl Alt M", () => review.start("todo")), deep: true }, { ...next("Suggest an edit: to the selected words", "Ctrl Alt E", () => review.start("edit")), deep: true },
    { ...next("Editing flags: repeated words, missing references, writing style and sentence lengths", undefined, () => tasks.show("flags")), deep: true },
    next("Pictures", undefined, () => void library.show(shelf)), next("Diagrams: drawn with TikZ, kept in one file", undefined, () => diagrams.show(diagramShelf)),
    next("Plan: sections and their points, with figures, tables and quotations", undefined, () => showPlan()),
    { ...next("Sections and files: arrange them, and see the structure and the links between them", undefined, () => showPlan({ all: true })), deep: true },
    ...(paper.place?.git ? [{ ...next("Changes: what is new, earlier versions, sharing", "Ctrl Shift G", showChanges), name: "Changes versions history sharing git commit push pull send get" }, next("Passage history: earlier wordings of a paragraph", "Ctrl Shift H", showPast)] : []),
    next("Settings: theme, text size, focus, spelling", undefined, () => looks.show(null)),
    { group: "Paper", name: "Word count: section, paper, and what to leave out", deep: true, run: () => counter.show(settings.count ? countEl : null) },
    { group: "Paper", name: "Export save the PDF send to a journal submit zip arXiv", title: () => document.createTextNode("Export the PDF or the files for a journal"), deep: true, run: () => showExport("pdf") },
    { group: "Paper", name: "Changes from Word: open a marked-up docx, tracked changes, comments", title: () => document.createTextNode("Bring back changes from Word…"), deep: true, run: () => void attempt(() => fromWord()) }, { group: "Paper", name: "Export to Word docx", title: () => document.createTextNode("Export to Word"), deep: true, run: () => showExport("word") }, { group: "Paper", name: "Export to Markdown md", title: () => document.createTextNode("Export to Markdown"), deep: true, run: () => showExport("md") },
    { group: "Style", deep: true, name: "Bold", hint: "Ctrl B", run: () => { style("textbf")(view); } },
    { group: "Style", deep: true, name: "Emphasis", hint: "Ctrl I", run: () => { style("emph")(view); } },
    { group: "References", deep: true, name: "Add references: DOI, arXiv, BibTeX or title", run: () => { const c = view.coordsAtPos(view.state.selection.main.head); adder.addWorks(() => (c && c.top > TOP && c.bottom < innerHeight ? new DOMRect(c.left, c.top, 0, c.bottom - c.top) : new DOMRect(innerWidth / 2 - 260, 90, 0, 0))); } },
    ...(doc.cited.some((k) => doc.bib.get(k)?.entry) ? [{ group: "References", deep: true, name: "Check every DOI with Crossref", run: () => { toRefs(); void checkAll(doc.cited.flatMap((k) => doc.bib.get(k)?.entry ?? [])); } }] : []),
    ...sections("Section"),
    ...fileCommands().map((x) => ({ ...x, deep: true })),
    ...doc.files.map((f): Item => ({ group: "Files", name: f.path, deep: true, run: () => goTo(f.path, f.open) })),
    ...(["auto", "light", "dark"] as const).filter((t) => t !== settings.theme).map((t) => look(t === "auto" ? "Match system theme" : `${t === "light" ? "Light" : "Dark"} theme`, { theme: t })),
    look(settings.fade ? "Turn off fading while you write" : "Turn on fading while you write", { fade: !settings.fade }),
    look(settings.para ? "Fade everything but this section" : "Fade everything but this paragraph", { para: !settings.para, fade: true }),
    look(settings.steady ? "Let the current line move down the page" : "Keep the current line at a steady height", { steady: !settings.steady }),
    look(settings.correct ? "Turn off autocorrect" : "Turn on autocorrect", { correct: !settings.correct }),
    look(settings.count ? "Hide the word count" : "Show the word count", { count: !settings.count }), look(settings.contrast ? "Standard contrast" : "High contrast", { contrast: !settings.contrast }),
    look("Larger text", { size: Math.min(28, settings.size + 1) }), look("Smaller text", { size: Math.max(15, settings.size - 1) }),
    ...adder.things().map((t): Item => ({ group: "Add", deep: true, name: `Add insert ${t.name} ${t.also}`, title: () => document.createTextNode(t.name), run: () => t.run("") })),
  ];
  // What only writing can do isn't offered while reviewing or reading.
  return m === "edit" ? list : list.filter((x) => !["Add", "Style"].includes(x.group ?? "") && !x.name.startsWith("Add references"));
}
const fileCommands = (): Item[] => [
  { group: "Paper", name: "Save as…", hint: "Ctrl Shift S", run: () => void saveAs(false) }, { group: "Paper", name: "Save a copy…", deep: true, run: () => void saveAs(true) },
  { group: "Paper", name: "Open a paper’s folder…", hint: "Ctrl Shift O", run: () => void attempt(openFolder) },
  { group: "Paper", name: "Open a single file, LaTeX or Markdown…", hint: "Ctrl O", run: () => void attempt(openFile) },
  { group: "Paper", name: "Start a new paper: templates…", ...(inApp ? { hint: "Ctrl N" } : {}), run: () => starter.show() },
];
/** The file you are in. */
function fileNow(): string {
  const at = touched && caretShown() ? view.state.selection.main.head : view.lineBlockAtHeight(Math.max(0, TOP + 70 - view.documentTop)).to;
  return fileAt(view.state.field(model).doc, at) ?? paper.root;
}
const others = async (): Promise<Item[]> => (await recents()).filter((r) => !paper.place || r.id !== idOf(paper.place, paper.root)).map((r) => ({ group: "Recent", name: `${r.name} / ${r.root}`, run: () => void attempt(() => openRecent(r)) }));
const paperBox = new PaperMenu(() => view.focus()), looks = new LookSheet(() => view.focus(), () => settings, set), exporter = new Exporter(() => view.focus()), counter = new CountSheet(() => view.focus(), counts, () => settings, set);
const map = new PlanView(() => view.focus());
const importer = new Importer({
  back: () => view.focus(), folders: canMake, folder: () => askFolder(),
  async make(files, folder) { if (canMake()) return newPaper(files, folder); download(await zip([...files]), `${folder}.zip`); return true; },
});
const starter = new Starter(() => view.focus(), newPaper, canMake, () => void attempt(openFile));
/** A Markdown file dropped anywhere becomes a paper. */
addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file")) e.preventDefault(); });
addEventListener("drop", (e) => {
  if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
  const files = [...(e.dataTransfer?.files ?? [])], f = files.find((x) => MD.test(x.name)), word = files.find((x) => /\.docx$/i.test(x.name)); if (!files.length) return;
  e.preventDefault(); if (word && !f) { e.stopPropagation(); void attempt(() => fromWord(word)); } if (f) { e.stopPropagation(); void attempt(async () => importer.show({ name: f.name, text: decodeLoosely(new Uint8Array(await f.arrayBuffer())), place: null, path: f.name })); }
});
// --- pictures ---
const library = new Library(() => view.focus());
const diagrams = new DiagramLibrary(() => view.focus());
/** Changes made from a screen of its own, as one step that can be undone. */
const arrange = (changes: Change[], whole = true) => view.dispatch({ changes, filter: whole, userEvent: "arrange" });
/** Diagrams are drawn by themselves once the person has asked for it in this paper. */
const drawsKey = () => `draws:${paper.place ? idOf(paper.place, paper.root) : ""}`;
let headOf: { doc: unknown; head: string } = { doc: null, head: "" };
setEasel(() => {
  const { doc } = view.state.field(model), text = view.state.doc.toString();
  if (headOf.doc !== doc) headOf = { doc, head: prelude(text, doc) };
  return { press: paper.place?.press ?? null, root: paper.root, engine: engineOf(headOf.head), head: headOf.head, may: !!localStorage.getItem(drawsKey()), allow: () => { try { localStorage.setItem(drawsKey(), "1"); } catch { /* private window */ } } };
});
/** Where the diagrams are kept, or will be: a name no other file has. */
function diagramPath(): string {
  const { doc } = view.state.field(model), base = baseOf();
  if (doc.library) return doc.library.path;
  const taken = new Set([...inPaper(), ...paper.parts.keys(), ...paper.loose, ...paper.gone.keys()].map((p) => p.toLowerCase()));
  return base + ["diagrams.tex", "tikz-diagrams.tex", "paper-diagrams.tex"].find((p) => !taken.has((base + p).toLowerCase()))!;
}
function diagramShelf(): DiagramShelf {
  const { doc } = view.state.field(model), text = view.state.doc.toString(), path = diagramPath(), base = baseOf(), arg = path.slice(base.length);
  const now = () => ({ s: view.state.doc.toString(), d: view.state.field(model).doc }), first = () => !now().d.library;
  return {
    text, doc, name: paper.place?.name ?? paper.root, can: !!paper.place && !!doc.bodyFrom, folder: () => void attempt(findFolder), path: arg,
    goAt: (at) => { touched = true; view.focus(); const o = view.state.field(model).doc.objs.find((x) => x.from === at); view.dispatch({ selection: { anchor: at, head: o?.to ?? at }, effects: EditorView.scrollIntoView(at, { y: "center" }) }); },
    put: (name) => { writing(); view.focus(); adder.diagram(name); },
    add: (name, code) => { const { s, d } = now(); arrange(newFile(addDiagram(s, d, name, code, arg), path, arg), !first()); }, change: (name, code) => { const { s, d } = now(); arrange(setCode(s, d, name, code)); },
    rename: (name, to) => { const { s, d } = now(); arrange(renameDiagram(s, d, name, to)); }, remove: (name) => { const { s, d } = now(); arrange(removeDiagram(s, d, name)); },
    adopt: (at, name) => { const { s, d } = now(); arrange(newFile(adopt(s, d, at, name, arg), path, arg), !first()); }, undo: () => { undo(view); },
    allow: () => { if (doc.diagrams.size || strays(text, doc).length || paper.place?.press) { try { localStorage.setItem(drawsKey(), "1"); } catch { /* private window */ } } },
  };
}
/** LaTeX names a file from where the paper is, and the paper's folder can be above that. */
const newFile = (c: Change[], path: string, arg: string) => (path === arg ? c : c.map((x) => (x.insert.startsWith(`\ue002${arg}\n`) ? { ...x, insert: `\ue002${path}${x.insert.slice(1 + arg.length)}` } : x)));

// --- the plan ---
function showPlan(how: { all?: boolean; at?: number } = {}) { map.show(scene, planDesk, how); void findLoose().catch(() => {}); }
function planDesk(): PlanDesk {
  const { doc } = view.state.field(model), text = view.state.doc.toString();
  return {
    text, doc, apply: (c) => arrange(c), go: (at) => goNear(at),
    write(r) { writing(); const { changes, caret } = startWriting(text, r); touched = true; pinned = null; view.focus(); view.dispatch({ changes, selection: { anchor: caret }, effects: [quietly.of(null), EditorView.scrollIntoView(caret, { y: "center" })], userEvent: "arrange" }); },
    make, pictures: () => gallery(paper.root), keep: paper.place?.add ? (f) => keepPicture(f, paper.root) : null, folder: () => void attempt(findFolder),
    sketch: (done) => diagrams.show(() => { const x = diagramShelf(); return { ...x, goAt: (at) => map.leave(() => x.goAt(at)), folder: () => map.leave(x.folder) }; }, { pick: done, fresh: !!paper.place }),
  };
}
/** Puts something the plan asks for in the paper, where it was planned, and stays in the Plan. What was planned becomes its caption. */
function make(t: Thing, name = ""): { at: number; news: string } | null {
  const s = view.state.doc.toString(), d = view.state.field(model).doc, n = notesIn(view.state).find((x) => x.from === t.planned!.from && x.kind === "point"); if (!n) return null;
  const words = safe(n.text), said = (src: string) => src.replace("\\caption{}", () => `\\caption{${words}}`);
  const [src, packages] = ({
    figure: () => [figure([name], words), ["graphicx"]], diagram: () => [figureOf(name, words), []], graph: () => [said(blankGraph), ["pgfplots"]], table: () => [said(blankTable(4, 3)), ["booktabs"]],
    equation: () => ["\\begin{equation}\n  x = y\n\\end{equation}", []], quotation: () => [`\\begin{quote}\n${words}\n\\end{quote}`, []], code: () => ["\\begin{verbatim}\n\n\\end{verbatim}", []],
  } as Record<Thing["sort"], () => [string, string[]]>)[t.sort]();
  const from = s.lastIndexOf("\n", n.from - 1) + 1, near = /\S/.test(s.slice(s.lastIndexOf("\n", from - 2) + 1, Math.max(0, from - 1))), below = /^\n[ \t]*[^\s%]/.test(s.slice(n.to)), extra = need(s, d, packages);
  const pre = near && t.sort !== "equation" ? "\n" : "", at = from + pre.length + (extra.change && extra.change.from < from ? extra.change.insert.length : 0);
  arrange([...(extra.change ? [extra.change] : []), { from, to: n.to, insert: `${pre}${src}${below ? "\n" : ""}` }]);
  if (t.sort === "figure") void prepare(view.state.doc.toString(), view.state.field(model).doc.graphics).then(redraw);
  return { at, news: `Added the ${t.name.toLowerCase()} to the paper${extra.added.length ? `, and ${extra.added.join(" and ")} to the document setup` : ""}` };
}
const baseOf = () => (paper.root.includes("/") ? paper.root.slice(0, paper.root.lastIndexOf("/") + 1) : "");
const same = (a: Uint8Array | null, b: Uint8Array | null) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
async function shelf(): Promise<Shelf> {
  const { doc } = view.state.field(model), text = view.state.doc.toString(), place = paper.place;
  await prepare(text, doc.graphics);
  const pictures = place ? await gallery(paper.root) : null;
  // A name just left behind isn't a picture of its own.
  const old = new Set(paper.renames.map((r) => r.from).filter((f) => !usesOf(text, f.slice(baseOf().length), doc.graphics).length).map((f) => stemOf(f.slice(baseOf().length))));
  return {
    text, doc, name: place?.name ?? paper.root, pictures: pictures?.filter((p) => !old.has(stemOf(p.name))) ?? null, missing: lost([...new Set(mentions(text).map((m) => m.name))]),
    folder: () => void attempt(findFolder), canKeep: !!place?.add, canRename: !!place?.add && !!place.remove,
    goAt: (at) => { touched = true; view.focus(); const o = view.state.field(model).doc.objs.find((x) => x.from === at); view.dispatch({ selection: { anchor: at, head: o?.to ?? at }, effects: EditorView.scrollIntoView(at, { y: "center" }) }); },
    put: (name) => { writing(); view.focus(); adder.figure([name]); }, add: (files) => { writing(); adder.keep(files); },
    rename: renamePicture,
    swap: (name, from) => adder.pickPicture(() => from.getBoundingClientRect(), name, (to) => { const now = view.state.doc.toString(); view.dispatch({ changes: swapped(now, name, to, view.state.field(model).doc.graphics), userEvent: "arrange" }); void library.again(`Replaced with ${to}`); }),
    undo: async () => { undo(view); await watchPictures(); },
  };
}
/** Gives a picture a new name, in the folder and the paper. The old file stays until the paper is saved, so nothing on disk is ever left pointing at a missing one. */
async function renamePicture(name: string, want: string): Promise<string | null> {
  const place = paper.place, to = fileStem(want), base = baseOf(), stem = stemOf(name), dir = name.slice(0, name.lastIndexOf("/") + 1), { graphics } = view.state.field(model).doc;
  if (!place?.add || !place.remove) return "This folder can only be read";
  if (!to || to !== want.trim()) return "Use letters, numbers and dashes, with no spaces";
  const files = (await place.pictures()).filter((p) => p.startsWith(base) && stemOf(p.slice(base.length)) === stem), taken = (await place.pictures()).some((p) => stemOf(p).toLowerCase() === `${base}${dir}${to}`.toLowerCase());
  if (!files.length) return `${name} is no longer in the folder`;
  if (taken) return `There is already a picture called ${to}`;
  const made: { from: string; to: string }[] = [];
  try {
    for (const f of files) {
      const b = (await place.read(f))! as Uint8Array<ArrayBuffer>, next = join("", `${base}${dir}${to}${f.slice(stemOf(f).length)}`);
      if (!(await place.add(next, b))) throw new Error(`There is already a file called ${next}`);
      made.push({ from: f, to: next });
    }
  } catch (e) { for (const m of made) await place.remove(m.to).catch(() => {}); return (e as Error).message; }
  paper.renames.push(...made);
  const now = view.state.doc.toString(), changes = renamed(now, name, to, graphics);
  for (const m of mentions(now)) forget(m.name);
  // Learn the new files' shapes first, so the page doesn't jump.
  await prepare(changes.map((c) => `\\includegraphics{${mentions(now).find((m) => m.from <= c.from && c.to <= m.to)!.name.replace(/[^/]+$/, (x) => to + x.slice(stemOf(x).length))}}`).join(), graphics);
  if (changes.length) view.dispatch({ changes, userEvent: "arrange" });
  else if (!dirty) await settleNames();
  void library.again(changes.length ? `Renamed, and updated in ${changes.length === 1 ? "one place" : `${changes.length} places`}. Save to finish.` : "Renamed");
  return null;
}
/** After a save, removes whichever of a renamed picture's two files the paper doesn't use. Only ever an exact copy, and never one another .tex file asks for. */
async function settleNames() {
  const place = paper.place, list = paper.renames;
  if (!place?.remove || !list.length) return;
  paper.renames = [];
  const base = baseOf(), dirs = view.state.field(model).doc.graphics, text = view.state.doc.toString(), other: string[] = [];
  for (const p of (await place.sources?.()) ?? []) if (!inPaper().has(p)) { const b = await place.read(p); if (b) other.push(new TextDecoder().decode(b)); }
  // Another file may name it from a folder of its own, so its last part is enough to keep it.
  const asked = (f: string) => { const last = stemOf(f.split("/").pop()!); return other.some((t) => mentions(t).some((m) => stemOf(m.name.split("/").pop()!) === last)); };
  for (const r of list) {
    const old = usesOf(text, r.from.slice(base.length), dirs).length > 0, now = usesOf(text, r.to.slice(base.length), dirs).length > 0, drop = old && !now ? r.to : old ? null : r.from;
    if (!drop || asked(drop) || !same(await place.read(r.from), await place.read(r.to))) continue;
    await place.remove(drop).catch(() => {});
    if (drop === r.from) paper.past.push(r);
  }
}
/** Notices when a script or another program has made a picture again. */
async function watchPictures() {
  if (document.visibilityState !== "visible" || !paper.place?.stamp) return;
  // Undoing a rename after it was saved brings the old file back.
  if (paper.past.length) {
    const text = view.state.doc.toString(), place = paper.place, base = baseOf(), dirs = view.state.field(model).doc.graphics;
    for (const r of paper.past.filter((x) => usesOf(text, x.from.slice(base.length), dirs).length)) {
      const b = await place.read(r.to);
      paper.past = paper.past.filter((x) => x !== r);
      if (b && (await place.add?.(r.from, b as Uint8Array<ArrayBuffer>))) paper.renames.push(r);
    }
  }
  const n = await refreshPictures();
  if (!n.length) return;
  pages.aged();
  view.requestMeasure();
  if (library.open) void library.again();
  say(n.length === 1 ? `${n[0].split("/").pop()} updated` : `${n.length} pictures updated`);
}
setInterval(() => void watchPictures(), 3000);
addEventListener("focus", () => { void watchPictures(); void catchUp().catch(() => {}); void newsOf(true); });
// --- versions ---
const versions = new Versions(() => { view.focus(); void newsOf(); }), behindEl = document.querySelector<HTMLElement>("#behind")!;
behindEl.onclick = showChanges;
/** Says, quietly, when others have sent something. The app only looks by itself once you have pulled or pushed this paper from here. */
const sharedKey = () => `shared:${paper.place ? idOf(paper.place, paper.root) : ""}`;
let looked = 0;
async function newsOf(look = false) {
  const at = paper, git = at.place?.git;
  behindEl.hidden = true;
  if (!git || !localStorage.getItem(sharedKey())) return;
  if (look && Date.now() - looked > 5 * 60e3 && !versions.open) { looked = Date.now(); await git.fetch(true).catch(() => { /* offline, or a sign-in is needed: Get changes will say so */ }); }
  const n = (await git.status().catch(() => null))?.behind ?? 0;
  if (paper !== at) return;
  behindEl.hidden = !n; behindEl.textContent = n ? `${n} new from others` : "";
  behindEl.setAttribute("aria-label", `${n} new ${n === 1 ? "version" : "versions"} from others. Open Changes`); behindEl.title = "Others have sent changes to this paper";
}
setInterval(() => { if (!document.hidden) void newsOf(true); }, 10 * 60e3);
function showChanges() { if (paper.place?.git) void versions.show(desk); }
/** How the paragraph you are in, or the ones you selected, came to say what they say. */
function showPast() {
  const s = view.state.doc.toString(), { from, to } = view.state.selection.main, p = passageAt(s, from, to), { doc } = view.state.field(model);
  // Notes under the paragraph stay as they are now.
  if (p) for (let last = p; last; ) { const a = s.lastIndexOf("\n", last.to - 1); if (a <= p.from || !/^\s*%/.test(s.slice(a + 1, last.to))) break; p.to = last.to = a; }
  if (!paper.place?.git) return;
  if (!p || p.from < doc.bodyFrom) { say("Put the cursor in a paragraph first"); return; }
  void versions.story(desk, { text: s.slice(p.from, p.to), path: fileAt(doc, p.from) ?? paper.root, use: (was) => {
    view.dispatch({ changes: { from: p.from, to: p.to, insert: was }, selection: { anchor: p.from }, effects: EditorView.scrollIntoView(p.from, { y: "center" }), userEvent: "arrange" });
    say("Earlier wording restored. Undo to reverse.");
  } });
}
function desk(): Desk {
  const git = paper.place!.git!, text = view.state.doc.toString(), { doc } = view.state.field(model), texts = takeApart(paper.root, text), base = baseOf(), moved = new Set([...paper.past, ...paper.renames].flatMap((r) => [r.from, r.to]));
  return {
    git, name: paper.place!.name, doc, texts, unsaved: dirty ? changed().map(([p]) => p) : [], read: (p) => paper.place!.read(p),
    ours: (p) => texts.has(p) || paper.gone.has(p) || moved.has(p) || p === ".gitignore" || (/\.(pdf|png|jpe?g)$/i.test(p) && p.startsWith(base) && usesOf(text, p.slice(base.length), doc.graphics).length > 0),
    save: async () => { await saveFile(); return !dirty; }, reload, bringBack: (v) => attempt(() => bringBack(v)),
    goTo: (path, line, near, past) => {
      const s = view.state.doc.toString(), d = view.state.field(model).doc, from = startOf(paper.root, s, path, line) ?? 0, hits = near ? [s.indexOf(near, from), s.lastIndexOf(near, from)].filter((x) => x >= 0) : [], at = hits.sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0] ?? from;
      if (at > d.bodyTo && path.endsWith(".bib")) toRefs(); else goNear(Math.min(at + (hits.length ? past : 0), s.length));
    },
    shared: () => { try { localStorage.setItem(sharedKey(), "1"); } catch { /* private window */ } looked = Date.now(); },
  };
}
/** Puts the paper back as it was in an earlier version. It is an ordinary edit: undo returns, and nothing on disk changes until you save. */
async function bringBack(v: Version) {
  const at = paper, git = at.place!.git!, root = await git.blob(v.id, at.root), lf = (b: Uint8Array) => new TextEncoder().encode(new TextDecoder().decode(b).replaceAll("\r\n", "\n"));
  if (!root) throw new Error(`${at.root} wasn’t in that version`);
  const p = await assemble(at.root, lf(root), { read: async (q) => { const b = await git.blob(v.id, q); return b && lf(b); } });
  if (!(await become(p, at))) { if (paper === at) say("The paper already matches that version"); return; }
  say(`Restored the version saved ${since(v.when)}. Save to keep it, or undo.`);
}
const inPaper = () => new Set(takeApart(paper.root, view.state.doc.toString()).keys());
function scene(): Scene {
  const { doc } = view.state.field(model), text = view.state.doc.toString(), have = inPaper(), missing = paper.missing.filter((p) => !have.has(p)), { sheets } = survey(text, doc, paper.root, missing);
  const taken = () => new Set([...have, ...paper.loose, ...paper.gone.keys(), ...paper.parts.keys()]);
  /** Makes a change to the files as one step, so one undo takes it all back. */
  const apply = (c: Change[] | string | null, said: string) => {
    if (typeof c === "string") { map.again(c); return false; }
    if (!c) return false;
    view.dispatch({ changes: c, filter: false, userEvent: "arrange" }); map.again(said, true);
    return true;
  };
  /** The section just made: the first one at or after a place. */
  const made = (at: number) => view.state.field(model).doc.regions.findIndex((r, n) => n > 0 && r.from >= at);
  const title = (i: number) => sheets[i].title.replace(/\\[a-z]+|[\\{}$]/gi, "") || sheets[i].path;
  const label = (t: string) => unique(`sec:${slug(t)}`, doc.labels), safeTitle = (t: string) => t.replace(/(?<!\\)([%#&_])/g, "\\$1");
  return {
    doc, text, root: paper.root, words: counts().total, name: paper.place?.name ?? paper.root, missing, now: fileNow(), region: here(), fresh: new Set(paper.place ? [...have].filter((p) => !paper.parts.has(p)) : []), edited: new Set(dirty ? changed().map(([p]) => p) : []),
    loose: [...new Set([...paper.loose, ...paper.gone.keys()])].filter((p) => !have.has(p)).sort(),
    files: paper.place ? true : { name: "Choose the paper’s folder to use other files", run: () => void attempt(findFolder) },
    go: (x) => { if (x.kind === "bib") toRefs(); else if (x.kind === "setup") scrollTo(0, 0); else if (x.region) jump(x.region); else goTo(x.path, x.at); },
    goAt: (at) => { touched = true; view.focus(); view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) }); },
    actions: dirty ? [{ name: "Save", hint: "Ctrl+S", stay: true, run: () => void saveFile() }] : [],
    move: (i, spot) => { apply(move(text, doc, sheets, i, spot), `Moved ${title(i)}`); },
    suggest: (t) => nameFor(t, paper.root, sheets, taken()).arg,
    create(t, file, spot) {
      const at = placeOf(text, doc, sheets, spot, file === null), heading = `\\${headingAt(text, doc, sheets, spot)}{${safeTitle(t)}}\\label{${label(t)}}\n`;
      if (at === null) return "A section can’t go here";
      if (file === null) { if (apply(add(text, at, `${heading}\n`, true), `Added ${t}`)) map.added(made(at)); return null; }
      const to = pathFor(file, paper.root);
      if (!to) return "Use letters, numbers and dashes in the file name";
      if (taken().has(to.path)) return `There is already a file called ${to.path}`;
      if (apply(add(text, at, linked(to.arg, to.path, `${heading}\n`)), `Added ${t}. The file will be created when you save.`)) map.added(made(at));
      return null;
    },
    link: (path, spot) => void bring(path, null, spot),
    drop: (files, spot) => void (async () => { for (const f of files) { if (!/\.tex$/i.test(f.name)) { map.again(`${f.name} isn’t a .tex file. Drop pictures into the text instead.`); continue; } await bring(f.name, new Uint8Array(await f.arrayBuffer()), spot); } })(),
    takeOut(i) {
      const b = sheets[i].block, kept = b ? [...takeApart("", text.slice(b.from, b.to))].filter(([p]) => p) : [], name = title(i);
      for (const [p, t] of kept) paper.gone.set(p, t);
      apply(takeOut(sheets[i]), `Removed ${name} from the paper. The file stays in the folder.`);
    },
    split(i) { const n = nameFor(sheets[i].title, paper.root, sheets, taken()); apply(split(text, sheets[i], n.arg, n.path), `Moved ${title(i)} to ${n.path}`); },
    supply: (path) => { apply(supply(text, paper.root, path, "\n"), `Added ${path}. The file will be created when you save.`); },
    undo: () => { undo(view); map.again(); },
    sections: {
      title: (r) => doc.regions[r].title, aim: (r) => aimOf(text, doc, r)?.text ?? "", canHold: (r) => canHold(text, doc, r), canDrop: (r) => !!dropSection(text, doc, r),
      rename: (r, t) => { apply(renameSection(text, doc, r, t), "Renamed"); }, setAim: (r, t) => { apply(setAim(text, doc, r, t), t ? "Aim saved" : "Aim removed"); },
      addInside: (r, t) => { const c = addInside(text, doc, r, t, label(t)); if (apply(c, `Added ${t}`)) map.added(made(c![0].from)); },
      shift: (r, by) => { if (!apply(shiftSection(text, doc, r, by), `Moved ${doc.regions[r].title}`)) map.again(`There is no section ${by < 0 ? "above" : "below"} it to change places with`); }, drop: (r) => { apply(dropSection(text, doc, r), `Deleted ${doc.regions[r].title}`); },
    },
  };
}
/** Brings a file, and any it uses itself, into the paper. */
async function bring(path: string, bytes: Uint8Array | null, spot: Spot) {
  try {
    const have = inPaper(), base = paper.root.includes("/") ? paper.root.slice(0, paper.root.lastIndexOf("/") + 1) : "", there = bytes ? await paper.place?.read(path) : null;
    if (!paper.place) throw new Error("Choose the paper’s folder first, so its files can be saved together");
    if (have.has(path)) throw new Error(`${path} is already in the paper`);
    if (!path.startsWith(base) || !pathFor(path.slice(base.length), paper.root)) throw new Error(`Rename ${path} using letters, numbers and dashes before adding it`);
    if (there && bytes && new TextDecoder().decode(there) !== new TextDecoder().decode(bytes)) throw new Error(`The folder has a different file called ${path}. Rename one of them.`);
    const arg = path.slice(base.length).replace(/\.tex$/i, ""), enc = new TextEncoder();
    const p = await assemble(paper.root, enc.encode(`\\input{${arg}}\n`), { read: async (q) => { if (have.has(q)) return null; const g = paper.gone.get(q); return g !== undefined ? enc.encode(g) : q === path && bytes ? bytes : paper.place!.read(q); } });
    const text = p.parts.get(path)?.text;
    if (text === undefined) throw new Error(p.missing[0] ? `Couldn’t read ${p.missing[0]}` : `Couldn’t read ${path}`);
    if (/^[^%\n]*\\begin\{document\}/m.test(text)) throw new Error(`${path} is a complete paper, so it can’t be added to this one`);
    for (const [q, part] of p.parts) if (q !== paper.root && !paper.gone.has(q) && !paper.parts.has(q) && !(q === path && bytes && !there)) paper.parts.set(q, part);
    const now = view.state.doc.toString(), { doc } = view.state.field(model), { sheets } = survey(now, doc, paper.root, []), at = placeOf(now, doc, sheets, spot);
    if (at === null) return;
    await prepare(p.doc, doc.graphics);
    view.dispatch({ changes: add(now, at, p.doc.slice(0, p.doc.lastIndexOf(OUT) + 1)), filter: false, userEvent: "arrange" });
    map.again(`Added ${path}`, true);
  } catch (e) { map.again((e as Error).message); }
}
/** Looks for files the paper could use. Whole papers are left out. */
async function findLoose() {
  const at = paper, all = (await at.place?.sources?.()) ?? [], have = inPaper(), out: string[] = [];
  for (const p of all.filter((q) => !have.has(q) && !at.parts.has(q)).slice(0, 40)) { const b = await at.place!.read(p), t = b && new TextDecoder().decode(b); if (t !== null && !MARKS.test(t) && !/^[^%\n]*\\(begin\{document\}|documentclass)/m.test(t)) out.push(p); }
  if (paper === at && out.join() !== at.loose.join()) { at.loose = out; map.again(); }
}
const opening = async () => palette.show("Open a paper", [...fileCommands().slice(1, 3), ...(await others())]);
/** Everything about this paper, in the order you need it: see it, send it, look after it. */
function paperMenu() {
  const { doc } = view.state.field(model), text = view.state.doc.toString(), t = doc.fields.get("title"), title = t && text.slice(t.from, t.to).trim(), git = paper.place?.git;
  const some = (n: number, one: string, more = `${one}s`) => (n ? `${n} ${n === 1 ? one : more}` : ""), files = doc.files.length + doc.tails.length + 1, heads = doc.regions.filter((r) => r.level === 1).length;
  const trouble = pages.trouble, row = (name: string, run: () => void, now?: Row["now"], hint?: string): Row => ({ name, run, now, hint });
  const changes = git?.status().then((s) => (!s ? "No versions yet" : s.behind ? `${s.behind} new from others` : s.files.length ? `${some(s.files.length, "file")} changed` : s.ahead ? `${some(s.ahead, "version")} to send` : "Up to date")).catch((e) => (needsTrust(e) ? "Folder not trusted" : ""));
  paperBox.show(document.querySelector<HTMLElement>("#paper")!, {
    title: title ? richText(title, doc) : document.createTextNode("Untitled paper"), where: paper.place ? `${paper.place.name} / ${paper.root}` : paper.root, state: dirty ? "Not saved yet" : paper.place ? "Saved" : "",
    groups: [
      [...(dirty || !paper.place ? [row("Save", () => void saveFile(), "", "Ctrl S")] : []), row("Save as", () => void saveAs(false), "", "Ctrl Shift S"), row("Save a copy", () => void saveAs(true))],
      [row("PDF preview", () => { if (!pages.open) showPages(); }, trouble ? some(trouble, "problem") : some(pages.count, "page"), "Ctrl Enter"), row("Export", () => showExport(), "PDF, Word or Markdown")],
      [row("Tasks", showTasks, tasks.left() ? `${tasks.left()} to do` : "", "Ctrl Shift L"), row("Plan", () => showPlan(), files > 1 ? some(files, "file") : some(heads, "section")), row("Find and replace", () => finder.show(), "", "Ctrl F"), ...(speaking() ? [row("Spelling", proof, some(howMany(view), "word to check", "words to check") || "Nothing to check", "F7")] : []), row("Pictures", () => void library.show(shelf), some(new Set(mentions(text).map((m) => m.name)).size, "picture")), ...(git ? [row("Changes", showChanges, changes, "Ctrl Shift G")] : [])],
    ],
    foot: [{ name: "New", hint: "Start a new paper", run: () => starter.show() }, { name: "Open", hint: "Open another paper", run: () => void opening() }, { name: "Settings", run: () => looks.show(document.querySelector<HTMLElement>("#paper")) }],
  }, others().then((list) => list.map((i): Row => { const [folder, root] = i.name.split(" / "); return { name: folder, now: root, run: i.run }; })));
}
function goTo(path: string, open: number) {
  const { doc } = view.state.field(model), f = doc.files.find((x) => x.path === path), i = f ? doc.regions.findIndex((r, k) => k > 0 && r.from >= f.open && r.from < f.close) : -1;
  if (i > 0) { jump(i); return; }
  if (path === paper.root) { scrollTo(0, 0); return; }
  touched = true; view.dispatch({ selection: { anchor: open }, effects: EditorView.scrollIntoView(open, { y: "start", yMargin: 20 }) });
}
function toRefs() { const o = view.state.field(model).doc.objs.find((x) => x.kind === "refs"); if (o) view.dispatch({ effects: EditorView.scrollIntoView(o.from, { y: "start", yMargin: 20 }) }); }
const proof = () => { writing(); if (!speaking()) say(settings.spell === "off" ? "Spelling is off. Turn it on in Settings" : "There’s no dictionary for this paper’s language"); else if (!nextSlip(view)) say("No misspellings found"); };
const showWords = () => palette.show("This paper’s dictionary", ownWords().map((w): Item => ({ name: w, hint: "Remove", run: () => { dropWord(w); if (ownWords().length) showWords(); } })));
const showCommands = () => palette.show("Search commands and sections", commands());
document.querySelector<HTMLElement>("#commands")!.onclick = showCommands;
// --- writing, reviewing or only reading ---
const modeEl = document.querySelector<HTMLElement>("#mode")!, MODES: Mode[] = ["edit", "review", "view"];
/** For what can only be done while writing. */
const writing = () => { if (modeOf(view.state) !== "edit") { change(view, "edit"); say("Switched to Edit"); } };
let shownMode: Mode = "edit";
function showMode() {
  const m = modeOf(view.state), was = shownMode;
  page.dataset.mode = shownMode = m;
  for (const b of modeEl.children as Iterable<HTMLElement>) { const on = b.dataset.m === m; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
  if (m === was) return;
  // This runs inside an update of the page, so what follows from it waits until that is done.
  queueMicrotask(() => {
    if (view.state.field(model).session) closePanel(view, false);
    review.close(false); selbar.hide(); if (was === "review" && document.querySelector("#status")!.textContent!.endsWith("in this review")) say("");
    if (finder.open) finder.close();
    if (m === "review") { review.begin(); if (!slim.matches && !pages.open) tasks.show("tasks", true); else if (tasks.open) tasks.compose(); } else if (tasks.open) { if (was === "review" || m === "view") tasks.close(false); else tasks.compose(); }
    if (!modeEl.contains(document.activeElement) && m !== "view") view.focus();
    refresh(); view.requestMeasure();
  });
}
for (const b of modeEl.children as Iterable<HTMLElement>) // In a small window only the one in use is shown, and pressing it goes on to the next.
  b.onclick = () => { if (b.dataset.m === modeOf(view.state)) { if (matchMedia("(max-width: 560px)").matches) nextMode(); } else change(view, b.dataset.m as Mode); };
modeEl.onkeydown = (e) => { const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: 2, ArrowUp: 2 }[e.key]; if (!by) return; e.preventDefault(); const m = MODES[(MODES.indexOf(modeOf(view.state)) + by) % 3]; change(view, m); modeEl.querySelector<HTMLElement>(`[data-m=${m}]`)!.focus(); };
const nextMode = () => change(view, MODES[(MODES.indexOf(modeOf(view.state)) + 1) % 3]);
// --- the tools in the top line ---
const tool = (id: string, run: () => void) => { const b = document.querySelector<HTMLElement>(id)!; b.onclick = run; return b; }, tasksEl = tool("#t-tasks", () => { if (tasks.open) tasks.close(); else showTasks(); }), changesEl = tool("#t-changes", showChanges);
tool("#t-plan", () => showPlan()); tool("#t-export", () => showExport());
/** Reading leaves the notes out, so asking for them goes on to Review. */
function showTasks() { if (modeOf(view.state) === "view") change(view, "review"); queueMicrotask(() => tasks.show()); }
/** The numbers beside Tasks and Changes. */
let lefting = 0;
function lefts() {
  clearTimeout(lefting);
  lefting = window.setTimeout(() => {
    const n = tasks.left(); tasksEl.querySelector(".t-n")!.textContent = n ? String(n) : ""; tasksEl.setAttribute("aria-label", n ? `Tasks, ${n} to do` : "Tasks"); changesEl.hidden = !paper.place?.git;
  }, 120);
}
document.querySelector<HTMLElement>("#paper")!.onclick = paperMenu; saveEl.onclick = () => void saveFile();
pressEl.onclick = showPages;
countEl.onclick = () => counter.show(countEl);
hereEl.onclick = () => palette.show("Find a section", sections(), hereEl);
addEventListener("keydown", (e) => {
  if (e.key === "F7" && !document.querySelector("dialog[open]")) { e.preventDefault(); proof(); return; }
  if (e.key === "F3" && !document.querySelector("dialog[open]")) { e.preventDefault(); finder.step(e.shiftKey ? -1 : 1); return; }
  const k = e.key.toLowerCase();
  // Some keyboards type letters with AltGr, which counts as Ctrl and Alt.
  if (e.ctrlKey && e.altKey && !e.getModifierState("AltGraph") && (k === "m" || k === "e") && !document.querySelector("dialog[open]")) { e.preventDefault(); if (modeOf(view.state) === "view") change(view, "review"); review.start(k === "m" ? "todo" : "edit"); return; }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (k === "l" && e.shiftKey) { e.preventDefault(); if (!document.querySelector("dialog[open]")) { if (tasks.open) tasks.close(); else showTasks(); } return; }
  if (k === "enter" || k === "p") {
    if (k === "enter" && (e.target as Element).closest?.(".panel, .pop, dialog") || document.querySelector("dialog[open]")) { if (k === "p") e.preventDefault(); return; }
    e.preventDefault(); e.stopPropagation(); showPages(); return;
  }
  if (k === "e" && e.shiftKey) { e.preventDefault(); if (!document.querySelector("dialog[open]")) nextMode(); return; }
  if (k === "h" && e.shiftKey) { e.preventDefault(); if (!document.querySelector("dialog[open]")) showPast(); return; }
  if (k === "f" || k === "h") { e.preventDefault(); if (!e.shiftKey && !document.querySelector("dialog[open]")) finder.show(k === "h"); return; }
  if (k === "k") { if (!document.querySelector("dialog[open]")) showCommands(); } else if (k === "s") void (e.shiftKey ? !document.querySelector("dialog[open]") && saveAs(false) : saveFile()); else if (k === "o") void attempt(e.shiftKey ? openFolder : openFile); else if (k === "n" && inApp && !e.shiftKey) starter.show(); else if (k === "g" && e.shiftKey && paper.place?.git) showChanges(); else return;
  e.preventDefault();
}, true);
// Clicking the empty page puts the document back at rest.
page.addEventListener("mousedown", (e) => { if ((e.target as Element).matches("#page, #sheet, #margin") && view.state.field(model).session) { e.preventDefault(); closePanel(view); } });

document.fonts.ready.then(() => { tightenRoots(view.contentDOM); view.requestMeasure(); });

applySettings();
/** The app opens the paper it was given, or the last one you had open. */
async function start() {
  if (inApp) try {
    const a = await asked(), last = a ? null : (await recents())[0], place = a?.place ?? (await last?.open()), root = a?.root ?? last?.root, bytes = place && root ? await place.read(root) : null;
    if (place && root && bytes) { await load(root, bytes, place); return; }
  } catch (e) { setTimeout(() => say((e as Error).message, true), 100); }
  await load("pendulum.tex", new TextEncoder().encode(sample.replaceAll("\r\n", "\n")), null);
}
void start();
if (import.meta.env.DEV) Object.assign(window, { view, model, map, diagrams, importer, fromWord, back, adder, finder, tasks, review, pages, openPlace: async (place: Place, root: string) => load(root, (await place.read(root))!, place) });
