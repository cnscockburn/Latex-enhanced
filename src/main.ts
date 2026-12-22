import "@fontsource/stix-two-text/latin-400.css";
import "@fontsource/stix-two-text/latin-400-italic.css";
import "@fontsource/stix-two-text/latin-600.css";
import "@fontsource/stix-two-text/latin-600-italic.css";
import "@fontsource/stix-two-text/latin-ext-400.css";
import "@fontsource/stix-two-text/latin-ext-400-italic.css";
import "@fontsource/stix-two-text/greek-400.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "./temml.css";
import "./style.css";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { Adder, adding } from "./add";
import { closePanel, currentRegion, extensions, fileAt, model, onFocusPanel, quietly, style } from "./editor";
import { askFolder, download, encode, open, recents, remember, reopen, save, type Opened, type Place, type Recent } from "./file";
import { gallery, keepPicture, prepare, setFolder } from "./images";
import { assemble, takeApart, type Part } from "./project";
import { regionAt } from "./parse";
import { Palette, type Item } from "./palette";
import { PaperMap } from "./map";
import { Panel } from "./panel";
import { el, paintRefs, richText, tightenRoots } from "./render";
import { checkAll, onChecked } from "./crossref";
import sample from "./sample.tex?raw";

const page = document.querySelector<HTMLElement>("#page")!, margin = document.querySelector<HTMLElement>("#margin")!;
const nav = document.querySelector<HTMLElement>("#outline")!, dot = document.querySelector<HTMLElement>("#dot")!, hereEl = document.querySelector<HTMLElement>("#here")!, notice = document.querySelector<HTMLElement>("#notice")!, nameEl = document.querySelector<HTMLElement>("#name")!, note = document.querySelector<HTMLElement>("#status")!;

// --- settings ---
const defaults = { theme: "auto", size: 19, fade: true, contrast: false };
let settings = defaults;
try { settings = { ...defaults, ...JSON.parse(localStorage.getItem("settings") ?? "{}") }; } catch { /* use defaults */ }
const dark = matchMedia("(prefers-color-scheme: dark)");
function applySettings() {
  const r = document.documentElement;
  r.dataset.theme = settings.theme === "auto" ? (dark.matches ? "dark" : "light") : settings.theme;
  r.dataset.contrast = settings.contrast ? "high" : "";
  r.style.setProperty("--size", `${settings.size}px`);
  try { localStorage.setItem("settings", JSON.stringify(settings)); } catch { /* private window */ }
}
const set = (s: Partial<typeof defaults>) => { settings = { ...settings, ...s }; applySettings(); view.requestMeasure(); refresh(); };
dark.addEventListener("change", applySettings);

// --- the paper and its files ---
interface Open { root: string; place: Place | null; handle: Opened["handle"]; parts: Map<string, Part>; missing: string[] }
const plain = { bom: false, crlf: false };
let paper: Open = { root: "pendulum.tex", place: null, handle: null, parts: new Map(), missing: [] };
let savedDoc = "", dirty = false, hush = 0;
function say(t: string, bad = false) {
  note.textContent = t; note.classList.toggle("bad", bad); note.classList.toggle("on", !!t);
  clearTimeout(hush);
  if (!bad && t) hush = window.setTimeout(() => note.classList.remove("on"), 2000);
}
function showDirty(now: boolean) {
  dirty = now; dot.hidden = !now;
  document.querySelector("#paper")!.setAttribute("aria-label", `${paper.root}${now ? ", not saved" : ""}. Paper menu`);
}
function markDirty() {
  const now = view.state.doc.length !== savedDoc.length || view.state.doc.toString() !== savedDoc;
  if (now !== dirty) showDirty(now);
  if (note.classList.contains("bad")) say("");
}
const changed = () => [...takeApart(paper.root, view.state.doc.toString())].filter(([p, t]) => paper.parts.get(p)?.text !== t);
const leave = () => !dirty || confirm(`Leave ${paper.root} without saving your changes?`);

