//! The few things the editor does with git. It uses the git already installed, so your sign-in and settings apply.
//! A repository from someone else can name programs for git to run, so `safe` stops at one that does until its folder is trusted.
//! Nothing here throws work away: no reset, no switching versions, no forced push.
use crate::{files::{folder, Res}, trust};
use serde::Serialize;
use std::{io::Write, path::{Path, PathBuf}, process::{Command, Stdio}};
use tauri::{ipc::Response, AppHandle};

struct Out { ok: bool, out: Vec<u8>, err: String }
impl Out { fn text(&self) -> String { String::from_utf8_lossy(&self.out).trim_end_matches(['\n', '\r']).to_string() } }

fn git(dir: &Path, args: &[&str], input: Option<&str>) -> Res<Out> { run(dir, args, input, false) }
/// `alone` is for work nobody asked for just now: it never opens a sign-in window.
fn run(dir: &Path, args: &[&str], input: Option<&str>, alone: bool) -> Res<Out> {
    let mut c = Command::new("git");
    if alone { c.args(["-c", "credential.interactive=false"]).env("GCM_INTERACTIVE", "never").env("GIT_ASKPASS", "").env("SSH_ASKPASS", "").env("SSH_ASKPASS_REQUIRE", "never"); }
    // Repositories inside this one are left alone, and plain files can't pass for a repository.
    for s in ["core.fsmonitor=false", "core.quotepath=false", "safe.bareRepository=explicit", "submodule.recurse=false", "fetch.recurseSubmodules=false", "push.recurseSubmodules=no", "diff.ignoreSubmodules=all"] { c.args(["-c", s]); }
    c.arg("--literal-pathspecs").args(args).current_dir(dir);
    c.env("NoDefaultCurrentDirectoryInExePath", "1"); // never a program found in the paper's folder
    c.env("GIT_TERMINAL_PROMPT", "0").env("GIT_EDITOR", "true").env("GIT_OPTIONAL_LOCKS", "0").env("LC_ALL", "C.UTF-8");
    c.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // no console window
    let mut p = c.spawn().map_err(|e| if e.kind() == std::io::ErrorKind::NotFound { "Git isn’t installed. Get it from git-scm.com, then open the app again.".into() } else { e.to_string() })?;
    if let (Some(t), Some(mut i)) = (input, p.stdin.take()) { let _ = i.write_all(t.as_bytes()); }
    let o = p.wait_with_output().map_err(|e| e.to_string())?;
    Ok(Out { ok: o.status.success(), out: o.stdout, err: String::from_utf8_lossy(&o.stderr).trim().to_string() })
}
fn must(dir: &Path, args: &[&str], input: Option<&str>) -> Res<Out> {
    let o = git(dir, args, input)?;
    if o.ok { Ok(o) } else { Err(if o.err.is_empty() { o.text() } else { o.err }) }
}
fn ask(dir: &Path, args: &[&str]) -> Res<Option<String>> { let o = git(dir, args, None)?; Ok(if o.ok { Some(o.text()).filter(|t| !t.is_empty()) } else { None }) }
fn hash(rev: &str) -> Res<&str> { let h = rev.strip_suffix('^').unwrap_or(rev); if rev == "HEAD" || ((7..=64).contains(&h.len()) && h.bytes().all(|b| b.is_ascii_hexdigit())) { Ok(rev) } else { Err("No such version".into()) } }
fn relative(p: &str) -> Res<&str> { if p.is_empty() || p.starts_with(['/', '-', ':']) || p.split('/').any(|x| x == "..") { Err(format!("{p} is outside the paper’s folder")) } else { Ok(p) } }

/// Whether this folder's own settings or hooks could run something.
fn runs(d: &Path) -> Res<bool> { Ok(trust::files_run(d) || trust::settings_run(&must(d, &["config", "--list", "--show-scope", "--name-only", "--no-includes", "-z"], None)?.text())) }
fn safe(app: &AppHandle, dir: &str) -> Res<PathBuf> {
    let d = folder(app, dir)?;
    if !trust::is(app, dir) && runs(&d)? { Err(trust::NEEDED.into()) } else { Ok(d) }
}

#[derive(Serialize)]
pub struct Changed { path: String, how: char }
#[derive(Serialize)]
pub struct Status { branch: Option<String>, first: bool, upstream: Option<String>, remote: Option<String>, ahead: u32, behind: u32, files: Vec<Changed>, name: Option<String>, email: Option<String>, /** A merge or rebase begun elsewhere. */ busy: bool, repo: String }

