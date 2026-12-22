import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { differs, Keeper, readCopy, type Left, type Shelf } from "../src/spare";

const copy = (files: Left[]) => JSON.stringify({ v: 1, when: 5, files });
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("window", globalThis); }); afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("ignores a copy it can't trust", () => {
  for (const t of [null, "", "{", "[]", '{"v":2}', '{"v":1,"when":1,"files":[{"path":1,"now":"x","was":null}]}']) expect(readCopy(t)).toBeNull();
  expect(readCopy(copy([{ path: "a.tex", was: null, now: "x" }]))?.files).toHaveLength(1);
});
it("shows only what the disk doesn't have, and says if the disk moved on", async () => {
  const disk: Record<string, string> = { "a.tex": "old words", "b.tex": "saved after all", "c.tex": "changed by someone" };
  const d = await differs(readCopy(copy([{ path: "a.tex", was: "old words", now: "new words" }, { path: "b.tex", was: "b", now: "saved after all" }, { path: "c.tex", was: "c", now: "mine" }, { path: "new.tex", was: null, now: "made" }]))!, async (p) => disk[p] ?? null);
  expect(d.map((f) => [f.path, f.moved])).toEqual([["a.tex", false], ["c.tex", true], ["new.tex", false]]);
});
function shelf() { const log: string[] = []; const s: Shelf = { get: async () => null, put: async (t) => { log.push(JSON.parse(t).files[0].now); }, drop: async () => { log.push("drop"); } }; return { s, log }; }
it("keeps a copy every few seconds while you type, and lets it go once saved", async () => {
  let now = ""; const { s, log } = shelf(), k = new Keeper(() => (now ? [{ path: "a", was: "", now }] : []), () => {});
  k.use(s);
  for (let i = 0; i < 40; i++) { now = `v${i}`; k.touch(); await vi.advanceTimersByTimeAsync(200); }
  expect(log).toEqual(["v14", "v29"]);
  await k.drop(); expect(log.at(-1)).toBe("drop");
  await vi.advanceTimersByTimeAsync(9000); expect(log).toHaveLength(3);
});
it("leaves another paper's copy alone, and one it hasn't asked about", async () => {
  const one = shelf(), two = shelf(), k = new Keeper(() => [{ path: "a", was: "", now: "x" }], () => {});
  k.use(one.s); await k.drop(); expect(one.log).toEqual([]);
  k.touch(); k.use(two.s); await vi.advanceTimersByTimeAsync(9000); expect([one.log, two.log]).toEqual([[], []]);
});
it("says once if no copy can be kept, and goes on trying", async () => {
  let said = 0, tries = 0; const k = new Keeper(() => [{ path: "a", was: "", now: "x" }], () => said++);
  k.use({ get: async () => null, put: async () => { tries++; throw new Error("full"); }, drop: async () => {} });
  for (let i = 0; i < 3; i++) { k.touch(); await vi.advanceTimersByTimeAsync(3100); }
  expect([said, tries]).toEqual([1, 3]);
});
