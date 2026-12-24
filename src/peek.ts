/** What a citation, cross-reference or footnote points at, shown where it is when you rest on it. */
import { EditorView } from "@codemirror/view";
import { reference } from "./bib";
import { model } from "./editor";
import { targets } from "./elements";
import type { Doc, Obj } from "./parse";
import { drawObj, el, richText } from "./render";

const WAIT = 320, LINGER = 180;

function faces(o: Obj, text: string, d: Doc): HTMLElement[] {
  if (o.kind === "note") return [el("div", "", richText(text.slice(o.from, o.to).replace(/^\\footnote\{([\s\S]*)\}$/, "$1"), d))];
  if (o.kind === "cite") return (o.keys ?? []).map((k) => {
    const b = d.bib.get(k);
    return el("div", b ? "peek-ref" : "peek-none", b ? richText(b.entry ? reference(b.entry) : text.slice(b.bodyFrom, b.to).trim(), d) : `Nothing in the references is called “${k}”.`);
  });
  const all = targets(text, d);
  return (o.keys ?? []).map((k) => {
    const pos = text.indexOf(`\\label{${k}}`), t = all.find((x) => x.label === k), hit = d.objs.find((x) => /^(figure|table|display)$/.test(x.kind) && x.from <= pos && pos < x.to);
    if (!d.labels.has(k) || pos < 0) return el("div", "peek-none", `Nothing in this paper is labelled “${k}”.`);
    if (hit) return el("div", "peek-obj", drawObj(hit, text.slice(hit.from, hit.to), d, () => null, null));
    if (t?.kind !== "Section") return el("div", "", el("b", "", `${d.names.get(k) ?? "Item"} ${d.labels.get(k)}`));
    // A section shows its name and how it begins.
    const from = d.wraps.find((w) => w.from === t.pos)?.to ?? t.pos, next = d.regions.find((r) => r.from > t.pos)?.from ?? d.bodyTo;
    const first = text.slice(from, next).split(/\n[ \t]*\n/).map((p) => p.replace(/^\s*(\\label\{[^}]*\}|%[^\n]*\n?|[\ue000-\ue003][^\n]*\n?)\s*/g, "").trim()).find((p) => p && !/^\\(begin|section|subsection|subsubsection|input)|^%|[\ue000-\ue003]/.test(p));
    return el("div", "", el("b", "", `${t.num}  `, richText(t.text, d)), ...(first ? [el("div", "peek-start", richText(first, d))] : []));
  });
}

export function peek(view: EditorView) {
  const box = el("div", "peek");
  box.hidden = true; box.setAttribute("role", "tooltip");
  document.body.append(box);
  let over: HTMLElement | null = null, timer = 0;
  const hide = () => { clearTimeout(timer); over = null; box.hidden = true; box.replaceChildren(); };
  const later = () => { clearTimeout(timer); timer = window.setTimeout(hide, LINGER); };
  const show = (n: HTMLElement) => {
    if (!n.isConnected) return;
    if (n.dataset.say) { put(n, n.dataset.say.split("\n").map((t) => el("div", "", t))); return; }
    const d = view.state.field(model).doc, pos = view.posAtDOM(n), o = d.objs.find((x) => x.dFrom <= pos && pos <= x.dTo && n.classList.contains(`o-${x.kind}`));
    if (!o || view.state.field(model).session?.from === o.from) return;
    // Nothing to show if the thing itself is already in view.
    const aim = o.kind === "ref" && o.keys?.length === 1 ? view.state.doc.toString().indexOf(`\\label{${o.keys[0]}}`) : -1, there = aim < 0 ? undefined : d.objs.find((x) => x.block && x.from <= aim && aim < x.to);
    if (there) { const b = view.lineBlockAt(there.from), top = b.top + view.documentTop; if (top > 60 && top + b.height < innerHeight) return; }
    const kids = faces(o, view.state.doc.toString(), d);
    if (kids.length) put(n, kids);
  };
  const put = (n: HTMLElement, kids: HTMLElement[]) => {
    box.replaceChildren(...kids);
    // A picture of a control isn't one.
    box.querySelectorAll("[role=button]").forEach((x) => x.removeAttribute("role"));
    box.hidden = false;
    const r = n.getClientRects()[0], h = box.offsetHeight, up = r.bottom + h + 16 > innerHeight && r.top > innerHeight - r.bottom;
    box.style.left = `${Math.max(12, Math.min(r.left - 18, document.documentElement.clientWidth - box.offsetWidth - 12))}px`;
    box.style.top = up ? "auto" : `${r.bottom + 8}px`; box.style.bottom = up ? `${innerHeight - r.top + 8}px` : "auto";
  };
  view.dom.addEventListener("pointerover", (e) => {
    const n = e.pointerType === "touch" || e.buttons ? null : (e.target as Element).closest<HTMLElement>(".o-cite, .o-ref, .o-note, .mflag");
    if (n === over && n) { clearTimeout(timer); if (box.hidden) timer = window.setTimeout(() => show(n), WAIT); return; }
    if (!n) { if (over) later(); return; }
    clearTimeout(timer); over = n;
    timer = window.setTimeout(() => show(n), box.hidden ? WAIT : 60);
  });
  view.dom.addEventListener("pointerleave", () => { if (over) later(); });
  box.addEventListener("pointerenter", () => clearTimeout(timer));
  box.addEventListener("pointerleave", later);
  for (const e of ["scroll", "mousedown", "keydown"]) addEventListener(e, (x) => { if (over && !box.contains(x.target as Node)) hide(); }, { capture: true, passive: true });
}
