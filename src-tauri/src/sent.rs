//! Markdown saved with its pictures beside it, and a copy of what was sent to Word.
//! The page never names a folder here: Windows asks where the Markdown goes, and the copies are the app's own.
use crate::files::{inside, put, told, unescape, Res};
use crate::tex::Press;
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

type Files = Vec<(PathBuf, Vec<u8>)>;
/// Markdown waiting for the person to say whether files beside it may be replaced.
#[derive(Default)]
pub struct Waiting(Mutex<Option<(PathBuf, Files)>>);
#[derive(Serialize)]
pub struct Saved { path: String, /** Files already there with something else in them. Nothing is saved until they are settled. */ clash: Vec<String> }

const KEPT: usize = 60;
const MOST: usize = 64 * 1024 * 1024;

fn head(r: &Request<'_>, k: &str) -> Res<String> { r.headers().get(k).and_then(|v| v.to_str().ok()).map(unescape).ok_or_else(|| "Nothing to save".to_string()) }
/// The body is every file, one after another. The first is the Markdown; the rest are named in the list.
fn unpack(list: &[(String, usize)], mut b: &[u8]) -> Res<Vec<(String, Vec<u8>)>> {
    let mut out = Vec::new();
    for (name, n) in list {
        if *n > b.len() { return Err("Nothing to save".into()); }
        let (a, rest) = b.split_at(*n);
        out.push((name.clone(), a.to_vec()));
        b = rest;
    }
    if out.is_empty() || !b.is_empty() { Err("Nothing to save".into()) } else { Ok(out) }
}
/// Only pictures and a list of references can go beside it.
fn beside(dir: &Path, name: &str) -> Res<PathBuf> {
    let ok = Path::new(name).extension().is_some_and(|x| ["png", "jpg", "jpeg", "bib"].iter().any(|k| x.eq_ignore_ascii_case(k)));
    if !ok { return Err(format!("{name} can’t be saved beside the Markdown")); }
    inside(dir, name)
}
fn write_all(files: &Files) -> Res<()> {
    for (p, b) in files {
        if let Some(d) = p.parent() { fs::create_dir_all(d).map_err(told)?; }
        put(p, b)?;
    }
    Ok(())
}
#[tauri::command(async)]
pub fn save_markdown(app: AppHandle, window: WebviewWindow, waiting: State<Waiting>, press: State<Press>, request: Request<'_>) -> Res<Option<Saved>> {
    let list: Vec<(String, usize)> = serde_json::from_str(&head(&request, "x-files")?).map_err(|_| "Nothing to save")?;
    let InvokeBody::Raw(b) = request.body() else { return Err("Nothing to save".into()) };
    let mut files = unpack(&list, b)?.into_iter();
    let (name, text) = files.next().ok_or("Nothing to save")?;
    *waiting.0.lock().unwrap() = None;
    let Some(p) = app.dialog().file().set_parent(&window).set_title("Save the Markdown").set_file_name(name).add_filter("Markdown", &["md"]).blocking_save_file() else { return Ok(None) };
    let mut p = p.into_path().map_err(|e| e.to_string())?;
    if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("md")) {
        let mut n = p.file_name().unwrap_or_default().to_owned();
        n.push(".md");
        p.set_file_name(n);
        if p.exists() { return Err(format!("{} already exists", p.display())); }
    }
    let dir = p.parent().ok_or("That folder can’t be used")?.to_owned();
    let (mut all, mut clash): (Files, Vec<String>) = (Vec::new(), Vec::new());
    for (n, b) in files {
        let to = beside(&dir, &n)?;
        if to.exists() && fs::read(&to).ok().as_ref() != Some(&b) { clash.push(n); }
        all.push((to, b));
    }
    all.push((p.clone(), text));
    if clash.is_empty() { write_all(&all)?; press.saved(&p); } else { *waiting.0.lock().unwrap() = Some((p.clone(), all)); }
    Ok(Some(Saved { path: p.to_string_lossy().to_string(), clash }))
}
/// Saves what was waiting, now that the person has agreed to replace those files.
#[tauri::command(async)]
pub fn replace_beside(waiting: State<Waiting>, press: State<Press>) -> Res<String> {
    let (p, all) = waiting.0.lock().unwrap().take().ok_or("There is nothing left to save")?;
    write_all(&all)?;
    press.saved(&p);
    Ok(p.to_string_lossy().to_string())
}

fn one_id(id: &str) -> bool { id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()) }
fn kept(app: &AppHandle) -> Res<PathBuf> {
    let d = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("sent");
    fs::create_dir_all(&d).map_err(told)?;
    Ok(d)
}
/// The oldest go first once there are many.
fn thin(d: &Path, most: usize) {
    let mut all: Vec<_> = fs::read_dir(d).into_iter().flatten().flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
    all.sort();
    for (_, p) in all.iter().take(all.len().saturating_sub(most)) { let _ = fs::remove_file(p); }
}
/// Keeps what a Word file said when it was sent, to compare with what comes back.
#[tauri::command(async)]
pub fn sent_put(app: AppHandle, request: Request<'_>) -> Res<()> {
    let id = head(&request, "x-id")?;
    let InvokeBody::Raw(b) = request.body() else { return Err("Nothing to keep".into()) };
    if !one_id(&id) || b.len() > MOST { return Err("Nothing to keep".into()); }
    let d = kept(&app)?;
    put(&d.join(format!("{id}.json")), b)?;
    thin(&d, KEPT);
    Ok(())
}
/// Empty if there is no such copy.
#[tauri::command(async)]
pub fn sent_get(app: AppHandle, id: String) -> Res<Response> {
    if !one_id(&id) { return Ok(Response::new(Vec::new())); }
    Ok(Response::new(fs::read(kept(&app)?.join(format!("{id}.json"))).unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn unpacks_only_what_is_there() {
        let list = vec![("a.md".to_string(), 2), ("b.png".to_string(), 1)];
        assert_eq!(unpack(&list, b"xyz").unwrap()[1], ("b.png".to_string(), b"z".to_vec()));
        assert!(unpack(&list, b"xy").is_err() && unpack(&list, b"wxyz").is_err() && unpack(&[], b"").is_err());
        assert!(unpack(&[("a".into(), usize::MAX)], b"x").is_err());
    }
    #[test]
    fn saves_only_pictures_and_references_beside() {
        let d = std::env::temp_dir().join(format!("le-md-{}", std::process::id()));
        fs::create_dir_all(&d).unwrap();
        for ok in ["refs.bib", "figures/a.png", "b.JPG"] { assert!(beside(&d, ok).is_ok(), "{ok}"); }
        for no in ["../a.png", "a.bat", "C:/a.png", ".git/a.png", "a.png:b", "a.md", "a"] { assert!(beside(&d, no).is_err(), "{no}"); }
        write_all(&vec![(d.join("figures/a.png"), b"1".to_vec())]).unwrap();
        assert_eq!(fs::read(d.join("figures/a.png")).unwrap(), b"1");
        for i in 0..5 { fs::write(d.join(format!("{i}.json")), "x").unwrap(); }
        fs::remove_dir_all(d.join("figures")).unwrap();
        thin(&d, 3);
        assert_eq!(fs::read_dir(&d).unwrap().count(), 3);
        fs::remove_dir_all(d).unwrap();
    }
    #[test]
    fn ids() { assert!(one_id("0123456789abcdef0123456789abcdef")); for no in ["", "../x", "0123456789abcdef0123456789abcdeg", "0123"] { assert!(!one_id(no)); } }
}
