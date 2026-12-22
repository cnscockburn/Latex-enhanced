/** Figures from the paper's folder. PDF figures are drawn with pdf.js, loaded only when one appears. */
import { el } from "./render";
import { join, type Folder } from "./project";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

interface Pic { url: Promise<string>; w: number; h: number }
let folder: Folder | null = null, base = "", paths: string[] = [];
const pics = new Map<string, Pic | null>(), waiting = new Map<string, Promise<Pic | null>>();

export function setFolder(f: Folder | null, root: string) {
  for (const p of pics.values()) void p?.url.then((u) => URL.revokeObjectURL(u)).catch(() => {});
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
  return URL.createObjectURL(blob);
}
async function find(name: string): Promise<Pic | null> {
  const has = /\.(pdf|png|jpe?g|svg)$/i.test(name);
  for (const dir of ["", ...paths]) for (const x of has ? [""] : [".pdf", ".png", ".jpg", ".jpeg"]) {
    const path = join(base, `${dir}/${name}${x}`), b = await folder?.read(path);
    if (!b) continue;
    const ext = path.split(".").pop()!.toLowerCase().replace("jpeg", "jpg"), [w, h] = size(b, ext) ?? [4, 3];
    let url: Promise<string> | null = null;
    const type = { png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml" }[ext];
    return { w, h, get url() { return (url ??= type ? Promise.resolve(URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type }))) : drawPdf(b)); } };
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
