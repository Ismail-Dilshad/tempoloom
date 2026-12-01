//! The contract between the desktop app and the online service (`services/api`).
//!
//! Plain serde types only, so the desktop app can depend on this crate without pulling in any server code.
//! Every route is under `/v{API_VERSION}`; changes are additive, and a breaking change means a new version.

use serde::{Deserialize, Serialize};

/// The API version in every route (`/v1/...`).
pub const API_VERSION: u32 = 1;

/// The routes, so the app and the service never disagree on a path.
pub mod routes {
    pub const HEALTH: &str = "/health";
    pub const LIBRARY: &str = "/v1/library";
}

/// `GET /health`: whether the service is up, and which version it runs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Health {
    pub status: String,
    pub version: String,
    pub api: u32,
}

/// What a library item is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LibraryKind {
    Template,
    Music,
    Sound,
    Effect,
    Font,
    Sticker,
}

/// `GET /v1/library`: one downloadable item (templates, music, effects…). Only free, licensed items.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LibraryItem {
    pub id: String,
    pub kind: LibraryKind,
    pub name: String,
    /// The licence the item is shared under (for example `CC0-1.0`), shown to the user.
    pub license: String,
}

/// The error body every route returns on failure.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApiError {
    pub code: String,
    pub message: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn library_items_use_lowercase_kinds_on_the_wire() {
        let item = LibraryItem {
            id: "m1".into(),
            kind: LibraryKind::Music,
            name: "Calm".into(),
            license: "CC0-1.0".into(),
        };
        let json = serde_json::to_string(&item).unwrap();
        assert!(json.contains("\"kind\":\"music\""));
        assert_eq!(serde_json::from_str::<LibraryItem>(&json).unwrap(), item);
    }

    #[test]
    fn routes_carry_the_api_version() {
        assert!(routes::LIBRARY.starts_with(&format!("/v{API_VERSION}/")));
    }
}
