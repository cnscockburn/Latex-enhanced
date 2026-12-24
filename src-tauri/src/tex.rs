//! Turns a paper into pages with the LaTeX already installed. The programs and their options are fixed here.
//! LuaLaTeX and biber can run code from the paper, so they wait until its folder is trusted.
//! Everything LaTeX makes goes in the app's own cache, so the paper's folder stays as the person left it.
use crate::{files::{folder, inside, listed, put, told, unescape, Res}, trust};
use serde::Serialize;
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{atomic::{AtomicBool, Ordering}, Mutex},
    time::{Duration, Instant, SystemTime},
};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
pub struct Press { child: Mutex<Option<Child>>, busy: AtomicBool, stop: AtomicBool, saved: Mutex<HashSet<PathBuf>> }

impl Press {
    /// Notes a file the person chose to save, so it can be opened from here.
    pub fn saved(&self, p: &Path) { self.saved.lock().unwrap().insert(p.to_owned()); }
}

const ENGINES: [&str; 3] = ["pdflatex", "xelatex", "lualatex"];
const STOPPED: &str = "Stopped";

/// Where a program is: on the PATH, or where the usual installers put it, in case they ran after this app was opened.
fn program(name: &str) -> Option<PathBuf> {
    let file = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).filter(|d| d.is_absolute()).collect()).unwrap_or_default();
    for (k, tail) in [("LOCALAPPDATA", r"Programs\MiKTeX\miktex\bin\x64"), ("ProgramFiles", r"MiKTeX\miktex\bin\x64")] {
        if let Some(d) = std::env::var_os(k) { dirs.push(Path::new(&d).join(tail)); }
    }
    let mut years: Vec<PathBuf> = fs::read_dir(r"C:\texlive").into_iter().flatten().flatten().map(|e| e.path().join(r"bin\windows")).collect();
    years.sort();
    dirs.extend(years.into_iter().rev());
    dirs.into_iter().map(|d| d.join(&file)).find(|p| p.is_file())
}
fn is_miktex(p: &Path) -> bool { p.to_string_lossy().to_lowercase().contains("miktex") }

/// A steady name for a paper's own place in the cache.
fn mark(s: &str) -> String { format!("{:016x}", s.bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3))) }
fn cache(app: &AppHandle) -> Res<PathBuf> { Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("pages")) }
struct Paper { folder: PathBuf, /** Where LaTeX runs. */ cwd: PathBuf, file: String, stem: String, out: PathBuf }
fn paper(dir: PathBuf, root: &str, cache: &Path) -> Res<Paper> {
    let full = inside(&dir, root)?;
    let (file, stem) = (full.file_name().unwrap_or_default().to_string_lossy().to_string(), full.file_stem().unwrap_or_default().to_string_lossy().to_string());
    if !file.to_lowercase().ends_with(".tex") || !full.is_file() { return Err(format!("{root} isn’t a LaTeX file")); }
    if file.contains(['%', '#', '$', '~', '^', '{', '}', '&', '\\', '"']) { return Err(format!("LaTeX can’t read a file called {file}. Rename it using letters, numbers and dashes.")); }
    let cwd = dir.join(root).parent().map(Path::to_path_buf).unwrap_or_else(|| dir.clone());
    let out = cache.join(mark(&format!("{}|{root}", dir.display())));
    Ok(Paper { folder: dir, cwd, file, stem, out })
}
impl Paper { fn made(&self, ext: &str) -> PathBuf { self.out.join(format!("{}.{ext}", self.stem)) } }

fn when(p: &Path) -> Option<SystemTime> { fs::metadata(p).ok()?.modified().ok() }
/// Files LaTeX writes for its own next pass, in any of the paper's folders.
fn notes(out: &Path, kinds: &[&str]) -> Vec<PathBuf> {
    let (mut found, mut todo) = (Vec::new(), vec![out.to_path_buf()]);
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(&d).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() { todo.push(p); } else if p.extension().is_some_and(|x| kinds.iter().any(|k| x == *k)) { found.push(p); }
        }
    }
    found.sort();
    found
}
fn sum(files: &[PathBuf]) -> String { mark(&files.iter().map(|p| format!("{}{}", p.display(), mark(&String::from_utf8_lossy(&fs::read(p).unwrap_or_default())))).collect::<String>()) }

