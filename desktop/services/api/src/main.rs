//! Starts the online service. Address from `TL_API_ADDR` (default `127.0.0.1:8787`).

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let addr = std::env::var("TL_API_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    eprintln!("Tempoloom online service on http://{addr}");
    axum::serve(listener, tl_api::router())
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
}
