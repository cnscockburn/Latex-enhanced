import { describe, expect, it } from "vitest";
import { readBib } from "../src/bib";
import { balanced, decode, dropField, encode, retype, setField, wordsOf, type Edit } from "../src/bibtext";
import { cleanDoi, compare, pick, readWork } from "../src/crossref";

const BIB = `@article{a1,
  author  = {M{\\"u}ller, J{\\'o}zef and {Food and Drug Administration} and Lee, Kim},
  title   = {Shared Models in Human-{AI} Teams \\& Beyond},
  journal = "Theory",
  year    = 2023,
  month   = jan # " 3",
  pages   = {129--175}
}

@book{b2, title = {Other}, year = {1999},}
`;
const apply = (s: string, e: Edit | null) => (e ? s.slice(0, e.from) + e.insert + s.slice(e.to) : s);
const set = (s: string, key: string, f: string, v: string) => apply(s, setField(s, readBib(s).find((e) => e.key === key)!, f, v));
const get = (s: string, key: string, f: string) => wordsOf(s, readBib(s).find((e) => e.key === key)!, f);

describe("fields as words", () => {
  it("shows words, not code", () => {
    expect(get(BIB, "a1", "author")).toBe("Müller, Józef\nFood and Drug Administration\nLee, Kim");
    expect(get(BIB, "a1", "title")).toBe("Shared Models in Human-AI Teams & Beyond");
    expect(get(BIB, "a1", "pages")).toBe("129–175");
    expect(get(BIB, "a1", "year")).toBe("2023");
  });
  it("changes only what was edited", () => {
    expect(set(BIB, "a1", "title", "Shared Models in Human-AI Crews & Beyond")).toBe(BIB.replace("Teams", "Crews"));
    expect(set(BIB, "a1", "title", "Shared Models in Human-AI Teams & Beyond")).toBe(BIB);
    expect(set(BIB, "a1", "author", "Müller, Józef\nFood and Drug Administration\nLee, Kim\nRoy, A.")).toBe(BIB.replace("Lee, Kim", "Lee, Kim and Roy, A."));
    expect(set(BIB, "a1", "title", "Shared Models in Teams & Beyond")).toBe(BIB.replace("Human-{AI} ", ""));
    expect(set(BIB, "a1", "journal", 'The "new" Theory')).toContain('journal = "The {"}new{"} Theory"');
    expect(set(BIB, "a1", "year", "2024")).toContain("year    = {2024},");
  });
  it("adds and removes fields in the file's own style", () => {
    expect(set(BIB, "a1", "doi", "10.1/x_y")).toBe(BIB.replace("{129--175}", "{129--175},\n  doi     = {10.1/x_y}"));
    expect(set(BIB, "b2", "doi", "10.1/x")).toBe(BIB.replace("{1999},", "{1999}, doi = {10.1/x},"));
    const e = readBib(BIB)[0];
    expect(apply(BIB, dropField(BIB, e, "year"))).toBe(BIB.replace("\n  year    = 2023,", ""));
    expect(readBib(apply(BIB, dropField(BIB, e, "pages")))).toHaveLength(2);
  });
  it("cannot break the file, whatever is typed", () => {
    let seed = 7; const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    const bits = ["{", "}", "\\", '"', "%", "&", "$", "\n", " and ", "é", "--", ",", "@", "a", " ", "{AI}", "\\alpha", "$x$"];
    let s = BIB;
    for (let i = 0; i < 4000; i++) {
      const f = ["title", "author", "journal", "pages", "note", "doi"][rnd(6)], t = get(s, "a1", f), a = rnd(t.length + 1), b = Math.min(t.length, a + rnd(4));
      s = set(s, "a1", f, t.slice(0, a) + bits[rnd(bits.length)] + t.slice(b));
      const all = readBib(s);
      expect(all.map((e) => e.key)).toEqual(["a1", "b2"]);
      expect(all[1].fields.title).toBe("Other");
      if (s.length > 2500) s = BIB;
    }
  });
  it("keeps the words typed", () => {
    for (const t of ["50% & more_less #1", "a {b} c", "Müller"]) expect(decode(retype("", t, "text", "{")!, "text").text.replace(/[{}]/g, "")).toBe(t.replace(/[{}]/g, ""));
    expect(balanced("a\\")).toBe(false);
  });
});

