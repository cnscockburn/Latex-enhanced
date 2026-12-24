/** The dictionaries, kept off the page's own thread. They come with the app: nothing you write is sent anywhere. */
import nspell from "nspell";
// Kept as files of their own: folded into the script, the app's security policy would refuse them.
import gbAff from "../node_modules/dictionary-en-gb/index.aff?url&no-inline";
import gbDic from "../node_modules/dictionary-en-gb/index.dic?url";
import usAff from "../node_modules/dictionary-en/index.aff?url&no-inline";
import usDic from "../node_modules/dictionary-en/index.dic?url";
import { leaning, Speller, type Book } from "./words";

export type Told = { id: number; british: boolean } & ({ check: string[] } | { suggest: string } | { fix: string } | { weigh: string[] });
const read = async (u: string) => (await fetch(u)).text();
const books = Promise.all([[gbAff, gbDic], [usAff, usDic]].map(async ([a, d]) => nspell(await read(a), await read(d)) as Book));
const both = books.then(([gb, us]) => ({ gb: new Speller(gb, us), us: new Speller(us, gb) }));
self.onmessage = async (e: MessageEvent<Told>) => {
  const m = e.data, { gb, us } = await both, s = m.british ? gb : us;
  self.postMessage({ id: m.id, say: "check" in m ? m.check.map((w) => s.check(w)) : "weigh" in m ? leaning(m.weigh, gb, us) : "fix" in m ? s.fix(m.fix) : s.suggest(m.suggest) });
};