#[derive(Serialize)]
pub struct Made { /** There are new pages. */ pdf: bool, log: String, miktex: bool, seconds: f32, passes: u32, /** What the reference program said, if it failed. */ refs: Option<String> }

/// What the files in a folder come to: the logs, and everything. Each is asked itself, because Windows
/// leaves the folder's own list out of date while a file is being written.
fn weight(out: &Path) -> (u64, u64) {
    fs::read_dir(out).into_iter().flatten().flatten().filter_map(|e| Some((e.path().extension().is_some_and(|x| x == "log"), fs::metadata(e.path()).ok()?.len()))).fold((0, 0), |(l, a), (log, n)| (if log { l + n } else { l }, a + n))
}
/// More than any paper writes. A loop can fill a disk in the time it is given.
fn swollen(was: u64, (logs, all): (u64, u64)) -> bool { logs > 40_000_000 || all > was + 600_000_000 }

/// Runs one program to its end, unless it is stopped, takes far too long or writes far too much in `out`.
fn run(p: &Press, mut c: Command, limit: u64, out: &Path) -> Res<bool> {
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0800_0000); // no console window
    c.env("NoDefaultCurrentDirectoryInExePath", "1"); // never a program found in the paper's folder
    let (start, was, mut turn) = (Instant::now(), weight(out).1, 0u32);
    if p.stop.load(Ordering::SeqCst) { return Err(STOPPED.into()); }
    *p.child.lock().unwrap() = Some(c.spawn().map_err(told)?);
    loop {
        {
            let mut held = p.child.lock().unwrap();
            let child = held.as_mut().unwrap();
            if let Some(s) = child.try_wait().map_err(told)? { *held = None; return Ok(s.success()); }
            let late = start.elapsed().as_secs() > limit;
            turn += 1;
            let flood = turn % 25 == 0 && swollen(was, weight(out));
            if late || flood || p.stop.load(Ordering::SeqCst) {
                // LaTeX starts programs of its own, which would outlive it.
                #[cfg(windows)]
                {
                    let mut t = Command::new(Path::new(&std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into())).join(r"System32\taskkill.exe"));
                    t.args(["/T", "/F", "/PID", &child.id().to_string()]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
                    std::os::windows::process::CommandExt::creation_flags(&mut t, 0x0800_0000);
                    let _ = t.status();
                }
                let _ = child.kill();
                let _ = child.wait();
                *held = None;
                if flood { for f in fs::read_dir(out).into_iter().flatten().flatten().map(|e| e.path()).filter(|f| f.extension().is_some_and(|x| x == "log" || x == "pdf")) { let _ = fs::remove_file(f); } }
                return Err(if flood { "LaTeX was stopped because it was writing far more than a paper needs. Something in the paper may be causing an endless loop.".into() } else if late { "LaTeX was stopped after several minutes. Something in the paper may be causing an endless loop.".into() } else { STOPPED.into() });
            }
        }
        std::thread::sleep(Duration::from_millis(40));
    }
}

/// LaTeX with the options every run has, whatever it is given.
fn latex(exe: &Path, engine: &str, get: bool, cwd: &Path, own: &std::ffi::OsStr) -> Command {
    let mut c = Command::new(exe);
    c.current_dir(cwd).env("max_print_line", "4000").args(["-interaction=nonstopmode", "-file-line-error"]).arg(own);
    // The paper may only run the few converters LaTeX itself vouches for.
    let lua = engine == "lualatex";
    if lua { c.arg("--nosocket"); }
    if is_miktex(exe) { if !lua { c.arg("-max-print-line=4000"); } c.args(["-restrict-write18", if get { "-enable-installer" } else { "-disable-installer" }]); } else { c.arg("-shell-restricted"); }
    c
}

