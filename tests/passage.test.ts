import { describe, expect, it } from "vitest";
import { compare } from "../src/diff";
import { blend, settled, weave, type Both } from "../src/clash";
import { suggest, type Version } from "../src/git";
import { counterpart, passageAt, trace, type Past, type Step } from "../src/trace";

const A = "The hat tiles the plane, but only in patterns that never repeat.", B = "The hat tiles the plane, but never periodically.", OTHER = "We thank the referees for their patience.";
/** A made-up history: each version's files, and which came before it. */
function history(vs: { id: string; before?: string[]; files: Record<string, string> }[]): Past {
  const at = (id: string) => vs.find((v) => v.id === (id === "HEAD" ? vs[0].id : id));
  const parent = (id: string) => at(id)?.before?.[0];
  const get = (rev: string, p: string) => (rev.endsWith("^") ? at(parent(rev.slice(0, -1)) ?? "") : at(rev))?.files[p] ?? null;
  // As git does, versions that left the file alone are passed over.
  const near = (id: string, p: string): string[] => (at(id)?.before ?? []).flatMap((b) => (touched(b, p) ? [b] : near(b, p)));
  const touched = (id: string, p: string) => { const b = at(id)!.before ?? []; return b.length ? b.every((x) => at(x)!.files[p] !== at(id)!.files[p]) || b.length > 1 : p in at(id)!.files; };
  return {
    log: async (p) => vs.filter((v) => touched(v.id, p)).map((v): Version => ({ id: v.id, who: "", email: "", when: 0, title: v.id, more: "", sent: true, before: near(v.id, p) })),
    version: async (id) => { const now = at(id)!.files, was = at(parent(id) ?? "")?.files ?? {}; return [...new Set([...Object.keys(now), ...Object.keys(was)])].filter((p) => now[p] !== was[p]).map((path) => ({ path, how: !(path in was) ? "A" : !(path in now) ? "D" : "M" })); },
    text: async (rev, p) => get(rev, p),
  };
}
const walk = async (t: string, p: string, h: Past) => { const out: Step[] = []; for await (const s of trace(t, p, h)) out.push(s); return out.map((s) => [s.v?.id ?? "now", s.was, s.now]); };

describe("a passage's history", () => {
  it("takes whole paragraphs and stays in one file", () => {
    const s = `One.\n\nTwo\nmore.\n\nThree.\ue000Four.\ue001`;
    expect(s.slice(...Object.values(passageAt(s, 8, 8)!) as [number, number])).toBe("Two\nmore.");
    expect(s.slice(...Object.values(passageAt(s, 8, s.length)!) as [number, number])).toBe("Two\nmore.\n\nThree.");
    expect(passageAt("\n\n", 0, 0)).toBeNull();
  });
  it("finds the same paragraph after it is reworded or moved, and not an unrelated one", () => {
    expect(counterpart(A, `${OTHER}\n\n${B}\n`)).toBe(B);
    expect(counterpart(A, OTHER)).toBeNull();
  });
  it("gives each change once, passing over versions that left it alone", async () => {
    const h = history([{ id: "c4", before: ["c3"], files: { m: `${OTHER} Again.\n\n${A}` } }, { id: "c3", before: ["c2"], files: { m: `${OTHER}\n\n${A}` } }, { id: "c2", before: ["c1"], files: { m: `${B}\n\n${OTHER}` } }, { id: "c1", files: { m: OTHER } }]);
    expect(await walk(A, "m", h)).toEqual([["c3", B, A], ["c2", null, B]]);
    expect((await walk(`${A} Always.`, "m", h))[0]).toEqual(["now", A, `${A} Always.`]);
  });
  it("follows it into the file it was moved from", async () => {
    const h = history([{ id: "c2", before: ["c1"], files: { "main.tex": OTHER, "intro.tex": A } }, { id: "c1", before: ["c0"], files: { "main.tex": `${OTHER}\n\n${A}` } }, { id: "c0", files: { "main.tex": `${OTHER}\n\n${B}` } }]);
    expect(await walk(A, "intro.tex", h)).toEqual([["c1", B, A], ["c0", null, B]]);
  });
  it("follows the side of a merge the words came from", async () => {
    const h = history([{ id: "m", before: ["x", "y"], files: { m: `${OTHER} More.\n\n${A}` } }, { id: "x", before: ["b"], files: { m: `${OTHER} More.\n\n${B}` } }, { id: "y", before: ["b"], files: { m: `${OTHER}\n\n${A}` } }, { id: "b", files: { m: `${OTHER}\n\n${B}` } }]);
    expect(await walk(A, "m", h)).toEqual([["y", B, A], ["b", null, B]]);
  });
  it("says so when it was never committed", async () => expect(await walk(A, "m", history([{ id: "a", files: { m: OTHER } }]))).toEqual([["now", null, A]]));
});

