//! Some papers bring code of their own: git settings that name programs, LuaLaTeX, and biber's rules.
//! None of it runs until the person says they trust the folder, in a window the page can't answer for them.
use crate::files::{folder, put, told, Res};
use std::{collections::HashSet, fs, path::{Path, PathBuf}, sync::Mutex};
use tauri::{AppHandle, Manager, WebviewWindow};

/// What a command answers when it needs the person's trust first.
pub const NEEDED: &str = "NEEDS_TRUST";
#[derive(Default)]
pub struct Trusted(Mutex<HashSet<String>>);

fn store(app: &AppHandle) -> Option<PathBuf> { app.path().app_config_dir().ok().map(|d| d.join("trusted.json")) }
pub fn load(app: &AppHandle) {
    let list: Vec<String> = store(app).and_then(|p| fs::read(p).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    app.state::<Trusted>().0.lock().unwrap().extend(list);
}
pub fn is(app: &AppHandle, dir: &str) -> bool { app.state::<Trusted>().0.lock().unwrap().contains(dir) }
/// Only for a folder the person has just agreed to, or that this app has just made.
pub fn add(app: &AppHandle, dir: &str) -> Res<()> {
    let state = app.state::<Trusted>();
    let mut all = state.0.lock().unwrap();
    all.insert(dir.into());
    let mut list: Vec<&String> = all.iter().collect();
    list.sort();
    let at = store(app).ok_or("the settings folder couldn’t be found")?;
    fs::create_dir_all(at.parent().unwrap()).map_err(told)?;
    put(&at, &serde_json::to_vec_pretty(&list).map_err(|e| e.to_string())?)
}
/// Asks in a Windows dialog. Enter, Esc, closing it and any failure all mean no: only pressing the button itself is a yes.
#[cfg(windows)]
fn agreed(window: &WebviewWindow, name: &str, words: &str) -> bool {
    use windows_sys::Win32::UI::Controls::{TaskDialogIndirect, TASKDIALOGCONFIG, TASKDIALOG_BUTTON, TDF_ALLOW_DIALOG_CANCELLATION, TDF_POSITION_RELATIVE_TO_WINDOW, TD_WARNING_ICON};
    const TRUST: i32 = 1000;
    const NOT_NOW: i32 = 1001;
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (title, lead, words, yes, no) = (wide("Latex-enhanced"), wide(&format!("Trust “{name}”?")), wide(words), wide("Trust this folder"), wide("Not now"));
    let buttons = [TASKDIALOG_BUTTON { nButtonID: TRUST, pszButtonText: yes.as_ptr() }, TASKDIALOG_BUTTON { nButtonID: NOT_NOW, pszButtonText: no.as_ptr() }];
    let mut pressed = NOT_NOW;
    // Everything the dialog points at lives until it has closed.
    unsafe {
        let mut c: TASKDIALOGCONFIG = std::mem::zeroed();
        c.cbSize = std::mem::size_of::<TASKDIALOGCONFIG>() as u32;
        c.hwndParent = window.hwnd().map_or(std::ptr::null_mut(), |h| h.0 as _);
        c.dwFlags = TDF_ALLOW_DIALOG_CANCELLATION | TDF_POSITION_RELATIVE_TO_WINDOW;
        c.pszWindowTitle = title.as_ptr();
        c.pszMainInstruction = lead.as_ptr();
        c.pszContent = words.as_ptr();
        c.Anonymous1.pszMainIcon = TD_WARNING_ICON;
        c.cButtons = buttons.len() as u32;
        c.pButtons = buttons.as_ptr();
        c.nDefaultButton = NOT_NOW;
        TaskDialogIndirect(&c, &mut pressed, std::ptr::null_mut(), std::ptr::null_mut()) == 0 && pressed == TRUST
    }
}
#[cfg(not(windows))]
fn agreed(_: &WebviewWindow, _: &str, _: &str) -> bool { false }
#[tauri::command(async)]
pub fn trust(app: AppHandle, window: WebviewWindow, dir: String) -> Res<bool> {
    let d = folder(&app, &dir)?;
    if is(&app, &dir) { return Ok(true); }
    let name = d.file_name().map_or_else(|| dir.clone(), |n| n.to_string_lossy().to_string());
    let yes = agreed(&window, &name, &format!("This paper can run programs on your computer, through its git settings, LuaLaTeX or biber. They could read, change or send your files.\n\nOnly trust it if you made it or know who did.\n\n{dir}"));
    if yes { add(&app, &dir)?; }
    Ok(yes)
}

/// Git settings that only describe a repository. Any other one kept in the folder itself may name a program, so it is asked about.
fn plain(key: &str) -> bool {
    let k = key.to_lowercase();
    let (Some((top, _)), Some((_, last))) = (k.split_once('.'), k.rsplit_once('.')) else { return false };
    match top {
        "core" => ["repositoryformatversion", "filemode", "bare", "logallrefupdates", "symlinks", "ignorecase", "autocrlf", "eol", "safecrlf", "precomposeunicode", "longpaths", "quotepath"].contains(&last) && k.matches('.').count() == 1,
        "extensions" => ["objectformat", "refstorage", "worktreeconfig"].contains(&last),
        "remote" => ["url", "pushurl", "fetch", "prune", "tagopt", "gh-resolved"].contains(&last),
        "submodule" => ["url", "active"].contains(&last),
        "user" => ["name", "email", "signingkey"].contains(&last),
        "commit" | "tag" => last == "gpgsign",
        "branch" | "pull" | "push" | "fetch" | "gc" | "color" | "advice" | "init" | "gui" => true,
        "merge" => last == "conflictstyle" || last == "ff",
        _ => false,
    }
}
/// Whether any of git's settings for this folder, given as `scope NUL key NUL`, could run something.
pub fn settings_run(list: &str) -> bool { list.split('\0').collect::<Vec<_>>().chunks(2).any(|c| c.len() == 2 && !matches!(c[0], "system" | "global" | "command") && !plain(c[1])) }

fn away(p: &str) -> bool { p.trim_start().starts_with("//") || p.trim_start().starts_with("\\\\") }
/// Looks at a repository without starting git: whether it has hooks, or leads to another computer.
pub fn files_run(dir: &Path) -> bool {
    let Some(at) = dir.ancestors().map(|d| d.join(".git")).find(|p| p.exists()) else { return false };
    let words = |p: PathBuf| fs::read(p).map(|b| String::from_utf8_lossy(&b).to_string()).unwrap_or_default();
    let mut real = at.clone();
    if at.is_file() {
        let t = words(at.clone());
        let to = t.trim().strip_prefix("gitdir:").unwrap_or("").trim().to_string();
        if to.is_empty() || away(&to) { return true; }
        real = at.with_file_name("").join(to);
    }
    let shared = words(real.join("commondir"));
    if away(&shared) { return true; }
    let home = if shared.trim().is_empty() { real } else { real.join(shared.trim()) };
    if words(home.join("objects/info/alternates")).lines().any(away) { return true; }
    fs::read_dir(home.join("hooks")).into_iter().flatten().flatten().any(|e| !e.file_name().to_string_lossy().ends_with(".sample"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn knows_plain_settings() {
        for k in ["core.bare", "core.ignorecase", "remote.origin.url", "remote.origin.fetch", "branch.feat/a.b.merge", "user.email"] { assert!(plain(k), "{k}"); }
        for k in ["core.fsmonitor", "core.sshCommand", "core.hooksPath", "core.worktree", "filter.x.clean", "gpg.program", "log.showSignature", "include.path", "includeIf.gitdir:x.path", "credential.helper", "credential.https://x.helper", "remote.origin.uploadpack", "remote.origin.vcs", "remote.origin.promisor", "diff.external", "merge.x.driver", "protocol.ext.allow", "url.ext::sh.insteadOf", "lfs.customtransfer.x.path", "alias.status", "core.x.bare", "x"] { assert!(!plain(k), "{k}"); }
        assert!(!settings_run("system\0filter.lfs.clean\0global\0core.pager\0local\0core.bare\0"));
        assert!(settings_run("local\0core.bare\0worktree\0filter.x.clean\0"));
    }
}