/// Draws diagrams, one to a page, from a document the page has written. It runs where the paper does, with the same limits,
/// and everything stays in the cache. Gives what LaTeX said and the pages, which are kept until the document changes.
fn draw(press: &Press, x: &Paper, source: &str, engine: &str, get: bool, trusted: bool) -> Res<(String, Vec<u8>)> {
    if !ENGINES.contains(&engine) { return Err("No such engine".into()); }
    if engine == "lualatex" && !trusted { return Err(trust::NEEDED.into()); }
    let exe = program(engine).ok_or("NO_LATEX")?;
    let dir = x.out.join("drawn");
    fs::create_dir_all(&dir).map_err(told)?;
    for e in fs::read_dir(&dir).into_iter().flatten().flatten() {
        if when(&e.path()).and_then(|t| t.elapsed().ok()).is_some_and(|t| t.as_secs() > 30 * 86_400) { let _ = fs::remove_file(e.path()); }
    }
    let stem = format!("le-{}", mark(&format!("{engine}|{source}")));
    let file = |ext: &str| dir.join(format!("{stem}.{ext}"));
    if !file("pdf").is_file() {
        fs::write(file("tex"), source).map_err(told)?;
        let mut own = std::ffi::OsString::from("-output-directory=");
        own.push(&dir);
        // An empty last place means LaTeX's own.
        let (sep, mut at) = (if cfg!(windows) { ";" } else { ":" }, std::ffi::OsString::from("."));
        at.push(sep); at.push(&dir); at.push(sep);
        let mut c = latex(&exe, engine, get, &x.cwd, &own);
        c.env("TEXINPUTS", &at).arg(format!("{stem}.tex"));
        let ran = run(press, c, if get { 900 } else { 120 }, &dir);
        for ext in ["tex", "aux", "out", "toc", "bcf", "run.xml"] { let _ = fs::remove_file(file(ext)); }
        if let Err(e) = ran { let _ = fs::remove_file(file("pdf")); return Err(e); }
    }
    Ok((String::from_utf8_lossy(&fs::read(file("log")).unwrap_or_default()).to_string(), fs::read(file("pdf")).unwrap_or_default()))
}
/// A press of its own, so that drawing never waits for the pages or stops them.
#[derive(Default)]
pub struct Pen(Press);
/// The log's length in four bytes, the log, then the pages.
#[tauri::command(async)]
pub fn tex_draw(app: AppHandle, pen: State<Pen>, dir: String, root: String, engine: String, get: bool, source: String) -> Res<Response> {
    let x = paper(folder(&app, &dir)?, &root, &cache(&app)?)?;
    if pen.0.busy.swap(true, Ordering::SeqCst) { return Err("LaTeX is already drawing".into()); }
    let made = draw(&pen.0, &x, &source, &engine, get, trust::is(&app, &dir));
    pen.0.busy.store(false, Ordering::SeqCst);
    let (log, pdf) = made?;
    let mut out = u32::try_from(log.len()).map_err(told_any)?.to_le_bytes().to_vec();
    out.extend_from_slice(log.as_bytes());
    out.extend_from_slice(&pdf);
    Ok(Response::new(out))
}
fn told_any<E: std::fmt::Display>(e: E) -> String { e.to_string() }

