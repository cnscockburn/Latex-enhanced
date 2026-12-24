/** What the editor knows about a paper's versions, and the words for it. */
import { compare } from "./diff";
export type How = "A" | "M" | "D" | "U";
export interface Changed { path: string; how: How }
export interface Status { branch: string | null; /** No versions yet. */ first: boolean; upstream: string | null; remote: string | null; ahead: number; behind: number; files: Changed[]; name: string | null; email: string | null; busy: boolean; repo: string }
export interface Version { id: string; who: string; email: string; when: number; title: string; more: string; sent: boolean; /** For one file's history: the versions of it that came just before. */ before: string[] }
export interface Git {
  /** Null if the folder isn't in a repository. */
  status(): Promise<Status | null>;
  log(): Promise<Version[]>;
  /** The files one version changed. */
  version(id: string): Promise<Changed[]>;
  /** The versions that changed one file. */
  past(path: string): Promise<Version[]>;
  /** The files that differ between two versions. */
  between(from: string, to: string): Promise<Changed[]>;
  milestones(): Promise<Milestone[]>;
  mark(id: string, name: string): Promise<void>;
  /** Takes a milestone's name away. The version stays. */
  unmark(key: string): Promise<void>;
  blob(rev: string, path: string): Promise<Uint8Array | null>;
  commit(paths: string[], message: string): Promise<void>;
  init(): Promise<void>;
  identity(name: string, email: string): Promise<void>;
  setRemote(url: string): Promise<void>;
  /** `alone` is for looking without being asked to: it never opens a sign-in window. */
  fetch(alone?: boolean): Promise<void>;
  /** Null if everything fitted. Otherwise nothing was brought in, and this is what both sides changed. */
  merge(): Promise<Clash | null>;
  join(c: Clash, choices: Choice[]): Promise<void>;
  push(): Promise<void>;
  /** Asks the person, in a window of the app's own, whether this folder may run programs. */
  trust(): Promise<boolean>;
}
/** What a command answers when the folder could run code and hasn't been trusted. */
export const needsTrust = (e: unknown) => /NEEDS_TRUST/.test(String((e as Error)?.message ?? e));
/** When something happened, as you would say it. */
export function ago(then: number, now = Date.now() / 1000): string {
  const s = Math.max(0, now - then), d = new Date(then * 1000), t = new Date(now * 1000), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), days = Math.round((day(t) - day(d)) / 864e5);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (s < 90) return "Just now";
  if (s < 3600) return `${Math.round(s / 60)} minutes ago`;
  if (!days) return `Today at ${time}`;
  if (days === 1) return `Yesterday at ${time}`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(d.getFullYear() === t.getFullYear() ? {} : { year: "numeric" }) });
}
/** The same, inside a sentence. Months keep their capital. */
export const since = (then: number, now?: number) => ago(then, now).replace(/^(Just|Today|Yesterday)/, (w) => w.toLowerCase());
/** What git said, for someone who doesn't want to know how git works. */
export function plainly(e: unknown): string {
  const t = String((e as Error)?.message ?? e).trim();
  if (needsTrust(e)) return "This folder’s git settings can run programs on your computer, so nothing has been read yet. Trust it only if you know who set it up.";
  if (/already exists/i.test(t) && /tag|milestone/i.test(t)) return "That milestone name is already taken. Get changes to see it, then choose another name.";
  if (/would be overwritten by merge|local changes|index contains uncommitted/i.test(t)) return "Someone else changed a file that you have changed too. Save a version first, then get changes again.";
  if (/rejected|non-fast-forward|fetch first/i.test(t)) return "Someone else has sent changes since you last got them. Get changes first, then send yours.";
  if (/could not resolve host|unable to access|timed out|connection/i.test(t) && !/403|404/.test(t)) return "The repository couldn’t be reached. Check your connection.";
  if (/authentication failed|could not read (username|password)|permission denied|403|terminal prompts disabled/i.test(t)) return "The repository didn’t accept your sign-in.";
  if (/repository.*not found|404/i.test(t)) return "There’s no repository at that address, or your account can’t see it.";
  if (/index\.lock/i.test(t)) return "Git is busy in another program. Try again in a moment.";
  if (/gpg|signing failed/i.test(t)) return "The version couldn’t be signed. Check your git signing key.";
  if (/unrelated histories/i.test(t)) return "That repository holds a different project, so the two can’t be merged here.";
  return t.replace(/^(fatal|error):\s*/i, "").split("\n")[0] || "Git couldn’t do that.";
}
/** A named version, such as "Submitted to journal". */
export interface Milestone { id: string; key: string; name: string; when: number; /** Others can see it, so it can no longer be taken away. */ sent: boolean }
/** What happened when others' changes met yours. Until `join`, nothing has been brought in. */
export interface Clash { base: string | null; ours: string; theirs: string; who: string; when: number; files: { path: string; ours: boolean; theirs: boolean }[]; outside: string[] }
/** For each file that clashed: your own text for it, or one side as it is. */
export interface Choice { path: string; text: string | null; theirs: boolean }

