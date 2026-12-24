/**
 * The cursor in the paper. It is as tall as the letters of its line and level with them, whatever it is beside.
 * CodeMirror measures whatever is next to it, so it came out taller beside a section number, and as tall as a whole figure.
 */
import { EditorSelection, type Extension } from "@codemirror/state";
import { EditorView, layer, RectangleMarker } from "@codemirror/view";

interface Box { top: number; bottom: number; left: number; right: number }

/** Where a cursor goes, from the row of a line it is in, when there are no letters there to go by. Letters sit in the middle of their row. */
export function inRow(c: Box, top: number, row: number, tall: number): number {
  const n = Math.max(0, Math.floor(((c.top + c.bottom) / 2 - top) / row));
  return top + n * row + (row - tall) / 2;
}

/** The letters nearest the cursor on its own row: of those boxes, the closest in height, then along the line. */
export function nearest<T extends Box>(c: Box, boxes: T[]): T | null {
  const mid = (c.top + c.bottom) / 2, far = (b: Box) => Math.abs((b.top + b.bottom) / 2 - mid) * 20 + Math.max(0, b.left - c.left, c.left - b.right);
  return boxes.filter((b) => b.right - b.left > 1 && b.top < c.bottom && b.bottom > c.top).sort((a, b) => far(a) - far(b))[0] ?? null;
}

const ASIDE = "math, .num, .bullet, .mflag-w, sup, sub, .cm-widgetBuffer";
/** A cursor before a section number or a bullet belongs in front of the first word, where typing goes. */
function pastNumber(line: HTMLElement, c: Box): number | undefined {
  const lead = line.querySelector(".num, .bullet"); if (!lead) return undefined;
  const range = document.createRange(); range.setStartAfter(lead); range.setEnd(line, line.childNodes.length);
  const first = [...range.getClientRects()].find((r) => r.width > 1), box = lead.getBoundingClientRect();
  const start = first?.left ?? (lead.matches(".num") ? line.getBoundingClientRect().left : box.right);
  return c.left < start && c.left <= box.right ? start : undefined;
}
/** The top and height the cursor should have, and its place along the line if that changes. */
function level(view: EditorView, head: number, c: Box): { top: number; height: number; left?: number } {
  const at = view.domAtPos(head), node = at.node instanceof Element ? at.node : at.node.parentElement!, line = node.closest<HTMLElement>(".cm-line");
  if (!line) {
    // Beside an equation, table or figure: where typing goes, on the line above or below it.
    const text = view.contentDOM, size = parseFloat(getComputedStyle(text).fontSize), block = view.lineBlockAt(head), under = block.to === head && block.from < head;
    return { top: under ? c.bottom + 4 : c.top, height: Math.min(size, Math.max(c.bottom - c.top, 1)), left: text.getBoundingClientRect().left };
  }
  const style = getComputedStyle(line), size = parseFloat(style.fontSize);
  const own = (e: Element) => { const s = getComputedStyle(e); return s.fontSize === style.fontSize && s.fontFamily === style.fontFamily; };
  if (at.node.nodeType === Node.TEXT_NODE && own(node) && !node.closest(ASIDE)) return { top: c.top, height: c.bottom - c.top };
  const boxes: DOMRect[] = [], walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    if (!t.nodeValue?.trim() || t.parentElement!.closest(ASIDE) || !own(t.parentElement!)) continue;
    range.selectNodeContents(t); boxes.push(...range.getClientRects());
  }
  const by = nearest(c, boxes);
  const left = pastNumber(line, c);
  if (by) return { top: by.top, height: by.bottom - by.top, left };
  const row = parseFloat(style.lineHeight) || size * 1.62;
  return { left, top: inRow(c, line.getBoundingClientRect().top + parseFloat(style.paddingTop), row, size), height: size };
}

/** Draws the cursor in place of CodeMirror's own, which `src/style.css` hides. Selected words are still drawn by CodeMirror. */
export const caret: Extension = layer({
  above: true, class: "cm-caretLayer",
  markers(view) {
    return view.state.selection.ranges.flatMap((r) => {
      const at = r.empty ? r : EditorSelection.cursor(r.head, r.assoc), c = view.coordsAtPos(at.head, at.assoc || 1);
      return !c ? [] : RectangleMarker.forRange(view, "caret", at).map((m) => {
        const to = level(view, at.head, c);
        return new RectangleMarker("caret", m.left + (to.left === undefined ? 0 : to.left - c.left), m.top + to.top - c.top, null, to.height);
      });
    });
  },
  update(u, dom) {
    // Starts the blink again, so the cursor is never hidden just after it moves.
    if (u.selectionSet || u.docChanged) dom.style.animationName = dom.style.animationName === "cm-blink" ? "cm-blink2" : "cm-blink";
    return u.docChanged || u.selectionSet || u.transactions.length > 0;
  },
  mount(dom) { dom.style.animationDuration = "1200ms"; },
});