fn build(press: &Press, x: &Paper, engine: &str, get: bool, trusted: bool, tell: &dyn Fn(&str)) -> Res<Made> {
    if !ENGINES.contains(&engine) { return Err("No such engine".into()); }
    if engine == "lualatex" && !trusted { return Err(trust::NEEDED.into()); }
    let exe = program(engine).ok_or("NO_LATEX")?;
    let (miktex, start, clock) = (is_miktex(&exe), SystemTime::now() - Duration::from_secs(2), Instant::now());
    fs::create_dir_all(&x.out).map_err(told)?;
    // \include writes beside each chapter, so the cache needs the same folders.
    let base = x.cwd.strip_prefix(&x.folder).unwrap_or(Path::new("")).to_string_lossy().replace('\\', "/");
    for f in listed(&x.folder, &["tex".into()]) {
        let rel = if base.is_empty() { Some(f.as_str()) } else { f.strip_prefix(&format!("{base}/")) };
        if let Some((d, _)) = rel.and_then(|r| r.rsplit_once('/')) { fs::create_dir_all(x.out.join(d)).map_err(told)?; }
    }
    let mut own = std::ffi::OsString::from("-output-directory=");
    own.push(&x.out);
    let limit = if get { 900 } else { 240 };
    let typeset = || {
        let mut c = latex(&exe, engine, get, &x.cwd, &own);
        c.args(["-synctex=1"]).arg(format!("./{}", x.file));
        run(press, c, limit, &x.out)
    };
    let (between, pdf, log) = (["aux", "toc", "lof", "lot", "out", "bbl", "ind"], x.made("pdf"), x.made("log"));
    let fresh = |p: &Path| when(p).is_some_and(|t| t >= start);
    let words = |p: &Path| String::from_utf8_lossy(&fs::read(p).unwrap_or_default()).to_string();
    tell("Typesetting");
    let mut was = sum(&notes(&x.out, &between));
    let mut passes = 1;
    typeset()?;
    // Notes left by a pass that was cut short can stop every later one.
    if !fresh(&pdf) && [".aux:", ".toc:", ".out:", ".lof:", ".lot:"].iter().any(|k| words(&log).contains(k)) {
        for p in notes(&x.out, &["aux", "toc", "out", "lof", "lot"]) { let _ = fs::remove_file(p); }
        passes += 1;
        typeset()?;
    }
    let mut refs = None;
    // Whichever program this paper's references need, when anything they depend on has changed.
    let (bcf, aux) = (x.made("bcf"), notes(&x.out, &["aux"]));
    let asks: String = aux.iter().flat_map(|p| words(p).lines().filter(|l| ["\\citation", "\\bibdata", "\\bibstyle"].iter().any(|k| l.starts_with(k))).map(String::from).collect::<Vec<_>>()).collect();
    let biber = fresh(&bcf);
    if biber || asks.contains("\\bibdata") {
        let bibs: Vec<PathBuf> = listed(&x.folder, &["bib".into(), "bst".into()]).iter().map(|p| x.folder.join(p)).collect();
        let now = mark(&format!("{}{}", if biber { sum(std::slice::from_ref(&bcf)) } else { asks }, sum(&bibs)));
        let seen = x.out.join("references.seen");
        if !x.made("bbl").is_file() || words(&seen) != now {
            tell("Making the reference list");
            let name = if biber { "biber" } else { "bibtex" };
            match program(name) {
                None => refs = Some(format!("{name} isn’t installed, so the references can’t be made. Install the {name} package.")),
                // Biber builds code from what the paper gives it, in too many places to check.
                Some(_) if biber && !trusted => refs = Some(trust::NEEDED.into()),
                Some(exe) => {
                    let mut c = Command::new(&exe);
                    if biber { c.current_dir(&x.cwd).arg("--input-directory").arg(&x.out).arg("--output-directory").arg(&x.out).arg(&x.stem); }
                    else {
                        let mut at = x.cwd.clone().into_os_string();
                        at.push(if cfg!(windows) { ";" } else { ":" });
                        c.current_dir(&x.out).env("BIBINPUTS", &at).env("BSTINPUTS", &at).arg(&x.stem);
                    }
                    if run(press, c, limit, &x.out)? { let _ = fs::write(&seen, &now); }
                    else { refs = Some(words(&x.made("blg"))); }
                }
            }
        }
    }
    if fresh(&x.made("idx")) {
        if let Some(exe) = program("makeindex") { let mut c = Command::new(exe); c.current_dir(&x.out).arg(&x.stem); run(press, c, 60, &x.out)?; }
    }
    // Numbers and references settle after a pass or two more.
    loop {
        let now = sum(&notes(&x.out, &between));
        if now == was || passes >= 6 || !log.is_file() { break; }
        was = now;
        passes += 1;
        tell("Updating cross-references");
        typeset()?;
    }
    Ok(Made { pdf: fresh(&pdf), log: if fresh(&log) { words(&log) } else { String::new() }, miktex, seconds: clock.elapsed().as_secs_f32(), passes, refs })
}

