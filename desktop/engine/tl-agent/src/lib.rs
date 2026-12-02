//! The AI side of the editor.
//!
//! - [`ServerCatalog`]: the MCP servers the app can connect to as a host (Blender, Chrome, search, the
//!   Tempoloom engine…), read from `mcp/servers.json`. Every server is off until the user turns it on.
//! - [`editor_tools`]: the editor's own actions offered to agents as MCP tools. Each tool becomes a
//!   `tl_commands::Command` with an agent origin, so an agent's edits mix with manual ones and can be undone.
//!
//! Step 1 defines the data; connecting (stdio JSON-RPC) and serving come with step 5.

pub mod chat;

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// What a server is for, so the UI can group them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Area {
    Editing,
    ThreeD,
    Browser,
    Search,
    Reach,
    Brain,
    Coding,
    Files,
}

/// One MCP server: the command that starts it (stdio transport) and whether the user turned it on.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Server {
    pub name: String,
    pub description: String,
    pub area: Area,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub enabled: bool,
    /// Free to use with no paid account (the app's rule: no paid generation services).
    #[serde(default = "yes")]
    pub free: bool,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ServerCatalog {
    pub servers: BTreeMap<String, Server>,
}

#[derive(Debug, thiserror::Error)]
pub enum CatalogError {
    #[error("mcp/servers.json is not valid: {0}")]
    Invalid(#[from] serde_json::Error),
    #[error("server {0} needs a paid service; only free servers can be listed")]
    Paid(String),
}

impl ServerCatalog {
    pub fn from_json(text: &str) -> Result<Self, CatalogError> {
        let catalog: ServerCatalog = serde_json::from_str(text)?;
        if let Some((id, _)) = catalog.servers.iter().find(|(_, s)| !s.free) {
            return Err(CatalogError::Paid(id.clone()));
        }
        Ok(catalog)
    }

    pub fn enabled(&self) -> impl Iterator<Item = (&String, &Server)> {
        self.servers.iter().filter(|(_, s)| s.enabled)
    }
}

/// An editor action offered to agents, with the JSON Schema of its input (as MCP tools describe themselves).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tool {
    pub name: &'static str,
    pub description: &'static str,
    pub input_schema: serde_json::Value,
}

/// The tools the editor offers to agents. Each maps to one `tl_commands::Command`.
pub fn editor_tools() -> Vec<Tool> {
    use serde_json::json;
    let num = json!({ "type": "number", "minimum": 0 });
    vec![
        Tool {
            name: "editor_add_clip",
            description: "Place media (or a text clip) on a track at a time.",
            input_schema: json!({ "type": "object", "required": ["track", "start", "dur"],
                "properties": { "track": { "type": "string" }, "start": num, "dur": num,
                    "media": { "type": "string" }, "text": { "type": "string" } } }),
        },
        Tool {
            name: "editor_trim_clip",
            description: "Change where a clip starts, how long it lasts and where it starts in its file.",
            input_schema: json!({ "type": "object", "required": ["id", "start", "dur"],
                "properties": { "id": { "type": "string" }, "start": num, "dur": num, "source_in": num } }),
        },
        Tool {
            name: "editor_move_clip",
            description: "Move a clip to another time or track.",
            input_schema: json!({ "type": "object", "required": ["id", "track", "start"],
                "properties": { "id": { "type": "string" }, "track": { "type": "string" }, "start": num } }),
        },
        Tool {
            name: "editor_remove_clip",
            description: "Remove a clip from the timeline.",
            input_schema: json!({ "type": "object", "required": ["id"], "properties": { "id": { "type": "string" } } }),
        },
        Tool {
            name: "editor_read_project",
            description: "Read the open project: tracks, clips, media and length.",
            input_schema: json!({ "type": "object", "properties": {} }),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_catalog_shipped_with_the_app() {
        let text = include_str!("../../../mcp/servers.json");
        let catalog = ServerCatalog::from_json(text).unwrap();
        assert!(catalog.servers.contains_key("tempoloom"));
        assert!(catalog.servers.values().all(|s| s.free));
        // off until the user turns each one on
        assert_eq!(catalog.enabled().count(), 0);
    }

    #[test]
    fn refuses_a_paid_server() {
        let text = r#"{"servers":{"gen":{"name":"Gen","description":"x","area":"editing","command":"x","free":false}}}"#;
        assert!(matches!(ServerCatalog::from_json(text), Err(CatalogError::Paid(id)) if id == "gen"));
    }

    #[test]
    fn every_editor_tool_has_a_unique_name_and_an_object_schema() {
        let tools = editor_tools();
        let mut names: Vec<_> = tools.iter().map(|t| t.name).collect();
        names.sort_unstable();
        names.dedup();
        assert_eq!(names.len(), tools.len());
        assert!(tools.iter().all(|t| t.input_schema["type"] == "object"));
    }
}
