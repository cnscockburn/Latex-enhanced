//! Reading and writing, only ever inside folders the person has chosen.
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::{ErrorKind, Write},
    path::{Component, Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub type Res<T> = Result<T, String>;
#[derive(Clone, Serialize, Deserialize)]
pub struct Recent { dir: String, root: String, when: u64 }
#[derive(Default)]
pub struct Known { folders: Mutex<HashSet<String>>, recent: Mutex<Vec<Recent>>, home: Mutex<Option<PathBuf>> }
#[derive(Serialize)]
pub struct Chosen { dir: String, root: String }

fn plain(p: &Path) -> String { p.to_string_lossy().trim_start_matches(r"\\?\").to_string() }
pub fn told(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::PermissionDenied => "Windows won’t allow it. The file may be read-only or open in another program".into(),
        ErrorKind::StorageFull => "the disk is full".into(),
        _ => e.to_string(),
    }
}
fn store(app: &AppHandle) -> Option<PathBuf> { app.path().app_config_dir().ok().map(|d| d.join("recent.json")) }
fn home_store(app: &AppHandle) -> Option<PathBuf> { app.path().app_config_dir().ok().map(|d| d.join("home.json")) }
pub fn load(app: &AppHandle) {
    let known = app.state::<Known>();
    let list: Vec<Recent> = store(app).and_then(|p| fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    known.folders.lock().unwrap().extend(list.iter().map(|r| r.dir.clone()));
    *known.recent.lock().unwrap() = list;
    *known.home.lock().unwrap() = home_store(app).and_then(|p| fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok());
}
fn allow(app: &AppHandle, dir: &Path) -> String {
    let d = plain(dir);
    app.state::<Known>().folders.lock().unwrap().insert(d.clone());
    d
}
/// The folder, if it is one the person has chosen.
pub fn folder(app: &AppHandle, dir: &str) -> Res<PathBuf> {
    if !app.state::<Known>().folders.lock().unwrap().contains(dir) { return Err("That folder hasn’t been opened".into()); }
    let d = PathBuf::from(dir);
    if d.is_dir() { Ok(d) } else { Err(format!("{dir} is no longer there")) }
}
/// Where a path inside a folder is on disk. Nothing outside the folder, and nothing of git's own.
pub fn inside(root: &Path, path: &str) -> Res<PathBuf> {
    let no = || format!("{path} is outside the paper’s folder");
    let rel = Path::new(path);
    if path.is_empty() || path.contains([':', '\0']) || !rel.components().all(|c| matches!(c, Component::Normal(_))) { return Err(no()); }
    let root = root.canonicalize().map_err(told)?;
    let full = root.join(rel);
    // Follow links as far as the path exists, so none can lead out of the folder.
    let mut there = full.as_path();
    let mut rest = Vec::new();
    while !there.exists() { rest.push(there.file_name().ok_or_else(no)?.to_owned()); there = there.parent().ok_or_else(no)?; }
    let mut real = there.canonicalize().map_err(told)?;
    if !real.starts_with(&root) { return Err(no()); }
    for r in rest.iter().rev() { real.push(r); }
    let hidden = real.strip_prefix(&root).map_err(|_| no())?.components().any(|c| c.as_os_str().to_string_lossy().trim_end_matches(['.', ' ']).eq_ignore_ascii_case(".git"));
    if hidden { Err(no()) } else { Ok(real) }
}
fn when(p: &Path) -> Option<u64> { fs::metadata(p).ok().filter(|m| m.is_file())?.modified().ok()?.duration_since(UNIX_EPOCH).ok().map(|d| d.as_millis() as u64) }
/// Writes beside the file and then swaps it in, so a crash never leaves half a paper.
pub fn put(to: &Path, bytes: &[u8]) -> Res<()> {
    let mut name = to.file_name().unwrap_or_default().to_owned();
    name.push(format!(".{}.tmp", std::process::id()));
    let temp = to.with_file_name(name);
    let done = fs::File::create(&temp).and_then(|mut f| { f.write_all(bytes)?; f.sync_all() }).and_then(|_| fs::rename(&temp, to));
    if done.is_err() { let _ = fs::remove_file(&temp); }
    done.map_err(told)
}

#[tauri::command(async)]
pub fn choose_folder(app: AppHandle, window: WebviewWindow) -> Option<String> {
    let p = app.dialog().file().set_parent(&window).set_title("Open a paper’s folder").blocking_pick_folder()?.into_path().ok()?;
    Some(allow(&app, &p))
}
fn one_name(n: &str) -> bool { !n.is_empty() && n.len() < 80 && n.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_')) }
/// Makes a folder that wasn't there before: the name itself, or else the name with a number after it.
fn make(home: &Path, name: &str) -> Res<PathBuf> {
    for n in 1..100 {
        let d = home.join(if n == 1 { name.to_string() } else { format!("{name}-{n}") });
        match fs::create_dir(&d) {
            Ok(()) => return Ok(d),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("A folder couldn’t be made in {}: {}", plain(home), told(e))),
        }
    }
    Err(format!("There are already many folders called {name} there. Change the title."))
}
fn home(app: &AppHandle) -> Option<PathBuf> { app.state::<Known>().home.lock().unwrap().clone().filter(|d| d.is_dir()) }
/// The folder new papers go in, if the person has chosen one.
#[tauri::command(async)]
pub fn new_home(app: AppHandle) -> Option<String> { home(&app).map(|d| plain(&d)) }
/// Asks which folder new papers go in. The page can't read or change what is already there.
#[tauri::command(async)]
pub fn choose_home(app: AppHandle, window: WebviewWindow) -> Res<Option<String>> {
    let ask = app.dialog().file().set_parent(&window).set_title("Choose a folder to keep new papers in");
    let ask = if let Some(d) = home(&app) { ask.set_directory(d) } else { ask };
    let Some(p) = ask.blocking_pick_folder() else { return Ok(None) };
    let d = p.into_path().map_err(|e| e.to_string())?;
    *app.state::<Known>().home.lock().unwrap() = Some(d.clone());
    let at = home_store(&app).ok_or("the settings folder couldn’t be found")?;
    fs::create_dir_all(at.parent().unwrap()).map_err(told)?;
    put(&at, &serde_json::to_vec_pretty(&d).map_err(|e| e.to_string())?)?;
    Ok(Some(plain(&d)))
}
/// Makes a new paper's folder, in the folder the person chose for them. It isn't trusted to run programs: no one was asked.
#[tauri::command(async)]
pub fn new_folder(app: AppHandle, name: String) -> Res<String> {
    if !one_name(&name) { return Err("That title can’t be used as a folder’s name".into()); }
    let d = make(&home(&app).ok_or("Choose a folder to keep the paper in first")?, &name)?;
    Ok(allow(&app, &d))
}
fn split(app: &AppHandle, p: &Path) -> Option<Chosen> { Some(Chosen { dir: allow(app, p.parent()?), root: p.file_name()?.to_string_lossy().to_string() }) }
#[tauri::command(async)]
pub fn choose_file(app: AppHandle, window: WebviewWindow) -> Option<Chosen> {
    let p = app.dialog().file().set_parent(&window).add_filter("LaTeX and Markdown", &["tex", "md", "markdown"]).blocking_pick_file()?.into_path().ok()?;
    split(&app, &p)
}
/// Asks where to save, and writes there. The dialog itself warns before replacing a file.
#[tauri::command(async)]
pub fn save_as(app: AppHandle, window: WebviewWindow, name: String, title: String, text: Vec<u8>) -> Res<Option<Chosen>> {
    let Some(p) = app.dialog().file().set_parent(&window).set_title(title).set_file_name(name).add_filter("LaTeX", &["tex"]).blocking_save_file() else { return Ok(None) };
    let mut p = p.into_path().map_err(|e| e.to_string())?;
    if p.extension().is_none() {
        p.set_extension("tex");
        if p.exists() { return Err(format!("{} already exists", plain(&p))); }
    }
    put(&p, &text)?;
    Ok(split(&app, &p))
}
#[tauri::command]
pub fn recents(known: State<Known>) -> Vec<Recent> { known.recent.lock().unwrap().iter().filter(|r| Path::new(&r.dir).join(&r.root).is_file()).cloned().collect() }
#[tauri::command(async)]
pub fn remember(app: AppHandle, dir: String, root: String) -> Res<()> {
    inside(&folder(&app, &dir)?, &root)?;
    let known = app.state::<Known>();
    let mut list = known.recent.lock().unwrap();
    list.retain(|r| r.dir != dir || r.root != root);
    list.insert(0, Recent { dir, root, when: SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64) });
    list.truncate(12);
    let at = store(&app).ok_or("the settings folder couldn’t be found")?;
    fs::create_dir_all(at.parent().unwrap()).map_err(told)?;
    put(&at, &serde_json::to_vec_pretty(&*list).map_err(|e| e.to_string())?)
}
/// A paper named on the command line, as "Open with" does.
#[tauri::command(async)]
pub fn asked(app: AppHandle) -> Option<Chosen> {
    let p = PathBuf::from(std::env::args_os().nth(1)?).canonicalize().ok()?;
    if p.is_file() && p.extension()?.eq_ignore_ascii_case("tex") { split(&app, &p) } else { None }
}
/// An empty answer with no leading byte means there is no such file.
#[tauri::command(async)]
pub fn read(app: AppHandle, dir: String, path: String) -> Res<Response> {
    let p = inside(&folder(&app, &dir)?, &path)?;
    match fs::read(&p) {
        Ok(mut b) => { b.insert(0, 1); Ok(Response::new(b)) }
        Err(_) if !p.is_file() => Ok(Response::new(Vec::new())),
        Err(e) => Err(told(e)),
    }
}
/// Bytes come as the body, and where they go in the headers.
fn sent<'a>(app: &AppHandle, r: &'a Request<'_>) -> Res<(PathBuf, String, &'a [u8])> {
    let head = |k: &str| r.headers().get(k).and_then(|v| v.to_str().ok()).map(unescape).ok_or_else(|| "Nothing to write".to_string());
    let (dir, path) = (head("x-dir")?, head("x-path")?);
    let InvokeBody::Raw(b) = r.body() else { return Err("Nothing to write".into()) };
    Ok((inside(&folder(app, &dir)?, &path)?, path, b))
}
pub fn unescape(s: &str) -> String {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::with_capacity(b.len()), 0);
    while i < b.len() {
        match (b[i], b.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(x)) => { out.push(x); i += 3; }
            (c, _) => { out.push(c); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
#[tauri::command(async)]
pub fn write(app: AppHandle, request: Request<'_>) -> Res<Option<u64>> {
    let (p, path, b) = sent(&app, &request)?;
    if !p.is_file() { return Err(format!("{path} is no longer in the folder")); }
    put(&p, b)?;
    Ok(when(&p))
}
/// What a paper is made of. The page can't make or delete anything else, such as a program.
fn papery(p: &Path) -> Res<()> {
    let ok = p.extension().is_some_and(|x| ["tex", "bib", "sty", "cls", "bst", "tikz", "pdf", "png", "jpg", "jpeg", "svg", "eps", "csv"].iter().any(|k| x.eq_ignore_ascii_case(k)));
    if ok { Ok(()) } else { Err("That isn’t a kind of file a paper uses".into()) }
}
/// Makes a new file. False if there is one already.
#[tauri::command(async)]
pub fn add(app: AppHandle, request: Request<'_>) -> Res<bool> {
    let (p, _, b) = sent(&app, &request)?;
    papery(&p)?;
    if let Some(d) = p.parent() { fs::create_dir_all(d).map_err(told)?; }
    match fs::OpenOptions::new().write(true).create_new(true).open(&p) {
        Ok(mut f) => f.write_all(b).map(|_| true).map_err(told),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(told(e)),
    }
}
#[tauri::command(async)]
pub fn remove(app: AppHandle, dir: String, path: String) -> Res<()> {
    let p = inside(&folder(&app, &dir)?, &path)?;
    papery(&p)?;
    fs::remove_file(p).map_err(told)
}
#[tauri::command(async)]
pub fn stamp(app: AppHandle, dir: String, path: String) -> Res<Option<u64>> { Ok(when(&inside(&folder(&app, &dir)?, &path)?)) }

/// Every file in the folder and four levels below it, leaving out what tools make.
pub fn listed(dir: &Path, kinds: &[String]) -> Vec<String> {
    fn skip(n: &str) -> bool { let n = n.to_lowercase(); n.starts_with('.') || n.starts_with("_minted") || ["node_modules", "build", "dist", "out"].contains(&n.as_str()) }
    fn walk(d: &Path, at: &str, deep: u8, kinds: &[String], out: &mut Vec<String>) {
        for e in fs::read_dir(d).into_iter().flatten().flatten() {
            let (name, Ok(t)) = (e.file_name().to_string_lossy().to_string(), e.file_type()) else { continue };
            if skip(&name) || out.len() > 600 { continue; }
            if t.is_dir() { if deep > 0 { walk(&e.path(), &format!("{at}{name}/"), deep - 1, kinds, out); } }
            else if Path::new(&name).extension().is_some_and(|x| kinds.iter().any(|k| x.eq_ignore_ascii_case(k))) { out.push(format!("{at}{name}")); }
        }
    }
    let mut out = Vec::new();
    walk(dir, "", 4, kinds, &mut out);
    out.sort();
    out
}
#[tauri::command(async)]
pub fn list(app: AppHandle, dir: String, kinds: Vec<String>) -> Res<Vec<String>> { Ok(listed(&folder(&app, &dir)?, &kinds)) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stays_inside() {
        let d = std::env::temp_dir().join(format!("le-files-{}", std::process::id()));
        fs::create_dir_all(d.join(".git")).unwrap();
        fs::create_dir_all(d.join("figures")).unwrap();
        fs::write(d.join("main.tex"), "a").unwrap();
        for ok in ["main.tex", "figures/new.pdf", "new/deeper/x.tex", ".gitignore"] { assert!(inside(&d, ok).is_ok(), "{ok}"); }
        for no in ["", "../x", "figures/../../x", "C:/x", "/x", r"\\host\x", ".git/config", ".GIT/config", ".git./config", ".git /config", "GIT~1/config", "main.tex:stream"] { assert!(inside(&d, no).is_err(), "{no}"); }
        put(&d.join("main.tex"), b"bb").unwrap();
        assert_eq!(fs::read(d.join("main.tex")).unwrap(), b"bb");
        assert_eq!(fs::read_dir(&d).unwrap().count(), 3);
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn never_reuses_a_folder() {
        let home = std::env::temp_dir().join(format!("le-new-{}", std::process::id()));
        fs::create_dir(&home).unwrap();
        assert_eq!(make(&home, "x").unwrap(), home.join("x"));
        assert_eq!(make(&home, "x").unwrap(), home.join("x-2"));
        assert!(make(&home.join("gone"), "x").is_err());
        fs::remove_dir_all(&home).unwrap();
    }
    #[test]
    fn names() { for n in ["on-keeping-a-skill", "naïve"] { assert!(one_name(n)); } for n in ["", "..", "a/b", r"a\b", "c:", "a b"] { assert!(!one_name(n), "{n}"); } }
    #[test]
    fn only_papers() { for n in ["a.tex", "b/c.PNG"] { assert!(papery(Path::new(n)).is_ok()); } for n in ["a.bat", "a.tex.exe", "tex", ".gitattributes", ".latexmkrc"] { assert!(papery(Path::new(n)).is_err(), "{n}"); } }
    #[test]
    fn unescapes() { assert_eq!(unescape("a%20b/%C3%A9%"), "a b/é%"); }
}