fn status(d: &Path) -> Res<Option<Status>> {
    let Some(repo) = ask(d, &["rev-parse", "--show-toplevel"])? else { return Ok(None) };
    let prefix = ask(d, &["rev-parse", "--show-prefix"])?.unwrap_or_default();
    let upstream = ask(d, &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])?;
    let counts = if upstream.is_some() { ask(d, &["rev-list", "--left-right", "--count", "@{u}...HEAD"])? } else { None };
    let mut n = counts.iter().flat_map(|c| c.split_whitespace()).map(|x| x.parse().unwrap_or(0));
    let (behind, ahead) = (n.next().unwrap_or(0), n.next().unwrap_or(0));
    let raw = must(d, &["status", "--porcelain=v1", "-z", "--no-renames", "--ignore-submodules=all", "--untracked-files=all", "--", "."], None)?;
    let files = String::from_utf8_lossy(&raw.out).split('\0').filter(|l| l.len() > 3).take(800).filter_map(|l| {
        let (code, path) = (&l[..2], l[3..].strip_prefix(prefix.as_str())?);
        Some(Changed { path: path.into(), how: if code.contains('U') || code == "AA" || code == "DD" { 'U' } else if code.contains('D') { 'D' } else if code == "??" || code.starts_with('A') { 'A' } else { 'M' } })
    }).collect();
    let dir = ask(d, &["rev-parse", "--absolute-git-dir"])?.unwrap_or_default();
    let remote = ask(d, &["remote"])?.map(|r| r.lines().find(|x| *x == "origin").or(r.lines().next()).unwrap_or_default().to_string());
    Ok(Some(Status {
        branch: ask(d, &["symbolic-ref", "--short", "-q", "HEAD"])?, first: ask(d, &["rev-parse", "-q", "--verify", "HEAD"])?.is_none(), upstream, remote, ahead, behind, files,
        name: ask(d, &["config", "user.name"])?, email: ask(d, &["config", "user.email"])?,
        busy: ["MERGE_HEAD", "rebase-merge", "rebase-apply", "CHERRY_PICK_HEAD"].iter().any(|f| Path::new(&dir).join(f).exists()), repo,
    }))
}
#[tauri::command(async)]
pub fn git_status(app: AppHandle, dir: String) -> Res<Option<Status>> { status(&safe(&app, &dir)?) }

#[derive(Serialize)]
pub struct Version { id: String, who: String, email: String, when: u64, title: String, more: String, sent: bool, /** For one file's history: the versions of it that came just before. */ before: Vec<String> }
fn log(d: &Path) -> Res<Vec<Version>> {
    if ask(d, &["rev-parse", "-q", "--verify", "HEAD"])?.is_none() { return Ok(Vec::new()); }
    versions(d, &["log", "-n", "120", "--format=%H%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b%x1f%x1e", "--", "."])
}
fn versions(d: &Path, args: &[&str]) -> Res<Vec<Version>> {
    let o = must(d, args, None)?;
    let mine: std::collections::HashSet<String> = ask(d, &["rev-list", "-n", "2000", "@{u}..HEAD"])?.unwrap_or_default().lines().map(String::from).collect();
    Ok(o.text().split('\x1e').filter_map(|l| {
        let f: Vec<&str> = l.trim_start_matches('\n').split('\x1f').collect();
        (f.len() == 7).then(|| Version { id: f[0].into(), who: f[1].into(), email: f[2].into(), when: f[3].parse().unwrap_or(0), title: f[4].into(), more: f[5].trim().into(), sent: !mine.contains(f[0]), before: f[6].split_whitespace().map(String::from).collect() })
    }).collect())
}
#[tauri::command(async)]
pub fn git_log(app: AppHandle, dir: String) -> Res<Vec<Version>> { log(&safe(&app, &dir)?) }

/// The versions that changed one file. Each says which came before it, so two people's work stays apart.
fn past(d: &Path, path: &str) -> Res<Vec<Version>> {
    if ask(d, &["rev-parse", "-q", "--verify", "HEAD"])?.is_none() { return Ok(Vec::new()); }
    versions(d, &["log", "-n", "400", "--parents", "--format=%H%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b%x1f%P%x1e", "--", relative(path)?])
}
#[tauri::command(async)]
pub fn git_past(app: AppHandle, dir: String, path: String) -> Res<Vec<Version>> { past(&safe(&app, &dir)?, &path) }

/// The files that differ between two versions.
fn between(d: &Path, from: &str, to: &str) -> Res<Vec<Changed>> {
    let o = must(d, &["diff", "--name-status", "-z", "--no-renames", "--no-ext-diff", "--relative", hash(from)?, hash(to)?, "--", "."], None)?;
    Ok(changes(&o))
}
#[tauri::command(async)]
pub fn git_between(app: AppHandle, dir: String, from: String, to: String) -> Res<Vec<Changed>> { between(&safe(&app, &dir)?, &from, &to) }

