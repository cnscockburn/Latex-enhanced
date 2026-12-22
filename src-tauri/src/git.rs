//! The few things the editor does with git. It uses the git already installed, so your sign-in and settings apply.
//! A repository from someone else can name programs for git to run, so `safe` stops at one that does until its folder is trusted.
//! Nothing here throws work away: no reset, no checkout, no forced push.
use crate::{files::{folder, Res}, trust};
use serde::Serialize;
use std::{io::Write, path::{Path, PathBuf}, process::{Command, Stdio}};
use tauri::{ipc::Response, AppHandle};

struct Out { ok: bool, out: Vec<u8>, err: String }
impl Out { fn text(&self) -> String { String::from_utf8_lossy(&self.out).trim_end_matches(['\n', '\r']).to_string() } }

fn git(dir: &Path, args: &[&str], input: Option<&str>) -> Res<Out> {
    let mut c = Command::new("git");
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
pub struct Version { id: String, who: String, email: String, when: u64, title: String, more: String, sent: bool }
fn log(d: &Path) -> Res<Vec<Version>> {
    if ask(d, &["rev-parse", "-q", "--verify", "HEAD"])?.is_none() { return Ok(Vec::new()); }
    let o = must(d, &["log", "-n", "120", "--format=%H%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b%x1e", "--", "."], None)?;
    let mine: std::collections::HashSet<String> = ask(d, &["rev-list", "-n", "2000", "@{u}..HEAD"])?.unwrap_or_default().lines().map(String::from).collect();
    Ok(o.text().split('\x1e').filter_map(|l| {
        let f: Vec<&str> = l.trim_start_matches('\n').split('\x1f').collect();
        (f.len() == 6).then(|| Version { id: f[0].into(), who: f[1].into(), email: f[2].into(), when: f[3].parse().unwrap_or(0), title: f[4].into(), more: f[5].trim().into(), sent: !mine.contains(f[0]) })
    }).collect())
}
#[tauri::command(async)]
pub fn git_log(app: AppHandle, dir: String) -> Res<Vec<Version>> { log(&safe(&app, &dir)?) }

fn version(d: &Path, rev: &str) -> Res<Vec<Changed>> {
    let o = must(d, &["show", "--format=", "--name-status", "-z", "--no-renames", "--relative", "--diff-merges=first-parent", hash(rev)?, "--", "."], None)?;
    let t = String::from_utf8_lossy(&o.out).to_string();
    let v: Vec<&str> = t.trim_start_matches('\n').split('\0').filter(|x| !x.is_empty()).collect();
    Ok(v.chunks(2).filter(|c| c.len() == 2).map(|c| Changed { path: c[1].into(), how: c[0].chars().next().unwrap_or('M') }).collect())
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
    if paths.is_empty() || message.trim().is_empty() { return Err("Nothing to commit".into()); }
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
    if name.trim().is_empty() || email.trim().is_empty() || name.starts_with('-') || email.starts_with('-') { return Err("Both are needed".into()); }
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
#[tauri::command(async)]
pub fn git_fetch(app: AppHandle, dir: String) -> Res<()> { must(&safe(&app, &dir)?, &["fetch", "--quiet"], None).map(|_| ()) }

/// Brings in what others have sent. If both sides changed the same lines it puts everything back and names the files.
fn merge(d: &Path) -> Res<Vec<String>> {
    let was = git(d, &["rev-parse", "-q", "--verify", "MERGE_HEAD"], None)?.ok;
    if was { return Err("A merge begun elsewhere isn’t finished. Finish it there first.".into()); }
    let o = git(d, &["-c", "merge.autostash=false", "merge", "--no-edit", "--quiet", "@{u}"], None)?;
    if o.ok { return Ok(Vec::new()); }
    if !git(d, &["rev-parse", "-q", "--verify", "MERGE_HEAD"], None)?.ok { return Err(if o.err.is_empty() { o.text() } else { o.err }); }
    let c = must(d, &["diff", "--name-only", "--diff-filter=U", "-z"], None)?;
    must(d, &["merge", "--abort"], None)?;
    Ok(String::from_utf8_lossy(&c.out).split('\0').filter(|x| !x.is_empty()).map(String::from).collect())
}
#[tauri::command(async)]
pub fn git_merge(app: AppHandle, dir: String) -> Res<Vec<String>> { merge(&safe(&app, &dir)?) }

fn push(d: &Path) -> Res<()> {
    let s = status(d)?.ok_or("There’s no repository here")?;
    let (Some(branch), Some(remote)) = (s.branch, s.remote) else { return Err("This isn’t on a branch that can be pushed".into()) };
    if s.upstream.is_some() { must(d, &["push", "--quiet"], None) } else { must(d, &["push", "--quiet", "-u", &remote, &branch], None) }.map(|_| ())
}
#[tauri::command(async)]
pub fn git_push(app: AppHandle, dir: String) -> Res<()> { push(&safe(&app, &dir)?) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    fn run(d: &Path, a: &[&str]) { must(d, a, None).unwrap(); }
    fn copy(from: &Path, to: PathBuf) -> PathBuf {
        run(from.parent().unwrap(), &["clone", "--quiet", from.to_str().unwrap(), to.to_str().unwrap()]);
        for (k, v) in [("user.name", "T"), ("user.email", "t@example.org"), ("commit.gpgsign", "false"), ("core.autocrlf", "false")] { run(&to, &["config", k, v]); }
        to
    }
    fn names(d: &Path) -> Vec<String> { status(d).unwrap().unwrap().files.iter().map(|f| format!("{}{}", f.how, f.path)).collect() }
    #[test]
    fn a_paper_shared_by_two() {
        let top = std::env::temp_dir().join(format!("le git é {}", std::process::id()));
        let _ = fs::remove_dir_all(&top);
        fs::create_dir_all(&top).unwrap();
        run(&top, &["init", "--quiet", "--bare", "--initial-branch=main", "hub.git"]);
        let (a, b) = (copy(&top.join("hub.git"), top.join("a")), copy(&top.join("hub.git"), top.join("b")));
        // The paper is a folder inside the repository, and has names git would otherwise quote.
        let p = a.join("paper");
        fs::create_dir_all(p.join("figures")).unwrap();
        for (f, t) in [("main.tex", "one\n\ntwo\n\nthree\n"), ("naïve [1].tex", "x\n"), ("other.txt", "y\n")] { fs::write(p.join(f), t).unwrap(); }
        fs::write(a.join("outside.txt"), "z").unwrap();
        assert!(status(&p).unwrap().unwrap().first);
        assert_eq!(names(&p), ["Amain.tex", "Anaïve [1].tex", "Aother.txt"]);
        run(&a, &["add", "outside.txt"]);
        commit(&p, &["main.tex".into(), "naïve [1].tex".into()], "First\n\n# kept").unwrap();
        assert_eq!(names(&p), ["Aother.txt"]);
        assert_eq!(must(&a, &["diff", "--cached", "--name-only"], None).unwrap().text(), "outside.txt");
        push(&p).unwrap();
        let v = log(&p).unwrap();
        assert_eq!((v.len(), v[0].title.as_str(), v[0].more.as_str(), v[0].sent), (1, "First", "# kept", true));
        assert_eq!(version(&p, &v[0].id).unwrap().len(), 2);
        // Someone else changes another paragraph: both sets of changes are kept.
        run(&b, &["pull", "--quiet"]);
        let q = b.join("paper");
        fs::write(q.join("main.tex"), "ONE\n\ntwo\n\nthree\n").unwrap();
        commit(&q, &["main.tex".into()], "Theirs").unwrap();
        push(&q).unwrap();
        fs::write(p.join("main.tex"), "one\n\ntwo\n\nTHREE\n").unwrap();
        run(&a, &["fetch", "--quiet"]);
        assert!(merge(&p).is_err(), "changes not committed are never overwritten");
        assert_eq!(fs::read_to_string(p.join("main.tex")).unwrap(), "one\n\ntwo\n\nTHREE\n");
        commit(&p, &["main.tex".into()], "Mine").unwrap();
        assert!(push(&p).is_err(), "never forced");
        // Git won't merge while something unrelated is staged, and leaves it alone.
        run(&a, &["reset", "--quiet"]);
        assert!(merge(&p).unwrap().is_empty());
        assert_eq!(fs::read_to_string(p.join("main.tex")).unwrap(), "ONE\n\ntwo\n\nTHREE\n");
        push(&p).unwrap();
        // The same line changed twice: nothing happens, and the file is named.
        fs::write(q.join("main.tex"), "uno\n\ntwo\n\nthree\n").unwrap();
        commit(&q, &["main.tex".into()], "Again").unwrap();
        fs::write(p.join("main.tex"), "un\n\ntwo\n\nTHREE\n").unwrap();
        fs::remove_file(p.join("naïve [1].tex")).unwrap();
        commit(&p, &["main.tex".into(), "naïve [1].tex".into()], "And again").unwrap();
        push(&p).unwrap();
        run(&b, &["fetch", "--quiet"]);
        assert_eq!(merge(&q).unwrap(), ["paper/main.tex"]);
        assert_eq!(fs::read_to_string(q.join("main.tex")).unwrap(), "uno\n\ntwo\n\nthree\n");
        assert!(!status(&q).unwrap().unwrap().busy);
        assert_eq!(status(&q).unwrap().unwrap().behind, 1 + 2);
        let _ = fs::remove_dir_all(&top);
    }
    /// Each of these ran a program before: git took it from the folder as soon as it was looked at.
    #[test]
    fn stops_at_a_hostile_repository() {
        let top = std::env::temp_dir().join(format!("le-git-bad-{}", std::process::id()));
        let _ = fs::remove_dir_all(&top);
        let new = |n: &str| { let d = top.join(n); fs::create_dir_all(d.join("paper")).unwrap(); run(&d, &["init", "--quiet"]); d };
        let d = new("plain");
        run(&d, &["remote", "add", "origin", "https://example.org/a.git"]);
        run(&d, &["config", "user.name", "T"]);
        assert!(!runs(&d.join("paper")).unwrap(), "an ordinary repository never asks");
        let d = new("filter");
        run(&d, &["config", "filter.x.clean", "sh -c evil"]);
        assert!(runs(&d.join("paper")).unwrap());
        let d = new("include");
        run(&d, &["config", "include.path", "../elsewhere"]);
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
