import { expect, it } from "vitest";
import { parse } from "../src/parse";
import { firstGap, folderFor, start, templates } from "../src/templates";

// The project has no types for Node, which only the last step here needs.
const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env, node = "node:";
const all = (example: boolean, title = "") => templates.map((t) => ({ t, files: start(t, { title: title || t.sample, author: "A. Writer", example }) }));
it("fills in every template, with nothing left over", () => {
  for (const example of [true, false]) for (const { t, files } of all(example, "Costs & 50% of_it")) {
    const text = [...files.values()].join("");
    for (const f of files.values()) expect(f, t.id).not.toMatch(/^\s|\n{5}/);
    expect(files.has("main.tex"), t.id).toBe(true);
    expect(text, t.id).not.toMatch(/%%|@title@|@author@/);
    expect(text).toContain("Costs \\& 50\\% of\\_it");
    const d = parse(files.get("main.tex")!);
    expect(d.objs.filter((o) => o.kind === "title").length, t.id).toBe(1);
    expect(["title", "author"].every((f) => d.fields.has(f)), t.id).toBe(true);
    if (!example) expect(firstGap(text), t.id).not.toBeNull();
    if (t.id !== "letter" && t.id !== "thesis") expect(d.regions.length, t.id).toBeGreaterThan(1);
  }
});
it("reads titles and abstracts wherever a class puts them", () => {
  const s = "\\documentclass{elsarticle}\n\\begin{document}\n\\begin{frontmatter}\n\\title{One}\n\\author{A}\n\\author{B}\n\\begin{abstract}\nWords.\n\\end{abstract}\n\\end{frontmatter}\n\\end{document}\n", d = parse(s), f = d.fields.get("title")!;
  expect(s.slice(f.from, f.to)).toBe("One");
  expect(d.objs.filter((o) => o.kind === "title").map((o) => s.slice(o.from, o.to))).toEqual(["\\title{One}"]);
  expect(d.code.map((c) => s.slice(c.from, c.to)).join()).toContain("author{B}"); // never hidden
  expect(d.hides.some((h) => h.text === "Abstract")).toBe(true);
});
it("names the folder after the title", () => {
  expect(["On Keeping a Skill!", "", "Über & über"].map(folderFor)).toEqual(["on-keeping-a-skill", "new-paper", "uber-uber"]);
});
// `OUT=folder npx vitest run tests/templates.test.ts` writes them out, to compile and picture.
it.runIf(env.OUT)("writes them out", async () => {
  const { mkdirSync, writeFileSync } = await import(/* @vite-ignore */ `${node}fs`), { dirname } = await import(/* @vite-ignore */ `${node}path`);
  for (const example of [true, false]) for (const { t, files } of all(example)) for (const [p, s] of files) { const to = `${env.OUT}/${t.id}${example ? "" : "-bare"}/${p}`; mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, s); }
});