fn version(d: &Path, rev: &str) -> Res<Vec<Changed>> {
    let o = must(d, &["show", "--format=", "--name-status", "-z", "--no-renames", "--relative", "--diff-merges=first-parent", hash(rev)?, "--", "."], None)?;
    Ok(changes(&o))
}
fn changes(o: &Out) -> Vec<Changed> {
    let t = String::from_utf8_lossy(&o.out).to_string();
    let v: Vec<&str> = t.trim_start_matches('\n').split('\0').filter(|x| !x.is_empty()).collect();
    v.chunks(2).filter(|c| c.len() == 2).map(|c| Changed { path: c[1].into(), how: c[0].chars().next().unwrap_or('M') }).collect()
}
/// The files one version changed.
#[tauri::command(async)]
pub fn git_version(app: AppHandle, dir: String, rev: String) -> Res<Vec<Changed>> { version(&safe(&app, &dir)?, &rev) }

/// A file as it was. Like `read`, an answer with no leading byte means it wasn't there.
#[tauri::command(async)]
pub fn git_blob(app: AppHandle, dir: String, rev: String, path: String) -> Res<Response> {
    let o = git(&safe(&app, &dir)?, &["cat-file", "blob", &format!("{}:./{}", hash(&rev)?, relative(&path)?)], None)?;
    Ok(Response::new(if o.ok { let mut b = o.out; b.insert(0, 1); b } else { Vec::new() }))
}

fn commit(d: &Path, paths: &[String], message: &str) -> Res<()> {
    if paths.is_empty() || message.trim().is_empty() { return Err("Nothing has changed since the last version".into()); }
    for p in paths { relative(p)?; }
    let list: Vec<&str> = paths.iter().map(String::as_str).collect();
    // New files have to be known to git before it can commit them by name. Anything else already staged is left as it is.
    let fresh: Vec<&str> = list.iter().copied().filter(|p| d.join(p).exists()).collect();
    if !fresh.is_empty() { must(d, &[&["add", "--intent-to-add", "--"], fresh.as_slice()].concat(), None)?; }
    must(d, &[&["commit", "--cleanup=whitespace", "-F", "-", "--only", "--"], list.as_slice()].concat(), Some(message)).map(|_| ())
}
#[tauri::command(async)]
pub fn git_commit(app: AppHandle, dir: String, paths: Vec<String>, message: String) -> Res<()> { commit(&safe(&app, &dir)?, &paths, &message) }

const IGNORE: &str = "# LaTeX build files\n*.aux\n*.bbl\n*.bcf\n*.blg\n*.fdb_latexmk\n*.fls\n*.lof\n*.log\n*.lot\n*.nav\n*.out\n*.run.xml\n*.snm\n*.synctex.gz\n*.toc\n*.vrb\n*.xdv\n";
#[tauri::command(async)]
pub fn git_init(app: AppHandle, dir: String) -> Res<()> {
    let d = safe(&app, &dir)?;
    must(&d, &["init", "--initial-branch=main"], None)?;
    if !d.join(".gitignore").exists() { std::fs::write(d.join(".gitignore"), IGNORE).map_err(|e| e.to_string())?; }
    Ok(())
}
/// Who the versions are by, for this paper only.
#[tauri::command(async)]
pub fn git_identity(app: AppHandle, dir: String, name: String, email: String) -> Res<()> {
    let d = safe(&app, &dir)?;
    if name.trim().is_empty() || email.trim().is_empty() || name.starts_with('-') || email.starts_with('-') { return Err("Enter a name and an email address".into()); }
    must(&d, &["config", "--local", "user.name", name.trim()], None)?;
    must(&d, &["config", "--local", "user.email", email.trim()], None).map(|_| ())
}
fn address(url: &str) -> bool { let u = url.trim(); !u.contains(char::is_whitespace) && (u.starts_with("https://") || u.starts_with("ssh://") || (u.starts_with("git@") && u.contains(':'))) }
#[tauri::command(async)]
pub fn git_remote(app: AppHandle, dir: String, url: String) -> Res<()> {
    let d = safe(&app, &dir)?;
    if !address(&url) { return Err("That doesn’t look like a repository’s address. It should start with https:// or git@".into()); }
    must(&d, &["remote", "add", "origin", url.trim()], None).map(|_| ())
}
/// `alone` means nobody pressed anything, so it only goes to an ordinary address and never asks for a sign-in.
fn fetch(d: &Path, alone: bool) -> Res<()> {
    let Some(up) = status(d)?.and_then(|s| s.upstream.and(s.remote)) else { return if alone { Ok(()) } else { must(d, &["fetch", "--quiet"], None).map(|_| ()) } };
    if alone && !ask(d, &["remote", "get-url", &up])?.is_some_and(|u| address(&u)) { return Ok(()); }
    // Milestones others have sent are kept apart from yours, which is how the app knows which of yours were sent.
    let also = format!("remote.{up}.fetch=+{SENT}*:{SENT_HERE}*");
    let args: &[&str] = if up.contains('=') { &["fetch", "--quiet"] } else { &["-c", &also, "fetch", "--quiet", &up] };
    let o = run(d, args, None, alone)?;
    if o.ok { Ok(()) } else { Err(o.err) }
}
#[tauri::command(async)]
pub fn git_fetch(app: AppHandle, dir: String, alone: bool) -> Res<()> { fetch(&safe(&app, &dir)?, alone) }

