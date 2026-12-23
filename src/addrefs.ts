/** The box for adding references: paste DOIs, links, arXiv numbers or BibTeX, or type a title, and see each one before it goes in. */
import { reference, shortNames, yearOf, type Entry } from "./bib";
import { asWork, learn, lookup, fetchWork, twin, type Work } from "./crossref";
import { asEntry, entrySource, keyFor, type NewRef } from "./elements";
import { leads, rekey, type Lead } from "./gather";
import type { Doc } from "./parse";
import { el, richText } from "./render";

export interface Asked { /** What was pasted, to start with. */ text: string; /** Whether they are being cited here too. */ cite: boolean; doc: Doc; done(add: NewRef[], cite: string[]): void; moved(): void }
interface Row { lead: Lead | null; e?: Entry; work?: Work; src?: string; had?: { key: string; sure: boolean }; state: "waiting" | "busy" | "ready" | "none" | "failed"; on: boolean }

export function refBox(o: Asked): HTMLElement {
  const input = el("textarea"), list = el("div", "r-list"), say = el("p", "c-foot"), go = el("button", "act r-go"), dom = el("div", "ref-box", input, list, el("div", "r-end", say, go));
  let rows: Row[] = [], searched = "", busy = false;
  input.rows = 1; input.spellcheck = false; input.placeholder = "DOI, link, arXiv number, BibTeX or a title"; input.setAttribute("aria-label", "References to add: DOIs, links, arXiv numbers, BibTeX or a title");
  say.setAttribute("role", "status"); go.type = "button";
  const label = (k: string) => { const e = o.doc.bib.get(k)?.entry; return e ? richText(`${shortNames(e)}, ${yearOf(e)}`, o.doc).textContent! : k; };
  const chosen = () => rows.filter((r) => r.state === "ready" && r.on);
  const settle = (r: Row, w: Work, e: Entry) => { r.work = w; r.e = e; r.state = "ready"; r.had = twin(w, o.doc.bib) ?? undefined; r.on = !r.had || (r.had.sure && o.cite); };
  const read = () => {
    const found = leads(input.value).list, id = (l: Lead) => (l.kind === "bibtex" ? l.src : l.kind + l.id.toLowerCase()), old = new Map(rows.filter((r) => r.lead).map((r) => [id(r.lead!), r]));
    if (!found.length && searched && input.value.trim() === searched) return;
    searched = "";
    rows = found.map((lead) => {
      const was = old.get(id(lead));
      if (was) return was;
      const r: Row = { lead, state: "waiting", on: true };
      if (lead.kind === "bibtex") { r.src = lead.src; settle(r, asWork(lead.e), lead.e); }
      return r;
    });
    draw();
  };
  const fetchAll = async () => {
    if (busy) return;
    busy = true;
    const q = input.value.trim(), wait = rows.filter((r) => r.state === "waiting" || r.state === "failed");
    if (rows.length) for (const r of wait) {
      r.state = "busy"; draw();
      try { const w = r.lead!.kind === "bibtex" ? null : await fetchWork(r.lead as Exclude<Lead, { kind: "bibtex" }>); if (w) settle(r, w, asEntry(w, "new")); else r.state = "none"; } catch { r.state = "failed"; }
      if (!dom.isConnected) return;
    } else if (q.length > 3) {
      say.textContent = "Asking Crossref…";
      try {
        const got = await lookup(q);
        if (!dom.isConnected) return;
        if (input.value.trim() === q) { searched = q; rows = got.map((w) => { const r: Row = { lead: null, state: "ready", on: false }; settle(r, w, asEntry(w, "new")); r.on = false; return r; }); }
        if (!got.length) { busy = false; draw(); say.textContent = "No matches on Crossref."; return; }
      } catch { busy = false; draw(); say.textContent = "Crossref could not be reached."; say.classList.add("bad"); return; }
    }
    busy = false; draw();
    if (searched) list.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus();
  };
  const finish = () => {
    const taken = new Set(o.doc.bib.keys()), add: NewRef[] = [], cite: string[] = [];
    for (const r of chosen()) {
      if (r.had?.sure) { cite.push(r.had.key); continue; }
      const w = r.work!, e = r.e!, own = r.src && !taken.has(e.key) ? e.key : keyFor(w, taken);
      taken.add(own); cite.push(own);
      if (!r.src) learn(w);
      add.push(r.src ? { key: own, e: { ...e, key: own }, source: () => rekey(r.src!, e, own) } : { key: own, e: asEntry(w, own), source: (bib) => entrySource(w, own, bib) });
    }
    if (add.length || (o.cite && cite.length)) o.done(add, cite);
  };
  const enter = () => { const n = rows.some((r) => r.state === "waiting" || r.state === "failed"); if (n || (!rows.length && input.value.trim())) void fetchAll(); else if (chosen().length) finish(); else list.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus(); };
  const note = (r: Row): Node | string => {
    if (r.had?.sure) return el("span", o.cite ? "quiet" : "r-warn", o.cite ? "Already in your references. The existing entry will be cited." : "Already in your references");
    if (!r.had) return "";
    const n = el("span", "r-warn", `This title is already in your references, as ${label(r.had.key)}. `), key = r.had.key;
    if (o.cite) { const b = el("button", "act", "Cite existing entry"); b.type = "button"; b.onclick = () => o.done([], [key]); n.append(b); }
    return n;
  };
  const draw = () => {
    const at = [...list.querySelectorAll("input")].indexOf(document.activeElement as HTMLInputElement);
    list.replaceChildren(...rows.map((r) => {
      const id = r.lead && r.lead.kind !== "bibtex" ? `${r.lead.kind === "arxiv" ? "arXiv:" : ""}${r.lead.id}` : "";
      if (r.state !== "ready") return el("div", `r-row ${r.state}`, el("span", "r-mark"), el("div", "", el("span", "doi", id), el("div", "r-note", r.state === "busy" ? "Looking it up…" : r.state === "none" ? el("span", "bad", "No record found. Check for a missing character.") : r.state === "failed" ? el("span", "bad", "Couldn’t connect. Press Enter to try again.") : "Press Enter to look it up")));
      const c = el("input"), stuck = !!r.had?.sure && !o.cite;
      c.type = "checkbox"; c.checked = r.on; c.disabled = stuck; c.onchange = () => { r.on = c.checked; foot(); };
      c.onkeydown = (k) => { if (k.key === "Enter") { k.preventDefault(); if (!chosen().length && !stuck) r.on = true; finish(); } else if (k.key === "ArrowDown" || k.key === "ArrowUp") { k.preventDefault(); const all = [...list.querySelectorAll<HTMLInputElement>("input:not(:disabled)")], n = all.indexOf(c) + (k.key === "ArrowDown" ? 1 : -1); (all[n] ?? (n < 0 ? input : c)).focus(); } };
      const words = el("span", "r-text", richText(reference(r.e!), o.doc)), said = note(r), doi = r.work!.doi;
      return el("label", `r-row${stuck ? " had" : ""}`, c, el("div", "", words, ...(doi && !/arxiv/i.test(doi) ? [el("div", "doi", doi)] : []), ...(said ? [el("div", "r-note", said)] : [])));
    }));
    if (at >= 0) list.querySelectorAll("input")[at]?.focus();
    foot(); o.moved();
  };
  const foot = () => {
    const n = chosen(), fresh = n.filter((r) => !r.had?.sure).length, wait = rows.filter((r) => r.state === "waiting" || r.state === "failed").length;
    say.classList.remove("bad");
    say.textContent = busy ? "Looking up one at a time…" : wait ? `Enter looks ${wait === 1 ? "it" : `${wait}`} up. Only the ${wait === 1 ? "number is" : "numbers are"} sent.` : searched ? "Tick the references to add" : rows.length ? (n.length ? "Enter puts them in" : "") : input.value.trim() ? "Enter searches Crossref for this title" : "You can paste several at once";
    go.hidden = !n.length; go.textContent = o.cite ? (fresh ? "Add and cite" : "Cite") : `Add ${fresh === 1 ? "reference" : `${fresh} references`}`;
  };
  go.onclick = finish;
  input.oninput = () => read();
  input.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enter(); } else if (e.key === "ArrowDown" && input.selectionEnd === input.value.length && list.querySelector<HTMLInputElement>("input:not(:disabled)")) { e.preventDefault(); list.querySelector<HTMLInputElement>("input:not(:disabled)")!.focus(); } };
  input.value = o.text.trim();
  read(); foot();
  return dom;
}
