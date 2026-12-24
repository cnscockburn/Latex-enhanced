#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod git;
mod sent;
mod spare;
mod tex;
mod trust;

use tauri::{webview::NewWindowResponse, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_window_state::StateFlags;

/// Shows the window once the paper is drawn, so it never flashes up empty.
#[tauri::command]
fn dressed(window: WebviewWindow, title: String, dark: bool) {
    let _ = window.set_title(&title);
    let _ = window.set_theme(Some(if dark { Theme::Dark } else { Theme::Light }));
    if !window.is_visible().unwrap_or(true) {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() & !StateFlags::VISIBLE).build())
        .manage(files::Known::default())
        .manage(tex::Press::default())
        .manage(tex::Pen::default())
        .manage(trust::Trusted::default())
        .manage(spare::Held::default())
        .manage(sent::Waiting::default())
        .setup(|app| {
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Latex-enhanced")
                .inner_size(1380.0, 900.0)
                .min_inner_size(480.0, 420.0)
                .visible(false)
                // The page handles files dropped on it itself.
                .disable_drag_drop_handler()
                // The window only ever shows the editor. Links to articles open in the browser.
                .on_navigation(|url| matches!(url.host_str(), Some("tauri.localhost")) || (cfg!(debug_assertions) && url.host_str() == Some("localhost")))
                .on_new_window(|url, _| {
                    if matches!(url.scheme(), "https" | "http") {
                        let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            files::load(app.handle());
            trust::load(app.handle());
            tex::tidy(app.handle());
            // If the page fails to start, show the window anyway.
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(6));
                if !window.is_visible().unwrap_or(true) {
                    let _ = window.show();
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            dressed, trust::trust, files::choose_folder, files::choose_file, files::new_home, files::choose_home, files::new_folder, files::save_as, files::recents, files::remember, files::asked, files::read, files::write, files::add, files::remove, files::stamp, files::list,
            git::git_status, git::git_log, git::git_version, git::git_blob, git::git_commit, git::git_init, git::git_identity, git::git_remote, git::git_fetch, git::git_merge, git::git_join, git::git_past, git::git_between, git::git_milestones, git::git_mark, git::git_unmark, git::git_push,
            spare::spare_get, spare::spare_put, spare::spare_drop,
            tex::tex_make, tex::tex_stop, tex::tex_read, tex::tex_save, tex::tex_draw, tex::save_zip, tex::save_word, tex::open_saved,
            sent::save_markdown, sent::replace_beside, sent::sent_put, sent::sent_get
        ])
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}