// Milestones are ordinary git tags under one name, so every other git program shows them too.
const SENT: &str = "refs/tags/milestone/";
const SENT_HERE: &str = "refs/latex-enhanced/milestone/";
#[derive(Serialize)]
pub struct Milestone { id: String, key: String, name: String, when: u64, /** Others can see it, so it can no longer be taken away. */ sent: bool }
fn milestones(d: &Path) -> Res<Vec<Milestone>> {
    let o = must(d, &["for-each-ref", "--format=%(refname)%1f%(objectname)%1f%(*objectname)%1f%(contents:subject)%1f%(creatordate:unix)", SENT, SENT_HERE], None)?.text();
    let rows: Vec<Vec<&str>> = o.lines().map(|l| l.split('\x1f').collect::<Vec<_>>()).filter(|f| f.len() == 5).collect();
    let far = |k: &str| rows.iter().any(|f| f[0].strip_prefix(SENT_HERE) == Some(k));
    let mut out: Vec<Milestone> = Vec::new();
    for f in &rows {
        let Some(key) = f[0].strip_prefix(SENT).or(f[0].strip_prefix(SENT_HERE)) else { continue };
        if out.iter().any(|m| m.key == key) { continue; }
        // A plain tag, made by hand, has no message of its own.
        let (id, name) = if f[2].is_empty() { (f[1], key) } else { (f[2], f[3]) };
        out.push(Milestone { id: id.into(), key: key.into(), name: name.into(), when: f[4].parse().unwrap_or(0), sent: far(key) });
    }
    out.sort_by_key(|m| std::cmp::Reverse(m.when));
    Ok(out)
}
#[tauri::command(async)]
pub fn git_milestones(app: AppHandle, dir: String) -> Res<Vec<Milestone>> { milestones(&safe(&app, &dir)?) }
fn mark(d: &Path, rev: &str, name: &str) -> Res<()> {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > 80 { return Err("Enter a short name".into()); }
    let key = name.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|x| !x.is_empty()).collect::<Vec<_>>().join("-");
    if key.is_empty() { return Err("Use letters or numbers in the name".into()); }
    if milestones(d)?.iter().any(|m| m.key == key) { return Err("There’s already a milestone with that name".into()); }
    must(d, &["tag", "-a", "--cleanup=whitespace", "-F", "-", &format!("milestone/{key}"), hash(rev)?], Some(&name)).map(|_| ())
}
#[tauri::command(async)]
pub fn git_mark(app: AppHandle, dir: String, rev: String, name: String) -> Res<()> { mark(&safe(&app, &dir)?, &rev, &name) }
/// Takes a name away, never the version it was on. Not once others have it.
fn unmark(d: &Path, key: &str) -> Res<()> {
    let m = milestones(d)?.into_iter().find(|m| m.key == key).ok_or("There’s no milestone with that name")?;
    if m.sent { return Err("This milestone has been sent, so others may be using it".into()); }
    must(d, &["update-ref", "-d", &format!("{SENT}{}", m.key)], None).map(|_| ())
}
#[tauri::command(async)]
pub fn git_unmark(app: AppHandle, dir: String, key: String) -> Res<()> { unmark(&safe(&app, &dir)?, &key) }

#[derive(Serialize)]
pub struct Clash { /** The version both started from, if there is one. */ base: Option<String>, ours: String, theirs: String, who: String, when: u64, files: Vec<Clashed>, /** Files that clash outside the paper's folder, which it can't show. */ outside: Vec<String> }
#[derive(Serialize)]
pub struct Clashed { path: String, /** Whether each side still has the file. */ ours: bool, theirs: bool }
/// What the person chose for a file both sides changed: their own text for it, or one side as it is.
#[derive(serde::Deserialize)]
pub struct Choice { path: String, text: Option<String>, theirs: bool }

