/** What can be done with the words or the thing just selected, shown beside them. It appears once a mouse selection is finished, and goes with the selection. */
import { EditorView, type ViewUpdate } from "@codemirror/view";
import { model } from "./editor";
import { wordsAt } from "./notes";
import { el } from "./render";

export interface Deed { name: string; title: string; run(): void }
export class SelBar {
  private box = el("div", "selbar");
  /** `deeds` is asked each time, and told whether words are selected or one whole thing, such as an equation. */
  constructor(private view: EditorView, private deeds: (words: boolean) => Deed[]) {
    this.box.hidden = true; this.box.setAttribute("role", "toolbar"); this.box.setAttribute("aria-label", "Selected words");
    document.body.append(this.box);
    view.dom.addEventListener("mousedown", (e) => { this.hide(); if (e.button === 0) addEventListener("mouseup", () => setTimeout(() => this.show(), 60), { once: true }); });
    addEventListener("scroll", () => this.hide(), { passive: true }); addEventListener("resize", () => this.hide());
  }
  hide() { this.box.hidden = true; }
  changed(u: ViewUpdate) { if (u.docChanged || u.selectionSet || (u.focusChanged && !u.view.hasFocus)) this.hide(); }
  private show() {
    const { from, to } = this.view.state.selection.main, { doc, session } = this.view.state.field(model);
    if (from === to || session || !this.view.hasFocus) return;
    const words = !!wordsAt(this.view.state.doc.toString(), doc, from, to), thing = words ? undefined : doc.objs.find((o) => o.from === from && o.to === to), deeds = words || thing ? this.deeds(words) : [];
    if (!deeds.length) return;
    this.box.replaceChildren(...deeds.map((d) => { const b = el("button", "", d.name); b.type = "button"; b.title = d.title; b.tabIndex = -1; b.onmousedown = (e) => e.preventDefault(); b.onclick = () => { this.hide(); d.run(); }; return b; }));
    const a = this.view.coordsAtPos(from, 1), z = this.view.coordsAtPos(to, -1);
    if (!a || !z || a.top > innerHeight) return;
    this.box.hidden = false;
    const w = this.box.offsetWidth, one = Math.abs(a.top - z.top) < 4;
    this.box.style.left = `${Math.max(12, Math.min(one ? (a.left + z.right - w) / 2 : a.left, document.documentElement.clientWidth - w - 12))}px`;
    // Something taller than the window above it has the bar at the top of the window.
    this.box.style.top = `${Math.max(66, a.top - this.box.offsetHeight - 8)}px`;
  }
}