describe("comparing with Crossref", () => {
  const work = readWork({ DOI: "10.1016/0005-1098(83)90046-8", type: "journal-article", title: ["Ironies of automation"], author: [{ given: "Lisanne", family: "Bainbridge" }], issued: { "date-parts": [[1983, 11]] }, "container-title": ["Automatica"], volume: "19", issue: "6", page: "775-779" });
  const entry = (x: string) => readBib(`@article{k, ${x}}`)[0];
  const good = "author={Bainbridge, L.}, title={Ironies of {Automation}}, journal={Automatica}, year={1983}, volume={19}, number={6}, pages={775--779}";
  it("accepts a matching entry", () => expect(compare(entry(good), work)).toEqual({ state: "checked", differs: [], adds: [] }));
  it("lists what differs and what is missing", () => {
    const r = compare(entry(good.replace("{19}", "{18}").replace(", pages={775--779}", "")), work);
    expect(r).toMatchObject({ differs: [{ field: "volume", theirs: "19" }], adds: [{ field: "pages", theirs: "775–779" }] });
  });
  it("does not mind harmless differences", () => {
    const ok = (x: string, m: object) => expect(compare(entry(x), readWork({ type: "journal-article", title: ["Trust in automation"], issued: { "date-parts": [[2004]] }, ...m }))).toEqual({ state: "checked", differs: [], adds: [] });
    const base = "title={Trust in Automation}, year={2004}, ";
    ok(`${base} author={Arthur, Winfred and Lifshitz, Hila and {\\c{C}}avu{\\c{s}}o{\\u{g}}lu, M. Cenk}`, { author: [{ family: "Arthur Jr.", given: "W" }, { family: "Lifshitz-Assaf", given: "H" }, { family: "Çavuşoğlu", given: "M" }] });
    ok(`${base} author={{National Academies of Sciences, Engineering, and Medicine}}`, { author: [{ name: "Some Board" }, { name: "National Academies of Sciences, Engineering, and Medicine" }] });
    ok(`${base} author={Lee, J.}, journal={Human Factors}, pages={50--80}`, { author: [{ family: "Lee" }], "container-title": ["Human Factors: The Journal of the Society"], page: "50" });
  });
  it("notices a wrong first name, but not a short one", () => {
    const w = readWork({ type: "journal-article", title: ["X"], issued: { "date-parts": [[2004]] }, author: [{ family: "Randazzo", given: "Steven" }] }), at = (n: string) => (compare(entry(`title={X}, year={2004}, author={Randazzo, ${n}}`), w) as { differs: object[] }).differs.length;
    expect([at("Samuel"), at("S."), at("Steven A."), at("Steve")]).toEqual([1, 0, 0, 0]);
  });
  it("notices a DOI for something else", () => expect(compare(entry(good.replace("Ironies of {Automation}", "Mental models in teams")), work).state).toBe("wrong"));
  it("only suggests the same work", () => {
    expect(pick("Ironies of Automation", "Bainbridge", 1983, [work])).toBe(work);
    expect(pick("Ironies of Automation", "Smith", 1983, [work])).toBeNull();
    expect(pick("Ironies of Autonomy", "Bainbridge", 1983, [work])).toBeNull();
    expect(pick("Ironies of Automation", "Bainbridge", 1990, [work])).toBeNull();
  });
  it("reads a DOI however it is written", () => { for (const d of ["10.1/a", "https://doi.org/10.1/a", "doi: 10.1/a", "http://dx.doi.org/10.1/a"]) expect(cleanDoi(d)).toBe("10.1/a"); });
});
it("keeps saying a DOI is wrong when no better one turns up", async () => {
  const { check, resultFor, search } = await import("../src/crossref");
  const real = globalThis.fetch, e = readBib("@article{k, title={Simulating teams of agents}, author={A, B}, year={2025}, doi={10.9/wrong}}")[0];
  globalThis.fetch = (async (u: string) => new Response(JSON.stringify({ message: String(u).includes("rows=") ? { items: [] } : { DOI: "10.9/wrong", title: ["Growing tomatoes indoors"] } }))) as typeof fetch;
  try { await check(e); expect(resultFor(e)).toMatchObject({ state: "wrong" }); await search(e); expect(resultFor(e)).toMatchObject({ state: "wrong", tried: true }); } finally { globalThis.fetch = real; }
});

it("a curly apostrophe is written the LaTeX way", () => {
  expect(retype("O'Neill, Thomas", "O’Neill, Thomas", "names", "{")).toBe("O'Neill, Thomas");
  expect(encode("Children’s learning", "text", "{")).toBe("Children's learning");
});
