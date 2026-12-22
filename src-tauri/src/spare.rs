//! A copy of what isn't saved yet, kept in the app's own folder in case the app or the computer stops.
//! The page only says which paper it is for. It never names a file here.
use crate::files::{folder, inside, put, told, unescape, Res};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Manager, State};

/// The paper this window is keeping a copy of. While its lock is open, a second window leaves that copy alone.
#[derive(Default)]
pub struct Held(Mutex<Option<(PathBuf, fs::File)>>);

const MOST: usize = 64 * 1024 * 1024;

/// The same name for the same paper, every time (FNV-1a).
fn name(dir: &str, root: &str) -> String {
    let sum = |seed: u64| dir.bytes().chain([0]).chain(root.bytes()).fold(seed, |h, b| (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3));
    format!("{:016x}{:016x}", sum(0xcbf2_9ce4_8422_2325), sum(0x6c62_272e_07bb_0142))
}
/// Where the copy goes. The paper must be in a folder the person has opened, or be the one with no folder yet.
fn place(app: &AppHandle, dir: &str, root: &str) -> Res<PathBuf> {
    if !dir.is_empty() { inside(&folder(app, dir)?, root)?; }
    let at = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("unsaved");
    fs::create_dir_all(&at).map_err(told)?;
    Ok(at.join(name(dir, root)))
}
fn lock(at: &Path) -> Option<fs::File> {
    let mut o = fs::OpenOptions::new();
    o.write(true).create(true).truncate(false);
    #[cfg(windows)]
    std::os::windows::fs::OpenOptionsExt::share_mode(&mut o, 0);
    o.open(at.with_extension("lock")).ok()
}
/// True if this window looks after the copy. Windows lets go of the lock if the app stops for any reason.
fn hold(held: &Held, at: &Path) -> bool {
    let mut now = held.0.lock().unwrap();
    if now.as_ref().is_some_and(|(p, _)| p == at) { return true; }
    if let Some((old, f)) = now.take() { drop(f); let _ = fs::remove_file(old.with_extension("lock")); }
    *now = lock(at).map(|f| (at.to_owned(), f));
    now.is_some()
}

/// What was left from last time. Empty if there is nothing, or another window has the paper open.
#[tauri::command(async)]
pub fn spare_get(app: AppHandle, held: State<Held>, dir: String, root: String) -> Res<Response> {
    let at = place(&app, &dir, &root)?;
    Ok(Response::new(if hold(&held, &at) { fs::read(at.with_extension("json")).unwrap_or_default() } else { Vec::new() }))
}
#[tauri::command(async)]
pub fn spare_put(app: AppHandle, held: State<Held>, request: Request<'_>) -> Res<bool> {
    let head = |k: &str| request.headers().get(k).and_then(|v| v.to_str().ok()).map(unescape).ok_or_else(|| "Nothing to keep".to_string());
    let at = place(&app, &head("x-dir")?, &head("x-path")?)?;
    let InvokeBody::Raw(b) = request.body() else { return Err("Nothing to keep".into()) };
    if b.len() > MOST { return Err("There is too much to keep a copy of".into()); }
    if !hold(&held, &at) { return Ok(false); }
    put(&at.with_extension("json"), b)?;
    Ok(true)
}
/// The work is saved, or wasn't wanted.
#[tauri::command(async)]
pub fn spare_drop(app: AppHandle, held: State<Held>, dir: String, root: String) -> Res<()> {
    let at = place(&app, &dir, &root)?;
    if hold(&held, &at) { let _ = fs::remove_file(at.with_extension("json")); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_steady_and_apart() {
        assert_eq!(name("C:\\a", "main.tex"), name("C:\\a", "main.tex"));
        assert_ne!(name("C:\\a", "main.tex"), name("C:\\a", "other.tex"));
        assert_ne!(name("C:\\a", "b"), name("C:\\", "ab"));
        assert!(name("..\\..", "/x").chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    #[cfg(windows)]
    fn a_second_window_leaves_the_copy_alone() {
        let d = std::env::temp_dir().join(format!("le-spare-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        let (one, two, at) = (Held::default(), Held::default(), d.join("x"));
        assert!(hold(&one, &at) && hold(&one, &at));
        assert!(!hold(&two, &at));
        // Moving to another paper lets go of the first.
        assert!(hold(&one, &d.join("y")));
        assert!(hold(&two, &at));
        drop((one, two));
        fs::remove_dir_all(d).unwrap();
    }
}
