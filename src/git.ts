/** What the editor knows about a paper's versions, and the words for it. */
export type How = "A" | "M" | "D" | "U";
export interface Changed { path: string; how: How }
export interface Status { branch: string | null; /** No versions yet. */ first: boolean; upstream: string | null; remote: string | null; ahead: number; behind: number; files: Changed[]; name: string | null; email: string | null; busy: boolean; repo: string }
export interface Version { id: string; who: string; email: string; when: number; title: string; more: string; sent: boolean }
export interface Git {
  /** Null if the folder isn't in a repository. */
  status(): Promise<Status | null>;
  log(): Promise<Version[]>;
  /** The files one version changed. */
  version(id: string): Promise<Changed[]>;
  blob(rev: string, path: string): Promise<Uint8Array | null>;
  commit(paths: string[], message: string): Promise<void>;
  init(): Promise<void>;
  identity(name: string, email: string): Promise<void>;
  setRemote(url: string): Promise<void>;
  fetch(): Promise<void>;
  /** Gives the files both sides changed in the same place. If there are any, nothing was brought in. */
  merge(): Promise<string[]>;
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
/** What git said, for someone who doesn't want to know how git works. */
export function plainly(e: unknown): string {
  const t = String((e as Error)?.message ?? e).trim();
  if (needsTrust(e)) return "This folder’s git settings can run programs on your computer, so nothing has been read yet. Trust it only if you know who set it up.";
  if (/would be overwritten by merge|local changes|index contains uncommitted/i.test(t)) return "Someone else changed a file that you have changed too. Commit your changes first, then pull.";
  if (/rejected|non-fast-forward|fetch first/i.test(t)) return "Someone has pushed since you last pulled. Pull first, then push.";
  if (/could not resolve host|unable to access|timed out|connection/i.test(t) && !/403|404/.test(t)) return "The repository couldn’t be reached. Check your connection.";
  if (/authentication failed|could not read (username|password)|permission denied|403|terminal prompts disabled/i.test(t)) return "The repository didn’t accept your sign-in.";
  if (/repository.*not found|404/i.test(t)) return "There’s no repository at that address, or your account can’t see it.";
  if (/index\.lock/i.test(t)) return "Git is busy in another program. Try again in a moment.";
  if (/gpg|signing failed/i.test(t)) return "The commit couldn’t be signed. Check your signing key.";
  if (/unrelated histories/i.test(t)) return "That repository already holds different work, so the two can’t be joined here.";
  return t.replace(/^(fatal|error):\s*/i, "").split("\n")[0] || "Git couldn’t do that.";
}