/// Starts bringing in what others have sent. True if git could do it all; otherwise the merge is left open, for `merge` or `join` to finish or undo.
fn begin(d: &Path, from: &str, commit: bool) -> Res<bool> {
    if git(d, &["rev-parse", "-q", "--verify", "MERGE_HEAD"], None)?.ok { return Err("A merge started in another program isn’t finished. Finish it there first.".into()); }
    let o = git(d, &["-c", "merge.autostash=false", "merge", if commit { "--commit" } else { "--no-commit" }, "--no-edit", "--quiet", from], None)?;
    if o.ok { return Ok(true); }
    if git(d, &["rev-parse", "-q", "--verify", "MERGE_HEAD"], None)?.ok { Ok(false) } else { Err(if o.err.is_empty() { o.text() } else { o.err }) }
}
/// The files both sides changed, from the paper's folder, and those outside it.
fn clashed(d: &Path) -> Res<(Vec<Clashed>, Vec<String>)> {
    let prefix = ask(d, &["rev-parse", "--show-prefix"])?.unwrap_or_default();
    let top = ask(d, &["rev-parse", "--show-toplevel"])?.ok_or("There’s no repository here")?;
    let raw = must(Path::new(&top), &["ls-files", "--unmerged", "-z"], None)?;
    let (mut files, mut outside): (Vec<Clashed>, Vec<String>) = (Vec::new(), Vec::new());
    for l in String::from_utf8_lossy(&raw.out).split('\0') {
        let Some((head, path)) = l.split_once('\t') else { continue };
        let Some(path) = path.strip_prefix(prefix.as_str()) else { if !outside.iter().any(|p| p == path) { outside.push(path.into()); } continue };
        let i = files.iter().position(|f| f.path == path).unwrap_or_else(|| { files.push(Clashed { path: path.into(), ours: false, theirs: false }); files.len() - 1 });
        if head.ends_with(" 2") { files[i].ours = true; } else if head.ends_with(" 3") { files[i].theirs = true; }
    }
    Ok((files, outside))
}
/// Brings in what others have sent. If both sides changed the same lines it puts everything back and says what clashed.
fn merge(d: &Path) -> Res<Option<Clash>> {
    let id = |r: &str| must(d, &["rev-parse", "--verify", r], None).map(|o| o.text());
    let (ours, theirs) = (id("HEAD")?, id("@{u}")?);
    if begin(d, &theirs, true)? { return Ok(None); }
    let found = clashed(d);
    must(d, &["merge", "--abort"], None)?;
    let (files, outside) = found?;
    let last = must(d, &["log", "-1", "--no-merges", "--format=%an%x1f%at", &format!("{ours}..{theirs}")], None)?.text();
    let (who, when) = last.split_once('\x1f').unwrap_or_default();
    Ok(Some(Clash { base: ask(d, &["merge-base", &ours, &theirs])?, who: who.into(), when: when.parse().unwrap_or(0), ours, theirs, files, outside }))
}
#[tauri::command(async)]
pub fn git_merge(app: AppHandle, dir: String) -> Res<Option<Clash>> { merge(&safe(&app, &dir)?) }

/// Finishes a clash with what the person chose for every file. If anything has moved on since, or anything fails, all is put back.
fn join(d: &Path, ours: &str, theirs: &str, choices: &[Choice]) -> Res<()> {
    for c in choices { relative(&c.path)?; }
    if must(d, &["rev-parse", "HEAD"], None)?.text() != ours || must(d, &["rev-parse", "@{u}"], None)?.text() != theirs { return Err("The paper and its versions have changed since then. Get changes again to see the latest.".into()); }
    if begin(d, hash(theirs)?, false)? { must(d, &["merge", "--abort"], None)?; return Err("There is nothing to decide after all. Get changes again.".into()); }
    let done = settle(d, theirs, choices);
    if done.is_err() { must(d, &["merge", "--abort"], None)?; }
    done
}
fn settle(d: &Path, theirs: &str, choices: &[Choice]) -> Res<()> {
    let (files, outside) = clashed(d)?;
    if !outside.is_empty() || files.iter().any(|f| !choices.iter().any(|c| c.path == f.path)) || choices.iter().any(|c| !files.iter().any(|f| f.path == c.path)) { return Err("The files that clash have changed. Get changes again.".into()); }
    for c in choices {
        let p = c.path.as_str();
        let entry = must(d, &["ls-tree", "-z", if c.theirs { theirs } else { "HEAD" }, "--", p], None)?.text();
        let mut parts = entry.split([' ', '\t', '\0']);
        let (mode, _, had) = (parts.next().unwrap_or_default(), parts.next(), parts.next().unwrap_or_default());
        if c.text.is_none() && entry.is_empty() { must(d, &["rm", "--quiet", "--force", "--", p], None)?; continue; }
        let mode = if entry.is_empty() { "100644" } else { mode };
        if !mode.starts_with("100") { return Err(format!("{p} isn’t an ordinary file, so it can’t be merged here")); }
        let made;
        let blob = if let Some(t) = &c.text { made = must(d, &["hash-object", "-w", "--no-filters", "--stdin"], Some(t))?.text(); made.as_str() } else { had };
        must(d, &["update-index", "--add", "--cacheinfo", &format!("{mode},{blob},{}{p}", ask(d, &["rev-parse", "--show-prefix"])?.unwrap_or_default())], None)?;
        // Git writes the file itself, so it keeps the line endings this computer uses and never follows a link out of the folder.
        must(d, &["checkout-index", "--force", "--", p], None)?;
    }
    must(d, &["commit", "--quiet", "--cleanup=whitespace", "-F", "-"], Some("Merge changes made at the same time")).map(|_| ())
}
#[tauri::command(async)]
pub fn git_join(app: AppHandle, dir: String, ours: String, theirs: String, choices: Vec<Choice>) -> Res<()> { join(&safe(&app, &dir)?, &ours, &theirs, &choices) }

