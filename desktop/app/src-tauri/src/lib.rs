//! The desktop shell: one window showing the interface, and the commands the interface may call.
//! Commands are thin: they call the engine crates and return plain data (serde) to TypeScript.

mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![commands::app_info])
        .run(tauri::generate_context!())
        .expect("Tempoloom could not start");
}
