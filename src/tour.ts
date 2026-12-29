/** The bar shown over the paper after a click in Export, Changes or Plan has brought you to it: the way back, and on to the next place. */
import { el } from "./render";

export interface Stop {
  /** The page it goes back to. */ page: string; back(): void;
  /** What this place is, when there are several to go through. */ what?: string; i?: number; n?: number; step?(by: number): void;
  /** The person has finished. */ done(): void;
}
const button = (cls: string, run: () => void, name: string) => { const b = el("button", cls, name); b.type = "button"; b.onclick = run; return b; };
const bar = el("div", "tour"); let now: Stop | null = null;
bar.hidden = true; bar.setAttribute("role", "toolbar");

export function tour(s: Stop | null) {
  now = s; bar.hidden = !s;
  if (!s) return;
  if (!bar.isConnected) document.body.append(bar);
  const n = s.n ?? 1, i = s.i ?? 0, held = bar.contains(document.activeElement) ? document.activeElement!.textContent : null;
  const step = (by: number, name: string) => { const b = button("act", () => s.step!(by), name); b.disabled = i + by < 0 || i + by >= n; return b; };
  bar.setAttribute("aria-label", `From ${s.page}`);
  bar.replaceChildren(button("act r-go", () => { const x = now; tour(null); x?.back(); }, `Back to ${s.page}`), ...(s.what && n > 1 ? [el("span", "", `${s.what} ${i + 1} of ${n}`), step(-1, "Previous"), step(1, "Next")] : []), button("act", () => { const x = now; tour(null); x?.done(); }, "Done"));
  if (held) [...bar.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === held && !b.disabled)?.focus();
}
/** Whether the bar on show leads back to a page. */
export const touring = (page: string) => now?.page === page;