#[tauri::command(async)]
pub fn tex_make(app: AppHandle, press: State<Press>, dir: String, root: String, engine: String, get: bool) -> Res<Made> {
    let x = paper(folder(&app, &dir)?, &root, &cache(&app)?)?;
    if press.busy.swap(true, Ordering::SeqCst) { return Err("LaTeX is already running".into()); }
    press.stop.store(false, Ordering::SeqCst);
    let made = build(&press, &x, &engine, get, trust::is(&app, &dir), &|t| { let _ = app.emit("press", t); });
    press.busy.store(false, Ordering::SeqCst);
    made
}
#[tauri::command]
pub fn tex_stop(press: State<Press>) { press.stop.store(true, Ordering::SeqCst); }

/// The pages (`pdf`), what links them to the text (`synctex.gz`), or the finished reference list (`bbl`). Like `read`, no leading byte means there is none.
#[tauri::command(async)]
pub fn tex_read(app: AppHandle, dir: String, root: String, what: String) -> Res<Response> {
    if !["pdf", "synctex.gz", "bbl"].contains(&what.as_str()) { return Err("No such file".into()); }
    let x = paper(folder(&app, &dir)?, &root, &cache(&app)?)?;
    Ok(Response::new(fs::read(x.made(&what)).map(|mut b| { b.insert(0, 1); b }).unwrap_or_default()))
}