describe("clashes", () => {
  const base = "First one.\n\nThe cat sat on the mat today.\n\nLast one.\n";
  it("takes a heading as the start of a passage, with no empty line above it", () => {
    const base = "They slept for one night.\n\\section{Method}\nThirty people took part.\n\\end{document}\n", mine = base.replace("one night", "only one night"), ana = base.replace("one night", "a single night").replace("Thirty", "Forty");
    expect(compare(base, ana).map((p) => ana.slice(p.at).split("\n")[0])).toEqual(["They slept for a single night.", "\\section{Method}"]);
    const p = weave(base, mine, ana);
    expect(p.filter((x) => typeof x !== "string")).toHaveLength(1);
    expect(settled(p, ["Mine alone."])).toBe("Mine alone.\n\\section{Method}\nForty people took part.\n\\end{document}\n");
    // Taking a section out never runs the paragraphs beside it together.
    const long = "One.\n\\section{A}\nTwo.\n\nThree.\n\nFour.\n", cut = "One.\n\nThree.\n\nFour.\n";
    expect(weave(long, cut, long.replace("Four", "4")).join("")).toBe("One.\n\nThree.\n\n4.\n");
    expect(weave(long, long.replace("Four", "4"), cut).join("")).toBe("One.\n\nThree.\n\n4.\n");
  });
  it("settles by itself whatever only one side changed", () => {
    expect(weave(base, base.replace("First", "A first"), base.replace("Last", "The last"))).toEqual(["A first one.\n\nThe cat sat on the mat today.\n\nThe last one.\n"]);
    expect(weave(base, base, `${base}\nNew.\n`)).toEqual([`${base}\nNew.\n`]);
    expect(weave(base, base.replace("cat", "dog"), base.replace("cat", "dog")).join("")).toBe(base.replace("cat", "dog"));
  });
  it("offers both changes together only when they don't meet", () => {
    const p = weave(base, base.replace("cat", "dog"), base.replace("today", "yesterday"));
    expect((p[1] as Both).blend).toBe("The dog sat on the mat yesterday.\n\n");
    expect(settled(p, [(p[1] as Both).blend])).toBe(base.replace("cat", "dog").replace("today", "yesterday"));
    expect(blend("The cat sat.", "The dog sat.", "The hen sat.")).toBeNull();
  });
  it("gives each side back exactly, and keeps paragraphs apart", () => {
    const a = base.replace("cat", "dog"), b = base.replace("cat", "hen"), p = weave(base, a, b);
    expect(settled(p, [(p[1] as Both).mine])).toBe(a);
    expect(settled(p, [(p[1] as Both).theirs])).toBe(b);
    expect(settled(p, ["Mine alone."])).toBe("First one.\n\nMine alone.\n\nLast one.\n");
    expect(settled(p, [""])).toBe("First one.\n\nLast one.\n");
  });
  it("handles a passage one side took out, two new files, and a clash at the end", () => {
    const p = weave(base, base.replace("The cat sat on the mat today.\n\n", ""), base.replace("cat", "hen"));
    expect(settled(p, [(p[1] as Both).mine])).toBe("First one.\n\nLast one.\n");
    expect(settled(weave("", "x\n", "y\n"), ["y\n"])).toBe("y\n");
    const q = weave(base, base.replace("Last", "My last"), base.replace("Last", "Their last"));
    expect(settled(q, ["Ours."])).toBe("First one.\n\nThe cat sat on the mat today.\n\nOurs.\n");
  });
});

describe("a suggested message", () => {
  const doc = (x: string, y = "Two.") => `\\documentclass{article}\n\\begin{document}\n\\begin{abstract}\nShort.\n\\end{abstract}\n\n\\section{Introduction}\n\n${x}\n\n\\section{The \\emph{main} result}\n\n${y}\n\\end{document}\n`;
  const say = (from: string, to: string, path = "main.tex", how: "A" | "M" | "D" = "M") => suggest([{ path, how, from, to }]);
  it("names the sections", () => {
    expect(say(doc("One."), doc("Uno."))).toBe("Edit Introduction");
    expect(say(doc("One."), doc("Uno.", "Dos."))).toBe("Edit Introduction and The main result");
    expect(say(doc("One."), doc("One.").replace("Short.", "Long."))).toBe("Edit the abstract");
    expect(say(doc("One."), doc("One.", "Two.\n\n\\section{Proof}\n\nDone."))).toBe("Add Proof");
    expect(say("", "\\section{Methods}\nx", "methods.tex", "A")).toBe("Add Methods");
  });
  it("counts references and pictures", () => {
    const one = "@article{a,\n title={A}\n}\n", two = `${one}@book{b,\n title={B}\n}\n`;
    expect(say(one, two, "refs.bib")).toBe("Add 1 reference");
    expect(say(two, one.replace("{A}", "{Z}"), "refs.bib")).toBe("Update 1 reference, remove 1 reference");
    expect(suggest([{ path: "f/a.pdf", how: "A", from: "", to: "" }, { path: "b.png", how: "A", from: "", to: "" }])).toBe("Add 2 pictures");
  });
  it("sees a section moved between files as an edit, and the first commit as the first", () => {
    expect(suggest([{ path: "main.tex", how: "M", from: doc("One."), to: doc("One.").replace(/\\section\{Introduction\}[\s\S]*?(?=\\section)/, "\\input{intro}\n\n") }, { path: "intro.tex", how: "A", from: "", to: "\\section{Introduction}\n\nOne.\n" }])).toContain("Introduction");
    expect(suggest([], true)).toBe("First version");
  });
});
