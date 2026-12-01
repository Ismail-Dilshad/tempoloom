//! The optional online service. Editing never needs it: the desktop app works fully offline (ADR 0004).
//! When the user signs in, the app can use it for accounts, project sync, the free template and music
//! library, and heavy AI jobs that run on the AI worker.
//!
//! Step 7 adds accounts (Postgres), file storage (S3-compatible) and the job queue for the AI worker.
//! Now it answers `/health` and an empty library, with the types from `tl-cloud-api`.

use axum::{Json, Router, routing::get};
use tl_cloud_api::{API_VERSION, Health, LibraryItem, routes};

/// Every route of the service.
pub fn router() -> Router {
    Router::new()
        .route(routes::HEALTH, get(health))
        .route(routes::LIBRARY, get(library))
}

async fn health() -> Json<Health> {
    Json(Health {
        status: "ok".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        api: API_VERSION,
    })
}

async fn library() -> Json<Vec<LibraryItem>> {
    Json(Vec::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::{Request, StatusCode};
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    async fn get_json(path: &str) -> (StatusCode, serde_json::Value) {
        let response = router()
            .oneshot(Request::get(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        (
            status,
            serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
        )
    }

    #[tokio::test]
    async fn health_reports_the_api_version() {
        let (status, body) = get_json(routes::HEALTH).await;
        assert_eq!(status, StatusCode::OK);
        let health: Health = serde_json::from_value(body).unwrap();
        assert_eq!((health.status.as_str(), health.api), ("ok", API_VERSION));
    }

    #[tokio::test]
    async fn library_starts_empty_and_unknown_routes_are_404() {
        let (status, body) = get_json(routes::LIBRARY).await;
        assert_eq!((status, body), (StatusCode::OK, serde_json::json!([])));
        assert_eq!(get_json("/v1/nothing").await.0, StatusCode::NOT_FOUND);
    }
}
