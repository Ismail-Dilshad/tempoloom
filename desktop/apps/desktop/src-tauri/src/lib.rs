//! The desktop shell: one window showing the interface, and the commands the interface may call.
//! Commands are thin: they call the engine crates and return plain data (serde) to TypeScript.

mod ai;
mod brain;
mod commands;
mod export;
mod session;
mod speech;
mod teach;

use std::sync::Mutex;
use tauri::{Manager, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // Reopen the last project (or start one) before the window asks for it.
            let home = app.path().app_data_dir()?;
            app.manage::<commands::Shared>(Mutex::new(session::Session::start(&home)));
            app.manage(brain::Shared::open(&home));
            app.manage(export::Exporting::default());
            app.manage(speech::Listening::default());
            app.manage(teach::Teaching::default());
            app.manage(ai::Ai::open(&home));
            open_main_window(app.handle())?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::project_get,
            commands::project_new,
            commands::project_open,
            commands::project_save_copy,
            commands::project_recent,
            commands::project_rename,
            commands::media_import,
            commands::media_remove,
            commands::clip_add,
            commands::clip_remove,
            commands::edit,
            commands::media_preview,
            commands::media_missing,
            commands::cover_get,
            commands::cover_set,
            commands::cover_save,
            commands::frame_save,
            commands::subtitles_read,
            commands::subtitles_save,
            commands::media_freeze,
            commands::media_sound,
            commands::undo,
            commands::redo,
            export::export_start,
            export::export_cancel,
            speech::speech_status,
            speech::speech_transcribe,
            speech::speech_cancel,
            brain::brain_list,
            brain::brain_stats,
            brain::brain_add,
            brain::brain_update,
            brain::brain_remove,
            brain::brain_pause,
            brain::brain_reset,
            brain::brain_export,
            brain::brain_import,
            brain::brain_learn,
            teach::teach_link_info,
            teach::teach_study,
            teach::teach_edit,
            teach::teach_cancel,
            ai::ai_setup,
            ai::ai_settings_set,
            ai::ai_key_set,
            ai::ai_key_clear,
            ai::ai_status,
            ai::ai_chat,
            ai::ai_cancel,
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}

/// Opens the main window with the editor's top bar as its title bar, as editors like CapCut do.
/// macOS keeps its own traffic-light buttons over the bar; Windows and Linux drop the system title bar
/// and the interface draws the minimize, maximize and close buttons in the system's style.
fn open_main_window(app: &tauri::AppHandle) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .expect("tauri.conf.json defines the main window")
        .clone();
    let builder = WebviewWindowBuilder::from_config(app, &config)?;
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    #[cfg(not(target_os = "macos"))]
    let builder = builder.decorations(false);
    builder.build()?;
    Ok(())
}
