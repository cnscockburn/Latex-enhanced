/** A question the paper can't go on without an answer to. */
import { el } from "./render";
export function ask<T extends string>(title: string, more: string, choices: [T, string][]): Promise<T | null> {
  const box = el("dialog", "ask"), acts = el("div", "ask-do"), h = el("h2", "", title), p = el("p", "", more);
  h.id = "ask-t"; p.id = "ask-m"; box.setAttribute("aria-labelledby", h.id); box.setAttribute("aria-describedby", p.id); box.setAttribute("role", "alertdialog");
  box.append(h, p, acts); document.body.append(box);
  return new Promise((done) => {
    let said: T | null = null;
    acts.append(...choices.map(([v, t], i) => { const b = el("button", i ? "act" : "act r-go", t); b.type = "button"; b.onclick = () => { said = v; box.close(); }; return b; }));
    box.onclose = () => { box.remove(); done(said); };
    box.showModal();
    acts.querySelector("button")!.focus();
  });
}
