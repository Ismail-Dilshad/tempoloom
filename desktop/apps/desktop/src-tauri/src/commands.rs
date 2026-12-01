//! Commands the interface can call (`invoke("app_info")` in TypeScript).
//! Step 1 has one: what the engine is, so the status bar can show the interface is connected.

use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: &'static str,
    pub project_format: u32,
    pub editor_tools: usize,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        project_format: tl_project::FORMAT_VERSION,
        editor_tools: tl_agent::editor_tools().len(),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn reports_the_engine() {
        let info = super::app_info();
        assert_eq!(info.project_format, tl_project::FORMAT_VERSION);
        assert!(info.editor_tools > 0);
    }
}
