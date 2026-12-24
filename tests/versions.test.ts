import { expect, it } from "vitest";
import { compare, runs } from "../src/diff";
import { ago, needsTrust, plainly } from "../src/git";

const show = (a: string, b: string) => compare(a, b).map((p) => p.pieces.map((x) => (x.s < 0 ? `[-${x.t}-]` : x.s ? `[+${x.t}+]` : x.t)).join(""));
it("finds the shortest change, whichever way it goes", () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let t = 0; t < 400; t++) {
    const a = Array.from({ length: rnd(14) }, () => "abc"[rnd(3)]), b = Array.from({ length: rnd(14) }, () => "abc"[rnd(3)]), r = runs(a, b);
    let i = 0, j = 0, same = 0;
    for (const x of r) { if (!x.s) { expect(a.slice(i, i + x.n)).toEqual(b.slice(j, j + x.n)); same += x.n; } if (x.s <= 0) i += x.n; if (x.s >= 0) j += x.n; }
    expect([i, j]).toEqual([a.length, b.length]);
    const lcs = a.reduce((row, x) => b.reduce((n, y, k) => [...n, x === y ? row[k] + 1 : Math.max(row[k + 1], n[k])], [0]), Array(b.length + 1).fill(0) as number[]);
    expect(same).toBe(lcs.at(-1));
  }
});
it("shows changed paragraphs in whole words", () => {
  expect(show("One two three.\n\nLeft alone.\n\nLast.", "One four five three.\n\nLeft alone.\n\nLast one.")).toEqual(["One [-two-][+four five+] three.", "Last[+ one+]."]);
  expect(show("a big cat sat", "a small dog sat")).toEqual(["a [-big cat-][+small dog+] sat"]);
  expect(show("A.\n\nB.\n", "A.\n\nNew here.\n\nB.\n")).toEqual(["[+New here.+]"]);
});
it("keeps maths and commands whole, and ignores rewrapping", () => {
  expect(show("so $x + 1$ is \\cite{a,b} here", "so $x + 2$ is \\cite{a} here")).toEqual(["so [-$x + 1$-][+$x + 2$+] is [-\\cite{a,b}-][+\\cite{a}+] here"]);
  expect(show("one two\nthree four", "one\ntwo three\nfour")).toEqual([]);
});
it("knows where each passage is, and copes with a whole rewrite", () => {
  const b = "Same.\n\nChanged now.\n\nEnd.";
  expect(compare("Same.\n\nChanged.\n\nEnd.", b).map((p) => b.slice(p.at, p.at + 7))).toEqual(["Changed"]);
  const long = (w: string) => Array.from({ length: 9000 }, (_, i) => w + i).join(" "), t = performance.now();
  expect(compare(long("a"), long("b"))).toHaveLength(1);
  expect(performance.now() - t).toBeLessThan(2500);
});
it("speaks plainly", () => {
  const now = new Date(2026, 5, 10, 12).getTime() / 1000;
  expect([10, 600, 7200, 90000, 86400 * 30].map((s) => ago(now - s, now))).toEqual(["Just now", "10 minutes ago", "Today at 10:00", "Yesterday at 11:00", "11 May"]);
  expect(plainly(new Error("! [rejected] main -> main (fetch first)"))).toMatch(/Get changes first/);
  expect(plainly("fatal: something odd\nmore")).toBe("something odd");
  expect(needsTrust(new Error("NEEDS_TRUST"))).toBe(true);
  expect(plainly(new Error("NEEDS_TRUST"))).toMatch(/run programs/);
});