async function load(root: string, bytes: Uint8Array, place: Place | null, handle: Opened["handle"] = null) {
  const p = await assemble(root, bytes, place);
  paper = { root, place, handle, parts: p.parts, missing: p.missing };
  savedDoc = p.doc; touched = false; pinned = null; outlineKey = "";
  setFolder(place, root);
  const state = EditorState.create({ doc: p.doc, extensions: all });
  await prepare(p.doc, state.field(model).doc.graphics);
  view.setState(state);
  nameEl.textContent = document.title = root.split("/").pop()!;
  showDirty(false); say("");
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
  refresh(true);
  if (place) void remember(place, root);
}
const attempt = (f: () => Promise<void>) => f().catch((e) => say((e as Error).message, true));
async function openFile() {
  if (!leave()) return;
  const f = await open();
  if (f) await load(f.name, f.bytes, null, f.handle);
}
/** The open file on its own can't reach its neighbours; the browser needs to be shown their folder. */
async function findFolder() {
  if (!leave()) return;
  const place = await askFolder(paper.handle);
  if (!place) return;
  const root = paper.handle && place.dir ? (await place.dir.resolve(paper.handle))?.join("/") : paper.root, bytes = root ? await place.read(root) : null;
  if (!root || !bytes) throw new Error(`${paper.root} isn’t in ${place.name}. Choose the folder that contains it.`);
  await load(root, bytes, place);
}
async function openFolder() {
  if (!leave()) return;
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
  if (!leave()) return;
  const place = await reopen(r), bytes = await place?.read(r.root);
  if (!place) return;
  if (!bytes) throw new Error(`${r.root} is no longer in ${r.dir.name}.`);
  await load(r.root, bytes, place);
}
async function saveFile(as = false) {
  try {
    const list = changed(), format = (p: string) => paper.parts.get(p)?.format ?? plain;
    if (as || !paper.place) {
      const text = takeApart(paper.root, view.state.doc.toString()).get(paper.root)!;
      if (!as && !list.length && paper.handle) { say("Saved"); return; }
      const r = await save(encode(text, format(paper.root)), paper.root.split("/").pop()!, paper.handle, as);
      if (!r) return;
      if (paper.place) { say(`Saved a copy of ${paper.root}`); return; }
      paper.parts.set(r.name, { text, format: format(paper.root) });
      paper = { ...paper, root: r.name, handle: r.handle };
      nameEl.textContent = document.title = r.name;
    } else {
      const place = paper.place, stale: string[] = [];
      for (const [p] of list) if (await place.stale(p)) stale.push(p);
      if (stale.length && !confirm(`${stale.join(", ")} changed outside this editor since you opened it. Replace those changes with yours?`)) return;
      for (const [p, text] of list) {
        const b = encode(text, format(p));
        if (place.write) await place.write(p, b); else download(b, p);
        paper.parts.set(p, { text, format: format(p) });
      }
    }
    savedDoc = view.state.doc.toString();
    showDirty(false);
    say(list.length > 1 ? `Saved ${list.length} files` : "Saved");
  } catch (e) { say(`Not saved: ${(e as Error).message}`, true); }
}
addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