const title = (t: string) => t.replace(/\\[a-zA-Z]+\*?\s*|[{}$~\\]/g, " ").replace(/\s+/g, " ").trim();
const HEAD = /^[^%\n]*\\(?:sub)*(?:section|chapter)\*?(?:\[[^\]]*\])?\{((?:[^{}]|\{[^{}]*\})*)\}/gm;
/** The heading a place in a file comes under. */
export const under = (text: string, at: number) => [...text.slice(0, at + 1).matchAll(new RegExp(HEAD, "gm"))].at(-1)?.[1];
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
/** A first go at saying what changed, from the sections it is in. */
export function suggest(files: { path: string; how: How; from: string; to: string }[], first = false): string {
  if (first) return "First version";
  const edited = new Set<string>(), added = new Set<string>(), gone = new Set<string>(), refs = { A: 0, M: 0, D: 0 }, pics = { A: 0, M: 0, D: 0 }, other: string[] = [];
  const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  for (const f of files) {
    if (/\.(pdf|png|jpe?g|svg|eps)$/i.test(f.path)) { pics[f.how === "U" ? "M" : f.how]++; continue; }
    if (/\.bib$/i.test(f.path)) {
      const read = (t: string) => new Map([...t.matchAll(/^[ \t]*@(?!comment|string|preamble)\w+\s*[{(]\s*([^,\s]+)\s*,([\s\S]*?)(?=^[ \t]*@|(?![\s\S]))/gim)].map((m) => [m[1], m[2].trim()])), a = read(f.from), b = read(f.to);
      for (const [k, t] of b) if (!a.has(k)) refs.A++; else if (a.get(k) !== t) refs.M++;
      for (const k of a.keys()) if (!b.has(k)) refs.D++;
      continue;
    }
    const file = f.path.split("/").pop()!;
    if (!/\.tex$/i.test(f.path)) { other.push(file); continue; }
    const heads = (t: string) => new Set([...t.matchAll(HEAD)].map((m) => title(m[1]))), was = heads(f.from), now = heads(f.to), fresh = [...now].filter((h) => !was.has(h)), lost = [...was].filter((h) => !now.has(h));
    if (!f.to) { for (const h of lost.length ? lost : [file]) gone.add(h); continue; }
    if (!f.from) { for (const h of fresh.length ? fresh.slice(0, 1) : [file]) added.add(h); continue; }
    // As many gained as lost is more likely new names for the same sections.
    if (fresh.length > lost.length) for (const h of fresh) added.add(h);
    if (lost.length > fresh.length) for (const h of lost) gone.add(h);
    for (const p of compare(f.from, f.to)) {
      const h = under(f.to, p.at + p.pieces.filter((x) => x.s >= 0).map((x) => x.t).join("").trimEnd().length), before = f.to.slice(0, p.at);
      if (h) { if (!added.has(title(h))) edited.add(title(h)); }
      else edited.add(before.lastIndexOf("\\begin{abstract}") > before.lastIndexOf("\\end{abstract}") || /\\begin\{abstract\}/.test(p.pieces.map((x) => x.t).join("")) ? "the abstract" : !/\\begin\{document\}/.test(before) && /\\documentclass/.test(f.to) ? "the document setup" : /\\documentclass/.test(f.to) ? "the opening" : file);
    }
  }
  // A section taken out of one file and put in another has only moved.
  for (const h of [...added]) if (gone.delete(h)) { added.delete(h); edited.add(h); }
  const list = (s: Set<string>) => (s.size > 3 ? many(s.size, "section") : and([...s])), said: string[] = [];
  if (added.size) said.push(`add ${list(added)}`);
  if (edited.size) said.push(`edit ${list(edited)}`);
  if (gone.size) said.push(`remove ${list(gone)}`);
  for (const [n, one] of [[refs, "reference"], [pics, "picture"]] as const) for (const [k, verb] of [["A", "add"], ["M", "update"], ["D", "remove"]] as const) if (n[k]) said.push(`${verb} ${many(n[k], one)}`);
  if (other.length) said.push(`update ${and(other.slice(0, 3))}`);
  const t = said.slice(0, 3).join(", ");
  return t && t[0].toUpperCase() + t.slice(1);
}
