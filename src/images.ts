/** Figures from the paper's folder. PDF figures are drawn with pdf.js, loaded only when one appears. */
import { el } from "./render";
import { join, type Folder } from "./project";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

interface Pic { url: Promise<string>; w: number; h: number; path: string; stamp: number | null }
let folder: Folder | null = null, base = "", paths: string[] = [];
const pics = new Map<string, Pic | null>(), waiting = new Map<string, Promise<Pic | null>>();

export function setFolder(f: Folder | null, root: string) {
  for (const p of pics.values()) void p?.url.then(gone).catch(() => {});
  pics.clear(); waiting.clear();
  folder = f; base = root.includes("/") ? root.slice(0, root.lastIndexOf("/")) : "";
}

function size(b: Uint8Array, ext: string): [number, number] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (ext === "png" && b.length > 24) return [v.getUint32(16), v.getUint32(20)];
  if (ext === "jpg") for (let i = 2; i + 9 < b.length && b[i] === 0xff; i += 2 + v.getUint16(i + 2)) if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(b[i + 1])) return [v.getUint16(i + 7), v.getUint16(i + 5)];
  if (ext === "pdf") { const m = /\/MediaBox\s*\[\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/.exec(new TextDecoder("latin1").decode(b)); if (m) return [Number(m[3]) - Number(m[1]), Number(m[4]) - Number(m[2])]; }
  return null;
}
/** Every page of a small PDF, as pictures. Sizes are in points. */
export async function drawPages(b: Uint8Array): Promise<{ url: string; bytes: Uint8Array<ArrayBuffer>; ext: "png"; w: number; h: number }[]> {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdf.getDocument({ data: b.slice() }), doc = await task.promise, out: Awaited<ReturnType<typeof drawPages>> = [];
  for (let k = 1; k <= doc.numPages; k++) {
    const page = await doc.getPage(k), one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(4, 2400 / Math.max(one.width, one.height)) }), canvas = el("canvas");
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r));
    if (!blob) throw new Error("could not draw");
    out.push({ url: own(blob), bytes: new Uint8Array(await blob.arrayBuffer()), ext: "png", w: one.width, h: one.height });
  }
  await task.destroy();
  return out;
}
async function drawPdf(b: Uint8Array): Promise<string> {
  const pdf = await import("pdfjs-dist");
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdf.getDocument({ data: b.slice() }), page = await (await task.promise).getPage(1);
  const one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: 1500 / one.width });
  const canvas = el("canvas");
  canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r));
  await task.destroy();
  if (!blob) throw new Error("could not draw");
  return own(blob);
}
async function find(name: string): Promise<Pic | null> {
  const has = /\.(pdf|png|jpe?g|svg)$/i.test(name);
  for (const dir of ["", ...paths]) for (const x of has ? [""] : [".pdf", ".png", ".jpg", ".jpeg"]) {
    const path = join(base, `${dir}/${name}${x}`), b = await folder?.read(path);
    if (!b) continue;
    const ext = path.split(".").pop()!.toLowerCase().replace("jpeg", "jpg"), [w, h] = size(b, ext) ?? [4, 3];
    let url: Promise<string> | null = null;
    const type = { png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" }[ext];
    const stamp = (await folder?.stamp?.(path)) ?? null;
    return { w, h, path, stamp, get url() { return (url ??= type ? Promise.resolve(own(new Blob([b as Uint8Array<ArrayBuffer>], { type }))) : drawPdf(b)); } };
  }
  return null;
}
function load(name: string): Promise<Pic | null> {
  let p = waiting.get(name);
  if (!p) { p = find(name).catch(() => null).then((x) => { pics.set(name, x); return x; }); waiting.set(name, p); }
  return p;
}
/** Learns every figure's shape up front, so nothing moves as figures arrive. */
export async function prepare(doc: string, graphics: string[]) {
  paths = graphics;
  if (folder) await Promise.all([...doc.matchAll(/\\includegraphics\*?(?:\[[^\]]*\])?\{([^}]+)\}/g)].map((m) => load(m[1].trim())));
}

export function picture(name: string, share: number | null): HTMLElement {
  const box = el("div", "pic");
  box.dataset.figure = name; if (share) box.dataset.share = String(share);
  if (share) box.style.width = `${share * 100}%`;
  const missing = () => { box.className = "holder"; box.style.aspectRatio = ""; box.textContent = name; };
  const show = (p: Pic | null) => {
    if (!p) { missing(); return; }
    box.style.aspectRatio = `${p.w} / ${p.h}`;
    p.url.then((u) => { const i = el("img"); i.src = u; i.alt = ""; box.replaceChildren(i); }, missing);
  };
  if (!folder) missing(); else if (pics.has(name)) show(pics.get(name)!); else void load(name).then(show);
  return box;
}