// --- editor ---
let touched = false;
const all = [adding, extensions(), EditorView.updateListener.of((u) => {
  if (u.docChanged) markDirty();
  if (u.docChanged) { pinned = null; if (u.view.hasFocus) page.classList.add("writing"); }
  if (u.selectionSet || u.docChanged) touched ||= u.view.hasFocus || panel.focused;
  if (u.docChanged || u.selectionSet || u.focusChanged || u.startState.field(model) !== u.state.field(model)) queueMicrotask(() => refresh(u.docChanged));
  else if (u.geometryChanged) panel.place();
})];
const view = new EditorView({ state: EditorState.create({ doc: "", extensions: all }), parent: document.querySelector("#editor")! });
const adder = new Adder(view, { pictures: () => gallery(paper.root), get keep() { return paper.place?.add ? (f: File) => keepPicture(f, paper.root) : null; }, findFolder: () => void attempt(findFolder), say });
const panel = new Panel(view, {
  picture: (from, now, done) => adder.pickPicture(() => from.getBoundingClientRect(), now, done),
  works: (from, now, done) => adder.pickWorks(() => from.getBoundingClientRect(), now, done, "", () => from.focus({ preventScroll: true })),
  added: (p) => say(`Added ${p.join(" and ")} to the document setup`),
});
margin.append(panel.dom);
onChecked(() => { paintRefs(view.contentDOM, view.state.field(model).doc); panel.judged(); view.requestMeasure(); });
onFocusPanel((fresh) => { touched = true; panel.update(); panel.focus(fresh); refresh(); keepClear(); });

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
  const active = settings.fade && touched && (view.hasFocus || panel.focused || adder.open), r = Math.min(here(), doc.regions.length - 1), path = doc.regions[r].path;
  page.classList.toggle("focusing", active);
  const rule = active ? `#page.focusing .cm-content [data-r]:not([data-r="${r}"]){color:var(--fade);--num:var(--fade)}${path.map((p) => `#page.focusing .cm-content .h[data-r="${p}"]`).join()}{color:var(--ink);--num:var(--accent)}` : "";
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
  if (hereEl.dataset.r === String(r) && nav.dataset.r === String(r)) return;
  hereEl.dataset.r = nav.dataset.r = String(r);
  hereEl.hidden = doc.regions.length < 2;
  hereEl.querySelector(".n")!.textContent = r ? doc.regions[r].mark : "";
  hereEl.querySelector(".t")!.replaceChildren(r ? richText(doc.regions[r].title, doc) : "Sections");
  hereEl.setAttribute("aria-label", `Sections. Now in ${r ? doc.regions[r].title : "the opening"}`);
  [...nav.children].forEach((n, i) => {
    const x = doc.regions[i + 1], b = n as HTMLElement;
    b.hidden = x.level > 1 && !(path[1] !== undefined && x.path[1] === path[1]);
    b.classList.toggle("on", path.includes(i + 1));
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
function commands(): Item[] {
  const { doc } = view.state.field(model);
  const look = (name: string, s: Partial<typeof defaults>): Item => ({ group: "Look", name, run: () => set(s) });
  return [
    ...sections("Go to"),
    { group: "Style", name: "Bold", hint: "Ctrl B", run: () => { style("textbf")(view); } },
    { group: "Style", name: "Emphasis", hint: "Ctrl I", run: () => { style("emph")(view); } },
    ...(doc.cited.some((k) => doc.bib.get(k)?.entry) ? [{ group: "References", name: "Check every DOI with Crossref", run: () => { toRefs(); void checkAll(doc.cited.flatMap((k) => doc.bib.get(k)?.entry ?? [])); } }] : []),
    ...(doc.files.length + doc.tails.length ? [{ group: "Paper", name: "See the paper’s files", run: showMap }] : []),
    ...fileCommands(),
    ...doc.files.map((f): Item => ({ group: "Files", name: f.path, deep: true, run: () => goTo(f.path, f.open) })),
    ...(["auto", "light", "dark"] as const).filter((t) => t !== settings.theme).map((t) => look(t === "auto" ? "Match system theme" : `${t === "light" ? "Light" : "Dark"} theme`, { theme: t })),
    look(settings.fade ? "Turn off focus fading" : "Turn on focus fading", { fade: !settings.fade }), look(settings.contrast ? "Standard contrast" : "High contrast", { contrast: !settings.contrast }),
    look("Larger text", { size: Math.min(28, settings.size + 1) }), look("Smaller text", { size: Math.max(15, settings.size - 1) }),
    ...adder.things().map((t): Item => ({ group: "Add, or type / in the text", name: `Add insert ${t.name} ${t.also}`, title: () => document.createTextNode(t.name), run: () => t.run("") })),
  ];
}
const fileCommands = (): Item[] => [
  { group: "Paper", name: "Save", hint: "Ctrl S", run: () => void saveFile() },
  { group: "Paper", name: paper.place ? "Save a copy of the main file…" : "Save as…", hint: "Ctrl Shift S", run: () => void saveFile(true) },
  { group: "Paper", name: "Open a paper’s folder…", hint: "Ctrl Shift O", run: () => void attempt(openFolder) },
  { group: "Paper", name: "Open a single file…", hint: "Ctrl O", run: () => void attempt(openFile) },
];
/** The file you are in. */
function fileNow(): string {
  const at = touched && caretShown() ? view.state.selection.main.head : view.lineBlockAtHeight(Math.max(0, TOP + 70 - view.documentTop)).to;
  return fileAt(view.state.field(model).doc, at) ?? paper.root;
}
const others = async (): Promise<Item[]> => (await recents()).filter((r) => !(r.root === paper.root && r.dir.name === paper.place?.name)).map((r) => ({ group: "Recent", name: `${r.dir.name} / ${r.root}`, run: () => void attempt(() => openRecent(r)) }));
const map = new PaperMap(() => view.focus());
function showMap() {
  const { doc } = view.state.field(model);
  map.show({
    doc, text: view.state.doc.toString(), root: paper.root, name: paper.place?.name ?? paper.root, missing: paper.missing, now: fileNow(), edited: new Set(dirty ? changed().map(([p]) => p) : []),
    go: (x) => { if (x.kind === "bib") toRefs(); else if (x.kind === "setup") { const o = doc.objs.find((q) => q.kind === "preamble"); if (o) scrollTo(0, 0); } else goTo(x.path, x.at); },
    actions: [{ name: "Save", hint: "Ctrl+S", run: () => void saveFile() }, { name: "Open another paper", run: () => void opening() }],
  });
}
const opening = async () => palette.show("Open a paper", [...fileCommands().slice(2), ...(await others())]);
async function paperMenu() {
  const { doc } = view.state.field(model);
  if (doc.files.length + doc.tails.length) showMap();
  else palette.show("Find an action", [...fileCommands(), ...(await others())], document.querySelector<HTMLElement>("#paper"));
}
function goTo(path: string, open: number) {
  const { doc } = view.state.field(model), f = doc.files.find((x) => x.path === path), i = f ? doc.regions.findIndex((r, k) => k > 0 && r.from >= f.open && r.from < f.close) : -1;
  if (i > 0) { jump(i); return; }
  if (path === paper.root) { scrollTo(0, 0); return; }
  touched = true; view.dispatch({ selection: { anchor: open }, effects: EditorView.scrollIntoView(open, { y: "start", yMargin: 20 }) });
}
function toRefs() { const o = view.state.field(model).doc.objs.find((x) => x.kind === "refs"); if (o) view.dispatch({ effects: EditorView.scrollIntoView(o.from, { y: "start", yMargin: 20 }) }); }
const showCommands = () => palette.show("Search commands and sections", commands());
document.querySelector<HTMLElement>("#commands")!.onclick = showCommands;
document.querySelector<HTMLElement>("#paper")!.onclick = () => void paperMenu();
hereEl.onclick = () => palette.show("Find a section", sections(), hereEl);
addEventListener("keydown", (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === "k") showCommands(); else if (k === "s") void saveFile(e.shiftKey); else if (k === "o") void attempt(e.shiftKey ? openFolder : openFile); else return;
  e.preventDefault();
}, true);
// Clicking the empty page puts the document back at rest.
page.addEventListener("mousedown", (e) => { if ((e.target as Element).matches("#page, #sheet, #margin") && view.state.field(model).session) { e.preventDefault(); closePanel(view); } });

document.fonts.ready.then(() => { tightenRoots(view.contentDOM); view.requestMeasure(); });

applySettings();
void load("pendulum.tex", new TextEncoder().encode(sample.replaceAll("\r\n", "\n")), null);
if (import.meta.env.DEV) Object.assign(window, { view, model, adder, openPlace: async (place: Place, root: string) => load(root, (await place.read(root))!, place) });
