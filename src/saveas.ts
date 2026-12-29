/** Save as, and Save a copy: the whole paper goes into a new folder of its own. */
import { chooseHome, newHome } from "./file";
import { el } from "./render";

export interface Saving {
  /** Whether the editor goes on with the new one. */ stay: boolean; /** What to call the folder, to begin with. */ name: string; /** What will be put in it. */ has: string[]; /** Pictures whose files can’t be read. */ lost: number; /** Why it is being asked, if something went wrong. */ why?: string;
  /** Makes the folder. Gives what to say if it can't. */ save(name: string): Promise<string | null>;
}
/** A name someone typed, as a folder: letters, numbers, dashes and underscores. */
export const folderName = (t: string) => t.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 70);
const button = (cls: string, run: () => void, ...x: (Node | string)[]) => { const b = el("button", cls, ...x); b.type = "button"; b.onclick = run; return b; };

/** Resolves once the box is closed, with whether anything was saved. */
export function saveAsBox(x: Saving): Promise<boolean> {
  const box = el("dialog", "ask save-as"), h = el("h2", "", x.stay ? "Save a copy" : "Save as"), name = el("input"), where = el("p", "sa-where"), said = el("p", "sa-said");
  let home: string | null = null, busy = false, good = false;
  h.id = "sa-t"; box.setAttribute("aria-labelledby", h.id); said.setAttribute("role", "status");
  name.type = "text"; name.value = x.name; name.spellcheck = false; name.autocomplete = "off"; name.placeholder = "For example, pendulum-second-draft";
  const folder = () => folderName(name.value), tell = (t: string, bad = false) => { said.textContent = t; said.classList.toggle("bad", bad); };
  const go = button("act r-go", () => void save(), x.stay ? "Save a copy" : "Save");
  const draw = () => {
    const to = home?.includes("\\") ? "\\" : "/";
    where.replaceChildren(...(home ? [el("span", "path", `${home}${home.endsWith(to) ? "" : to}${folder() || "…"}`), " ", button("act", () => void pick(), "Use another folder…")] : ["You will be asked where to keep it."]));
    go.disabled = busy || !folder();
  };
  const pick = async () => { try { const f = await chooseHome(); if (f) home = f; draw(); return !!f; } catch (e) { tell((e as Error).message, true); return false; } };
  const save = async () => {
    if (busy || !folder()) return;
    if (!home && !(await pick())) return;
    busy = true; draw(); tell("Saving…");
    const no = await x.save(folder()).catch((e: Error) => e.message);
    busy = false; draw();
    if (no) tell(no, true); else { good = true; box.close(); }
  };
  name.oninput = () => { tell(""); draw(); }; name.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); void save(); } };
  box.addEventListener("cancel", (e) => { if (busy) e.preventDefault(); });
  box.append(h, ...(x.why ? [el("p", "", x.why)] : []), el("label", "sa-name", el("span", "", "Name of the new folder"), name), where,
    el("p", "sa-has", `This saves ${x.has.length > 1 ? `${x.has.slice(0, -1).join(", ")} and ${x.has.at(-1)}` : x.has[0]}. Saved versions, and files the paper doesn’t use, are left out.${x.stay ? " You stay in the paper that is open now." : x.why ? "" : " You carry on in the new paper, and the old one stays as it was last saved."}`), ...(x.lost ? [el("p", "bad", `${x.lost === 1 ? "1 picture is" : `${x.lost} pictures are`} left out, because ${x.why ? "the old folder has gone" : `${x.lost === 1 ? "its file" : "their files"} can’t be found`}.`)] : []), said, el("div", "ask-do", go, button("act", () => { if (!busy) box.close(); }, "Cancel")));
  document.body.append(box); draw();
  return new Promise((done) => {
    box.onclose = () => { box.remove(); done(good); };
    box.showModal(); name.focus(); name.select();
    void newHome().catch(() => null).then((f) => { home = f; draw(); });
  });
}