/// Asks where to keep the finished file, and puts it there. Gives its path, so it can be opened.
fn keep(app: &AppHandle, window: &WebviewWindow, near: Option<&Path>, name: &str, kind: &str, title: &str, bytes: &[u8]) -> Res<Option<String>> {
    let mut d = app.dialog().file().set_parent(window).set_title(title).set_file_name(name).add_filter(kind.to_uppercase(), &[kind]);
    if let Some(n) = near { d = d.set_directory(n); }
    let Some(p) = d.blocking_save_file() else { return Ok(None) };
    let mut p = p.into_path().map_err(|e| e.to_string())?;
    if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case(kind)) {
        let mut n = p.file_name().unwrap_or_default().to_owned();
        n.push(format!(".{kind}"));
        p.set_file_name(n);
        if p.exists() { return Err(format!("{} already exists", p.display())); }
    }
    put(&p, bytes)?;
    app.state::<Press>().saved(&p);
    Ok(Some(p.to_string_lossy().to_string()))
}
#[tauri::command(async)]
pub fn tex_save(app: AppHandle, window: WebviewWindow, dir: String, root: String, name: String) -> Res<Option<String>> {
    let x = paper(folder(&app, &dir)?, &root, &cache(&app)?)?;
    let b = fs::read(x.made("pdf")).map_err(|_| "There’s no PDF yet")?;
    keep(&app, &window, Some(&x.cwd), &name, "pdf", "Save the PDF", &b)
}
/// The files to send, packed by the page. They come as the body, and their name in a header.
#[tauri::command(async)]
pub fn save_zip(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Res<Option<String>> {
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map_or_else(|| "paper.zip".into(), unescape);
    let InvokeBody::Raw(b) = request.body() else { return Err("Nothing to save".into()) };
    if !b.starts_with(b"PK") { return Err("Nothing to save".into()); }
    keep(&app, &window, None, &name, "zip", "Save the files to send", b)
}
/// The Word file the page has made. A .docx is a .zip inside.
#[tauri::command(async)]
pub fn save_word(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Res<Option<String>> {
    let name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).map_or_else(|| "paper.docx".into(), unescape);
    let InvokeBody::Raw(b) = request.body() else { return Err("Nothing to save".into()) };
    if !b.starts_with(b"PK") { return Err("Nothing to save".into()); }
    keep(&app, &window, None, &name, "docx", "Save the Word file", b)
}
/// Opens a file saved a moment ago, or shows where it is. Nothing else can be opened this way.
#[tauri::command(async)]
pub fn open_saved(press: State<Press>, path: String, show: bool) -> Res<()> {
    let p = PathBuf::from(&path);
    if !press.saved.lock().unwrap().contains(&p) { return Err("This app didn’t save that file".into()); }
    if show { tauri_plugin_opener::reveal_item_in_dir(&p) } else { tauri_plugin_opener::open_path(&p, None::<&str>) }.map_err(|e| e.to_string())
}
/// Clears away pages of papers not opened for two months.
pub fn tidy(app: &AppHandle) {
    let Ok(d) = cache(app) else { return };
    for e in fs::read_dir(d).into_iter().flatten().flatten() {
        let old = notes(&e.path(), &["log"]).iter().filter_map(|p| when(p)).max().and_then(|t| t.elapsed().ok()).is_some_and(|t| t.as_secs() > 60 * 86_400);
        if old { let _ = fs::remove_dir_all(e.path()); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn set(name: &str) -> (PathBuf, PathBuf) {
        let top = std::env::temp_dir().join(format!("le tex é {name} {}", std::process::id()));
        let _ = fs::remove_dir_all(&top);
        fs::create_dir_all(top.join("paper/chapters")).unwrap();
        (top.join("paper"), top.join("cache"))
    }
    fn make(d: &Path, c: &Path) -> Made { build(&Press::default(), &paper(d.into(), "main.tex", c).unwrap(), "pdflatex", false, false, &|_| {}).unwrap() }
    #[test]
    fn stops_a_paper_that_writes_without_end() {
        if program("pdflatex").is_none() { return; }
        let (d, c) = set("flood");
        fs::write(d.join("main.tex"), "\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\message{flood flood flood flood flood flood flood flood flood flood flood flood}\\repeat\n\\end{document}\n").unwrap();
        let p = paper(d.clone(), "main.tex", &c).unwrap();
        let e = build(&Press::default(), &p, "pdflatex", false, false, &|_| {}).err().unwrap();
        assert!(e.contains("far more than a paper needs"), "{e}");
        assert!(weight(&p.out).0 < 1_000_000);
        let _ = fs::remove_dir_all(d.parent().unwrap());
    }
    #[test]
    fn makes_pages_with_references_and_leaves_the_folder_alone() {
        if program("pdflatex").is_none() { return; }
        let (d, c) = set("a");
        fs::write(d.join("main.tex"), "\\documentclass{article}\n\\begin{document}\n\\section{One}\\label{a}\nSee \\cite{k} and \\ref{b}.\n\\include{chapters/two}\n\\bibliographystyle{plain}\\bibliography{refs}\n\\end{document}\n").unwrap();
        fs::write(d.join("chapters/two.tex"), "\\section{Two}\\label{b}\nText.\n").unwrap();
        fs::write(d.join("refs.bib"), "@article{k, title={T}, author={B, C}, journal={J}, year={2020}}\n").unwrap();
        let m = make(&d, &c);
        assert!(m.pdf && !m.log.contains("undefined on input"), "{}", m.log);
        assert!(m.passes >= 3);
        let mut left: Vec<String> = listed(&d, &["tex".into(), "bib".into(), "aux".into(), "log".into(), "pdf".into()]);
        left.sort();
        assert_eq!(left, ["chapters/two.tex", "main.tex", "refs.bib"]);
        // Nothing changed, so once is enough.
        assert_eq!(make(&d, &c).passes, 1);
        // A mistake still gives pages, and says where it is.
        fs::write(d.join("chapters/two.tex"), "\\section{Two}\\label{b}\nText \\nonsense here.\n").unwrap();
        let m = make(&d, &c);
        assert!(m.pdf && m.log.contains("chapters/two.tex:2: Undefined control sequence"), "{}", m.log);
        let _ = fs::remove_dir_all(d.parent().unwrap());
    }
    #[test]
    fn draws_diagrams_and_leaves_the_folder_alone() {
        if program("pdflatex").is_none() { return; }
        let (d, c) = set("pen");
        fs::write(d.join("main.tex"), "\\documentclass{article}\\begin{document}x\\end{document}").unwrap();
        let x = paper(d.clone(), "main.tex", &c).unwrap();
        let go = |s: &str| draw(&Press::default(), &x, s, "pdflatex", false, false).unwrap();
        let (log, pdf) = go("\\documentclass{article}\n\\begin{document}\nHello \\wrong\n\\end{document}\n");
        assert!(pdf.starts_with(b"%PDF") && log.contains(":3: Undefined control sequence"), "{log}");
        assert_eq!(listed(&d, &["tex".into(), "aux".into(), "log".into(), "pdf".into()]), ["main.tex"]);
        // Programs named by the drawing are refused, as they are for the paper.
        let (log, _) = go("\\documentclass{article}\n\\begin{document}\\immediate\\write18{echo hi > made.tex}x\\end{document}\n");
        assert!(!d.join("made.tex").exists() && !log.contains("runsystem(echo hi > made.tex)...executed"), "{log}");
        assert!(draw(&Press::default(), &x, "x", "lualatex", false, false).unwrap_err().contains("NEEDS_TRUST"));
        assert!(draw(&Press::default(), &x, "x", "cmd", false, true).is_err());
        let _ = fs::remove_dir_all(d.parent().unwrap());
    }
    #[test]
    fn works_with_every_engine() {
        std::thread::scope(|s| for e in ["xelatex", "lualatex"] { s.spawn(move || {
            // MiKTeX sets LuaLaTeX up on its first use, and may open a window to ask. Set LUA once that is done.
            if program(e).is_none() || (e == "lualatex" && std::env::var_os("LUA").is_none()) { return; }
            let (d, c) = set(e);
            fs::write(d.join("main.tex"), "\\documentclass{article}\\begin{document}Hello\\end{document}").unwrap();
            let m = build(&Press::default(), &paper(d.clone(), "main.tex", &c).unwrap(), e, false, true, &|_| {}).unwrap();
            assert!(m.pdf, "{e}: {}", m.log);
            let _ = fs::remove_dir_all(d.parent().unwrap());
        }); });
    }
    #[test]
    fn code_in_a_paper_waits_for_trust() {
        let (d, c) = set("trust");
        fs::write(d.join("main.tex"), "x").unwrap();
        let try_it = |engine: &str, trusted: bool| build(&Press::default(), &paper(d.clone(), "main.tex", &c).unwrap(), engine, false, trusted, &|_| {});
        assert_eq!(try_it("lualatex", false).err().unwrap(), trust::NEEDED);
        if program("pdflatex").is_some() && program("biber").is_some() {
            // Writes the file itself, as a hostile paper could, so biblatex isn't needed.
            fs::write(d.join("main.tex"), "\\documentclass{article}\\begin{document}\\newwrite\\f\\immediate\\openout\\f=main.bcf \\immediate\\write\\f{x}\\immediate\\closeout\\f Hi\\end{document}").unwrap();
            let m = try_it("pdflatex", false).unwrap();
            assert!(m.pdf, "the pages still come");
            assert_eq!(m.refs.as_deref(), Some(trust::NEEDED));
            assert!(try_it("pdflatex", true).unwrap().refs.is_some_and(|r| r != trust::NEEDED), "biber ran, and found nothing it could read");
        }
        let _ = fs::remove_dir_all(d.parent().unwrap());
    }
    #[test]
    fn can_be_stopped_and_refuses_odd_names() {
        let (d, c) = set("b");
        fs::write(d.join("main.tex"), "\\documentclass{article}\\begin{document}\\def\\x{\\x}\\x\\end{document}").unwrap();
        if program("pdflatex").is_some() {
            let p = Press::default();
            std::thread::scope(|s| {
                let run = s.spawn(|| build(&p, &paper(d.clone(), "main.tex", &c).unwrap(), "pdflatex", false, false, &|_| {}));
                std::thread::sleep(Duration::from_millis(2500));
                p.stop.store(true, Ordering::SeqCst);
                assert_eq!(run.join().unwrap().err().unwrap(), STOPPED);
            });
        }
        fs::write(d.join("a%b.tex"), "x").unwrap();
        for f in ["a%b.tex", "../main.tex", "refs.bib", "none.tex"] { assert!(paper(d.clone(), f, &c).is_err(), "{f}"); }
        assert!(build(&Press::default(), &paper(d.clone(), "main.tex", &c).unwrap(), "cmd", false, true, &|_| {}).is_err());
        let _ = fs::remove_dir_all(d.parent().unwrap());
    }
}