/** A picture as other programs can show it: a JPEG or PNG as it is, and a PDF drawn as a PNG. */
export interface Shot { bytes: Uint8Array<ArrayBuffer>; ext: "png" | "jpg"; w: number; h: number }
export async function shotOf(name: string): Promise<Shot | null> {
  const p = folder && (await load(name)); if (!p) return null;
  const bytes = new Uint8Array(await (await fetchBlob(await p.url)).arrayBuffer()), ext = bytes[0] === 0x89 ? "png" : bytes[0] === 0xff ? "jpg" : null;
  if (!ext) return null;
  const [w, h] = size(bytes, ext) ?? [p.w, p.h];
  return { bytes, ext, w, h };
}
/** The app's security policy doesn't let the page fetch its own blobs, so they are kept as they are made. */
const blobs = new Map<string, Blob>(), own = (b: Blob) => { const u = URL.createObjectURL(b); blobs.set(u, b); return u; }, gone = (u: string) => { URL.revokeObjectURL(u); blobs.delete(u); };
const fetchBlob = async (u: string) => { const b = blobs.get(u); if (!b) throw new Error("That picture has changed. Try again."); return b; };
/** A graph drawn by the app, as a picture on white. */
export async function shotOfGraph(g: SVGElement): Promise<Shot> {
  const [, , vw, vh] = g.getAttribute("viewBox")!.split(" ").map(Number), css = `text{font:14px Calibri,Carlito,Arial,sans-serif;fill:#404045}.c-grid{stroke:#dcdcdf}.c-axis{stroke:#55555a}.c-line{fill:none;stroke-width:2.6;stroke-linejoin:round;stroke:#55555a}.c-line.dash{stroke-dasharray:6 5}.c-line.c0{stroke:#cc2a08}.c-name.c0{fill:#a82306}.c-line.c2{stroke:#18181a;stroke-width:1.5}.c-line.c3{stroke-dasharray:2 4}.c-mark{fill:#55555a}.c-mark.c0{fill:#cc2a08}.c-mark.c2{fill:#18181a}`;
  const c = g.cloneNode(true) as SVGElement, st = document.createElementNS("http://www.w3.org/2000/svg", "style"), k = 3; st.textContent = css; c.prepend(st); c.setAttribute("width", String(vw * k)); c.setAttribute("height", String(vh * k));
  const u = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(c)], { type: "image/svg+xml" })), i = new Image();
  try {
    i.src = u; await i.decode();
    const v = el("canvas"); v.width = Math.round(vw * k); v.height = Math.round(vh * k);
    const x = v.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, v.width, v.height); x.drawImage(i, 0, 0, v.width, v.height);
    const b = await new Promise<Blob | null>((r) => v.toBlob(r)); if (!b) throw new Error("The graph couldn’t be drawn.");
    return { bytes: new Uint8Array(await b.arrayBuffer()), ext: "png", w: v.width, h: v.height };
  } finally { URL.revokeObjectURL(u); }
}

/** Names the paper asks for that have no file. */
export const lost = (names: string[]) => (folder ? names.filter((n) => pics.get(n) === null) : []);
const again = (name: string) => { for (const n of document.querySelectorAll<HTMLElement>(`[data-figure="${CSS.escape(name)}"]`)) n.replaceWith(picture(name, n.dataset.share ? Number(n.dataset.share) : null)); };
/** Forgets a file under this name, so it is looked for afresh. */
export function forget(name: string) { pics.delete(name); waiting.delete(name); }
let looking = false;
/** Draws again any picture whose file has changed, or that has turned up. Gives their names. */
export async function refreshPictures(): Promise<string[]> {
  const at = folder, out: string[] = [];
  if (!at?.stamp || looking) return out;
  looking = true;
  try {
    for (const [name, p] of [...pics]) {
      if (!p) { const f = await find(name).catch(() => null); if (!f || folder !== at) continue; pics.set(name, f); waiting.set(name, Promise.resolve(f)); again(name); out.push(name); continue; }
      const now = await at.stamp(p.path).catch(() => null);
      // Leave a file that is still being written until it settles.
      if (now === null || now === p.stamp || Date.now() - now < 700) continue;
      const f = await find(name).catch(() => null);
      if (!f || folder !== at || pics.get(name) !== p) continue;
      try { await f.url; } catch { continue; }
      pics.set(name, f); waiting.set(name, Promise.resolve(f)); again(name); out.push(name);
      void p.url.then((u) => setTimeout(() => gone(u), 4000)).catch(() => {});
    }
  } finally { looking = false; }
  return out;
}

/** `name` is what to write in the paper; `show` the version quickest to draw. */
export interface Picture { name: string; show: string }
/** The pictures in the paper's folder, once each however many formats they come in. */
export async function gallery(root: string): Promise<Picture[] | null> {
  if (!folder?.pictures) return null;
  const forms = new Map<string, string[]>(), own = root.replace(/\.tex$/i, "");
  for (const p of await folder.pictures()) { const stem = p.replace(/\.\w+$/, ""); if (stem !== own && p.startsWith(base && `${base}/`)) forms.set(stem, [...(forms.get(stem) ?? []), p.slice(base ? base.length + 1 : 0)]); }
  return [...forms.values()].map((f) => ({ name: f.find((x) => /\.pdf$/i.test(x)) ?? f[0], show: f.find((x) => !/\.pdf$/i.test(x)) ?? f[0] })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/** Copies a picture into the folder the others are in. Never replaces a file. */
export async function keepPicture(f: File, root: string, as = ""): Promise<string> {
  const m = /^(.*)\.(png|jpe?g|pdf)$/i.exec(f.name);
  if (!m) throw new Error("LaTeX can use PNG, JPEG and PDF pictures.");
  const n = new Map<string, number>();
  for (const p of (await gallery(root)) ?? []) { const d = p.name.includes("/") ? p.name.slice(0, p.name.lastIndexOf("/")) : ""; n.set(d, (n.get(d) ?? 0) + 1); }
  const dir = [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "figures", stem = as || m[1].normalize("NFKD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "picture", b = new Uint8Array(await f.arrayBuffer());
  for (let i = 1; i < 100; i++) {
    const name = `${dir ? `${dir}/` : ""}${stem}${i > 1 ? `-${i}` : ""}.${m[2].toLowerCase()}`;
    if (await folder!.add!(join(base, name), b)) { waiting.delete(name); pics.delete(name); return name; }
  }
  throw new Error("There are already many pictures with this name.");
}