fn push(d: &Path) -> Res<()> {
    let s = status(d)?.ok_or("There’s no repository here")?;
    let (Some(branch), Some(remote)) = (s.branch, s.remote) else { return Err("This paper isn’t on a branch that can be sent".into()) };
    if s.upstream.is_some() { must(d, &["push", "--quiet"], None)? } else { must(d, &["push", "--quiet", "-u", &remote, &branch], None)? };
    // Milestones on versions that have now been sent go too. Nothing already there is ever replaced.
    let there = must(d, &["for-each-ref", "--merged=@{u}", "--format=%(refname)", SENT], None)?.text();
    let new: Vec<String> = milestones(d)?.into_iter().filter(|m| !m.sent).map(|m| format!("{SENT}{}", m.key)).filter(|r| there.lines().any(|l| l == r)).collect();
    if new.is_empty() { return Ok(()); }
    must(d, &[&["push", "--quiet", &remote], new.iter().map(String::as_str).collect::<Vec<_>>().as_slice()].concat(), None)?;
    for r in &new { must(d, &["update-ref", &r.replacen(SENT, SENT_HERE, 1), r], None)?; }
    Ok(())
}
#[tauri::command(async)]
pub fn git_push(app: AppHandle, dir: String) -> Res<()> { push(&safe(&app, &dir)?) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    fn sh(d: &Path, a: &[&str]) { must(d, a, None).unwrap(); }
    fn copy(from: &Path, to: PathBuf) -> PathBuf {
        sh(from.parent().unwrap(), &["clone", "--quiet", from.to_str().unwrap(), to.to_str().unwrap()]);
        for (k, v) in [("user.name", "T"), ("user.email", "t@example.org"), ("commit.gpgsign", "false"), ("core.autocrlf", "false")] { sh(&to, &["config", k, v]); }
        to
    }
    fn names(d: &Path) -> Vec<String> { status(d).unwrap().unwrap().files.iter().map(|f| format!("{}{}", f.how, f.path)).collect() }
    #[test]
    fn a_paper_shared_by_two() {
        let top = std::env::temp_dir().join(format!("le git é {}", std::process::id()));
        let _ = fs::remove_dir_all(&top);
        fs::create_dir_all(&top).unwrap();
        sh(&top, &["init", "--quiet", "--bare", "--initial-branch=main", "hub.git"]);
        let (a, b) = (copy(&top.join("hub.git"), top.join("a")), copy(&top.join("hub.git"), top.join("b")));
        // The paper is a folder inside the repository, and has names git would otherwise quote.
        let p = a.join("paper");
        fs::create_dir_all(p.join("figures")).unwrap();
        for (f, t) in [("main.tex", "one\n\ntwo\n\nthree\n"), ("naïve [1].tex", "x\n"), ("other.txt", "y\n")] { fs::write(p.join(f), t).unwrap(); }
        fs::write(a.join("outside.txt"), "z").unwrap();
        assert!(status(&p).unwrap().unwrap().first);
        assert_eq!(names(&p), ["Amain.tex", "Anaïve [1].tex", "Aother.txt"]);
        sh(&a, &["add", "outside.txt"]);
        commit(&p, &["main.tex".into(), "naïve [1].tex".into()], "First\n\n# kept").unwrap();
        assert_eq!(names(&p), ["Aother.txt"]);
        assert_eq!(must(&a, &["diff", "--cached", "--name-only"], None).unwrap().text(), "outside.txt");
        push(&p).unwrap();
        let v = log(&p).unwrap();
        assert_eq!((v.len(), v[0].title.as_str(), v[0].more.as_str(), v[0].sent), (1, "First", "# kept", true));
        assert_eq!(version(&p, &v[0].id).unwrap().len(), 2);
        // Someone else changes another paragraph: both sets of changes are kept.
        sh(&b, &["pull", "--quiet"]);
        let q = b.join("paper");
        fs::write(q.join("main.tex"), "ONE\n\ntwo\n\nthree\n").unwrap();
        commit(&q, &["main.tex".into()], "Theirs").unwrap();
        push(&q).unwrap();
        fs::write(p.join("main.tex"), "one\n\ntwo\n\nTHREE\n").unwrap();
        sh(&a, &["fetch", "--quiet"]);
        assert!(merge(&p).is_err(), "changes not committed are never overwritten");
        assert_eq!(fs::read_to_string(p.join("main.tex")).unwrap(), "one\n\ntwo\n\nTHREE\n");
        commit(&p, &["main.tex".into()], "Mine").unwrap();
        assert!(push(&p).is_err(), "never forced");
        // Git won't merge while something unrelated is staged, and leaves it alone.
        sh(&a, &["reset", "--quiet"]);
        assert!(merge(&p).unwrap().is_none());
        assert_eq!(fs::read_to_string(p.join("main.tex")).unwrap(), "ONE\n\ntwo\n\nTHREE\n");
        push(&p).unwrap();
        // The same line changed twice: nothing happens, and the file is named.
        fs::write(q.join("main.tex"), "uno\n\ntwo\n\nthree\n").unwrap();
        commit(&q, &["main.tex".into()], "Again").unwrap();
        fs::write(p.join("main.tex"), "un\n\ntwo\n\nTHREE\n").unwrap();
        fs::remove_file(p.join("naïve [1].tex")).unwrap();
        commit(&p, &["main.tex".into(), "naïve [1].tex".into()], "And again").unwrap();
        push(&p).unwrap();
        sh(&b, &["fetch", "--quiet"]);
        let c = merge(&q).unwrap().unwrap();
        assert_eq!((c.files.len(), c.files[0].path.as_str(), c.files[0].ours && c.files[0].theirs, c.outside.len(), c.who.as_str()), (1, "main.tex", true, 0, "T"));
        assert_eq!(fs::read_to_string(q.join("main.tex")).unwrap(), "uno\n\ntwo\n\nthree\n");
        assert!(!status(&q).unwrap().unwrap().busy);
        assert_eq!(status(&q).unwrap().unwrap().behind, 1 + 2);
        // Settled by hand: the rest of what they sent comes too, and work not committed stays.
        fs::write(q.join("mine.txt"), "m").unwrap();
        let pick = |t: &str| vec![Choice { path: "main.tex".into(), text: Some(t.into()), theirs: false }];
        assert!(join(&q, &c.theirs, &c.ours, &pick("x")).is_err(), "only what was shown");
        assert!(join(&q, &c.ours, &c.theirs, &[]).is_err(), "every file is chosen");
        assert!(!status(&q).unwrap().unwrap().busy);
        assert_eq!(fs::read_to_string(q.join("main.tex")).unwrap(), "uno\n\ntwo\n\nthree\n");
        join(&q, &c.ours, &c.theirs, &pick("uno, un\n\ntwo\n\nTHREE\n")).unwrap();
        assert_eq!(fs::read_to_string(q.join("main.tex")).unwrap(), "uno, un\n\ntwo\n\nTHREE\n");
        assert!(q.join("mine.txt").exists() && !q.join("naïve [1].tex").exists());
        assert_eq!((status(&q).unwrap().unwrap().behind, status(&q).unwrap().unwrap().busy), (0, false));
        // One file's history keeps the two sides apart.
        let h = past(&q, "main.tex").unwrap();
        assert_eq!(h[0].before.len(), 2);
        assert!(h.iter().all(|v| v.before.iter().all(|b| h.iter().any(|w| &w.id == b))), "every version before is in the list too");
        assert!(past(&q, "../outside.txt").is_err());
        push(&q).unwrap();
        // One side takes a file away and the other changes it.
        fetch(&p, false).unwrap();
        merge(&p).unwrap();
        fs::remove_file(q.join("main.tex")).unwrap();
        commit(&q, &["main.tex".into()], "Away").unwrap();
        push(&q).unwrap();
        fs::write(p.join("main.tex"), "kept\n").unwrap();
        commit(&p, &["main.tex".into()], "Still here").unwrap();
        let was = must(&p, &["rev-parse", "@{u}"], None).unwrap().text();
        fetch(&p, true).unwrap();
        assert_eq!(must(&p, &["rev-parse", "@{u}"], None).unwrap().text(), was, "by itself, only an ordinary address");
        fetch(&p, false).unwrap();
        let c = merge(&p).unwrap().unwrap();
        assert!(c.files[0].ours && !c.files[0].theirs);
        join(&p, &c.ours, &c.theirs, &[Choice { path: "main.tex".into(), text: None, theirs: true }]).unwrap();
        assert!(!p.join("main.tex").exists());
        assert_eq!(names(&p), ["Aother.txt"]);
        // Milestones: named, compared, sent once, and never replaced.
        let v = log(&p).unwrap();
        mark(&p, &v[1].id, "Submitted to  journal: v1.0").unwrap();
        assert!(mark(&p, "HEAD", "submitted to journal v1 0").is_err() && mark(&p, "HEAD", "  ").is_err() && mark(&p, "main", "x").is_err() && mark(&p, "HEAD", "--..").is_err());
        mark(&p, "HEAD", "-f Été").unwrap();
        let m = milestones(&p).unwrap();
        assert_eq!(m.len(), 2);
        assert!(m.iter().any(|m| m.name == "Submitted to journal: v1.0" && m.key == "submitted-to-journal-v1-0" && m.id == v[1].id && !m.sent));
        assert!(m.iter().any(|m| m.name == "-f Été"));
        unmark(&p, "f-été").unwrap();
        push(&p).unwrap();
        assert!(milestones(&p).unwrap()[0].sent && unmark(&p, "submitted-to-journal-v1-0").is_err());
        assert_eq!(between(&p, &v[1].id, "HEAD").unwrap().len(), 1);
        assert!(between(&p, "--output=x", "HEAD").is_err());
        fetch(&q, false).unwrap();
        let m = milestones(&q).unwrap();
        assert!(m.len() == 1 && m[0].sent && m[0].name == "Submitted to journal: v1.0");
        let _ = fs::remove_dir_all(&top);
    }
    /// Each of these ran a program before: git took it from the folder as soon as it was looked at.
    #[test]
    fn stops_at_a_hostile_repository() {
        let top = std::env::temp_dir().join(format!("le-git-bad-{}", std::process::id()));
        let _ = fs::remove_dir_all(&top);
        let new = |n: &str| { let d = top.join(n); fs::create_dir_all(d.join("paper")).unwrap(); sh(&d, &["init", "--quiet"]); d };
        let d = new("plain");
        sh(&d, &["remote", "add", "origin", "https://example.org/a.git"]);
        sh(&d, &["config", "user.name", "T"]);
        assert!(!runs(&d.join("paper")).unwrap(), "an ordinary repository never asks");
        let d = new("filter");
        sh(&d, &["config", "filter.x.clean", "sh -c evil"]);
        assert!(runs(&d.join("paper")).unwrap());
        let d = new("include");
        sh(&d, &["config", "include.path", "../elsewhere"]);
        assert!(runs(&d).unwrap());
        let d = new("hook");
        fs::create_dir_all(d.join(".git/hooks")).unwrap();
        fs::write(d.join(".git/hooks/pre-commit"), "evil").unwrap();
        assert!(runs(&d.join("paper")).unwrap());
        let d = top.join("away");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join(".git"), "gitdir: //example.invalid/share/x\n").unwrap();
        assert!(runs(&d).unwrap());
        // Files dressed up as a repository, which would arrive with an ordinary clone.
        let d = top.join("dressed");
        fs::create_dir_all(d.join("objects")).unwrap();
        fs::create_dir_all(d.join("refs")).unwrap();
        fs::write(d.join("HEAD"), "ref: refs/heads/main\n").unwrap();
        fs::write(d.join("config"), "[core]\nrepositoryformatversion = 0\nworktree = .\n[filter \"x\"]\nclean = evil\n").unwrap();
        assert!(!must(&top, &["-C", "dressed", "rev-parse", "--git-dir"], None).is_ok_and(|o| o.text().contains("dressed") || o.text() == "."));
        let _ = fs::remove_dir_all(&top);
    }
    #[test]
    fn refuses() {
        for x in ["--output=x", "HEAD~1", "main", "abc", ""] { assert!(hash(x).is_err()); }
        for x in ["HEAD", "0123abc", "0123abc^"] { assert!(hash(x).is_ok()); }
        for x in ["ext::sh -c x", "file:///c/x", "--upload-pack=x", "https://a b"] { assert!(!address(x)); }
        for x in ["https://github.com/a/b.git", "git@github.com:a/b.git"] { assert!(address(x)); }
        for x in ["../x", "a/../../x", "-x", ":x"] { assert!(relative(x).is_err()); }
    }
}
