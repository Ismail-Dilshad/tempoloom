//! Ask AI's answers (Settings → AI Models chooses who answers). Ollama on this computer by default; Claude when the
//! user picks it and gives their own API key, which is kept in the system's credential store (Windows
//! Credential Manager) and never handed back to the window. Each message is answered with the brain's recall
//! for it and the project as it is in the session; the answer streams to the window as `ai-piece` events and
//! ends with `ai-done` (what the brain lent it, or why it failed). Answers can be stopped.

use crate::brain;
use crate::commands::Shared as Session;
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::json;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Emitter, State};
use tl_agent::chat::{
    self, AiSettings, ApiProtocol, ClaudeStream, Context, Known, LocalModel, Piece, Provider, Role, Turn,
};

type Answer<T> = Result<T, String>;

/// Where the key is kept in the credential store.
const KEY_SERVICE: &str = "CuteCut";
const KEY_USER: &str = "anthropic-api-key";
/// What the brain lends a message: at most this many items, this many of them the user's own rules first.
const RECALL: usize = 8;
const RECALL_MINE: usize = 4;

/// The AI's settings and the answers being written.
pub struct Ai {
    file: PathBuf,
    settings: Mutex<AiSettings>,
    running: Mutex<HashMap<String, tauri::async_runtime::JoinHandle<()>>>,
    http: reqwest::Client,
}

impl Ai {
    pub fn open(home: &Path) -> Self {
        #[cfg(windows)]
        if let Ok(store) = windows_native_keyring_store::Store::new() {
            keyring_core::set_default_store(store);
        }
        let file = home.join("ai.json");
        let settings = std::fs::read_to_string(&file)
            .ok()
            .and_then(|t| serde_json::from_str::<AiSettings>(&t).ok())
            .unwrap_or_default()
            .cleaned();
        let http = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(8))
            // a local model can take a minute to load before its first word
            .read_timeout(Duration::from_secs(240))
            .build()
            .unwrap_or_default();
        Ai {
            file,
            settings: Mutex::new(settings),
            running: Mutex::default(),
            http,
        }
    }

    fn settings(&self) -> AiSettings {
        self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

fn api_base(input: &str) -> Answer<String> {
    let url = reqwest::Url::parse(input.trim()).map_err(|_| "Enter a valid API base URL.".to_string())?;
    let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || (url.scheme() == "http" && local))
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "Use an HTTPS API base URL, or HTTP on localhost, without credentials or query parameters."
                .into(),
        );
    }
    Ok(url.as_str().trim_end_matches('/').to_string())
}

fn key_entry(endpoint: Option<&str>) -> Answer<keyring_core::Entry> {
    let account = match endpoint {
        Some(base) => format!("compatible:{}", api_base(base)?),
        None => KEY_USER.into(),
    };
    keyring_core::Entry::new(KEY_SERVICE, &account)
        .map_err(|_| "This computer's credential store is not available.".to_string())
}

fn local_ollama_url(input: &str) -> Answer<String> {
    let base = api_base(input)?;
    let url = reqwest::Url::parse(&base).map_err(|_| "Invalid Ollama URL.".to_string())?;
    if url.scheme() != "http"
        || !matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        || url.port().is_none()
    {
        return Err("Enter the local Ollama address with its port, such as http://127.0.0.1:11434.".into());
    }
    Ok(base)
}

/// The Claude key, if one is kept.
fn key(endpoint: Option<&str>) -> Option<String> {
    key_entry(endpoint)
        .ok()?
        .get_password()
        .ok()
        .filter(|k| !k.trim().is_empty())
}

/// The settings, and whether a Claude key is kept (never the key itself).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSetup {
    pub settings: AiSettings,
    pub key_set: bool,
    pub api_key_set: bool,
    pub connected_endpoints: Vec<String>,
    pub claude_models: Vec<(String, String)>,
}

#[tauri::command]
pub fn ai_setup(ai: State<'_, Ai>) -> AiSetup {
    let settings = ai.settings();
    let mut endpoints: Vec<_> = settings.connections.values().map(|c| c.base.clone()).collect();
    endpoints.push(settings.api_base.clone());
    endpoints.sort();
    endpoints.dedup();
    endpoints.retain(|base| key(Some(base)).is_some());
    AiSetup {
        key_set: key(None).is_some(),
        api_key_set: endpoints.contains(&settings.api_base),
        connected_endpoints: endpoints,
        settings,
        claude_models: chat::CLAUDE_MODELS
            .iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect(),
    }
}

#[tauri::command]
pub fn ai_settings_set(ai: State<'_, Ai>, settings: AiSettings) -> Answer<AiSettings> {
    let ollama_url = local_ollama_url(&settings.ollama_url)?;
    let mut settings = settings.cleaned();
    settings.ollama_url = ollama_url;
    if !settings.api_base.is_empty() {
        settings.api_base = api_base(&settings.api_base)?;
    }
    settings.api_model = settings.api_model.trim().to_string();
    for connection in settings.connections.values_mut() {
        connection.base = api_base(&connection.base)?;
        connection.model = connection.model.trim().to_string();
    }
    let mut current = ai.settings.lock().unwrap_or_else(|e| e.into_inner());
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&ai.file, text).map_err(|e| format!("Could not save the AI settings: {e}"))?;
    *current = settings.clone();
    Ok(settings)
}

/// Keeps the user's Claude key in the credential store (checked for its shape only; the first answer tests it).
#[tauri::command]
pub fn ai_key_set(key: String, endpoint: Option<String>) -> Answer<()> {
    let key = key.trim();
    if key.is_empty() || key.chars().any(char::is_whitespace) {
        return Err("Enter an API key without spaces.".into());
    }
    if endpoint.is_none() && (!key.starts_with("sk-ant-") || key.len() < 20) {
        return Err("That does not look like an Anthropic API key (it starts with sk-ant-).".into());
    }
    key_entry(endpoint.as_deref())?
        .set_password(key)
        .map_err(|_| "Could not keep the key in this computer's credential store.".to_string())
}

#[tauri::command]
pub fn ai_key_clear(endpoint: Option<String>) -> Answer<()> {
    match key_entry(endpoint.as_deref())?.delete_credential() {
        Ok(()) | Err(keyring_core::Error::NoEntry) => Ok(()),
        Err(_) => Err("Could not remove the key from this computer's credential store.".into()),
    }
}

/// Who would answer now, and whether they can.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatus {
    pub provider: Provider,
    pub ready: bool,
    /// The model that answers.
    pub model: Option<String>,
    /// The conversation stays on this computer.
    pub local: bool,
    /// What to do when it is not ready.
    pub problem: Option<String>,
    /// Ollama's models, for Settings → AI Models.
    pub models: Vec<LocalModel>,
}

async fn ollama_models(http: &reqwest::Client, url: &str) -> Answer<Vec<LocalModel>> {
    let url = local_ollama_url(url)?;
    let tags: serde_json::Value = http
        .get(format!("{url}/api/tags"))
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .map_err(|_| {
            "Ollama isn't running on this computer. Start Ollama, or choose Claude in Settings → AI Models."
                .to_string()
        })?
        .error_for_status()
        .map_err(|_| "Ollama could not list its models. Check the local address.".to_string())?
        .json()
        .await
        .map_err(|_| "Ollama answered in a way CuteCut doesn't understand.".to_string())?;
    Ok(chat::local_models(&tags))
}

fn authorised(req: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
    match token {
        Some(token) => req.bearer_auth(token),
        None => req,
    }
}

async fn api_models(http: &reqwest::Client, base: &str) -> Answer<Vec<LocalModel>> {
    let base = api_base(base)?;
    let response = authorised(http.get(format!("{base}/models")), key(Some(&base)).as_deref())
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|_| "Could not reach the model endpoint.".to_string())?;
    if matches!(response.status().as_u16(), 404 | 405) {
        return Ok(vec![]); // Some chat servers require a manually supplied model ID.
    }
    if !response.status().is_success() {
        return Err(format!(
            "Model discovery returned HTTP {}. Check the URL and API key.",
            response.status().as_u16()
        ));
    }
    let body: serde_json::Value = response
        .json()
        .await
        .map_err(|_| "Invalid model list.".to_string())?;
    let rows = body["data"].as_array().ok_or("Expected a model list in data.")?;
    let mut ids: Vec<_> = rows
        .iter()
        .filter_map(|r| r["id"].as_str())
        .filter(|id| !id.is_empty())
        .collect();
    ids.sort_unstable();
    ids.dedup();
    Ok(ids
        .into_iter()
        .map(|id| LocalModel {
            name: id.into(),
            cloud: false,
            size: None,
            about: String::new(),
        })
        .collect())
}

async fn claude_models(http: &reqwest::Client, token: &str) -> Answer<Vec<LocalModel>> {
    let mut models = Vec::new();
    let mut after = String::new();
    loop {
        let mut url = reqwest::Url::parse("https://api.anthropic.com/v1/models").expect("constant URL");
        if !after.is_empty() {
            url.query_pairs_mut().append_pair("after_id", &after);
        }
        let request = http
            .get(url)
            .header("x-api-key", token)
            .header("anthropic-version", chat::CLAUDE_VERSION)
            .timeout(Duration::from_secs(10));
        let response = request
            .send()
            .await
            .map_err(|_| "Could not reach Anthropic.".to_string())?;
        if !response.status().is_success() {
            return Err(format!(
                "Anthropic rejected model discovery (HTTP {}). Check your API key.",
                response.status().as_u16()
            ));
        }
        let body: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "Invalid Anthropic model list.".to_string())?;
        let rows = body["data"]
            .as_array()
            .ok_or("Expected an Anthropic model list.")?;
        models.extend(rows.iter().filter_map(|row| {
            Some(LocalModel {
                name: row["id"].as_str()?.into(),
                about: row["display_name"].as_str().unwrap_or_default().into(),
                cloud: false,
                size: None,
            })
        }));
        if body["has_more"].as_bool() != Some(true) {
            return Ok(models);
        }
        let next = body["last_id"]
            .as_str()
            .filter(|id| !id.is_empty() && *id != after)
            .ok_or("Invalid Anthropic model pagination.")?;
        after = next.to_string();
    }
}

#[tauri::command]
pub async fn ai_status(
    ai: State<'_, Ai>,
    provider: Option<Provider>,
    connection: Option<String>,
) -> Answer<AiStatus> {
    let mut s = ai.settings();
    if let Some(provider) = provider {
        s.provider = provider;
        if let Some(connection) = connection {
            s.api_connection = connection;
        }
    }
    match s.provider {
        Provider::Compatible => {
            let selected = s.active_api();
            let list = api_models(&ai.http, &selected.base).await;
            let (models, problem) = match list {
                Ok(models) if !selected.model.is_empty() => (models, None),
                Ok(models) if models.is_empty() => (
                    models,
                    Some("This endpoint did not list models. Enter its chat model ID.".into()),
                ),
                Ok(models) => (models, Some("Choose a chat model from this endpoint.".into())),
                Err(e) => (vec![], Some(e)),
            };
            Ok(AiStatus {
                provider: s.provider,
                ready: problem.is_none(),
                model: (!selected.model.is_empty()).then_some(selected.model),
                local: false,
                problem,
                models,
            })
        }
        Provider::Claude => {
            let result = match key(None) {
                None => Err("Add your Anthropic API key in Settings → AI Models.".into()),
                Some(token) => claude_models(&ai.http, &token).await,
            };
            let (models, problem) = match result {
                Ok(models) => (models, None),
                Err(problem) => (vec![], Some(problem)),
            };
            let model = models
                .iter()
                .find(|m| m.name == s.claude_model && !m.about.is_empty())
                .map(|m| m.about.clone())
                .or_else(|| {
                    chat::CLAUDE_MODELS
                        .iter()
                        .find(|(id, _)| *id == s.claude_model)
                        .map(|(_, name)| name.to_string())
                })
                .unwrap_or(s.claude_model);
            Ok(AiStatus {
                provider: s.provider,
                ready: problem.is_none(),
                model: Some(model),
                local: false,
                problem,
                models,
            })
        }
        Provider::Ollama => match ollama_models(&ai.http, &s.ollama_url).await {
            Err(e) => Ok(AiStatus {
                provider: s.provider,
                ready: false,
                model: None,
                local: true,
                problem: Some(e),
                models: vec![],
            }),
            Ok(models) => {
                let chosen = (!s.ollama_model.is_empty() && models.iter().any(|m| m.name == s.ollama_model))
                    .then(|| s.ollama_model.clone())
                    .or_else(|| chat::pick_model(&models));
                let local = chosen
                    .as_ref()
                    .is_none_or(|c| models.iter().any(|m| &m.name == c && !m.cloud));
                Ok(AiStatus {
                    provider: s.provider,
                    ready: chosen.is_some(),
                    problem: chosen.is_none().then(|| {
                        "No model is installed in Ollama. Install one (for example qwen2.5:7b) and choose it in Settings → AI Models.".to_string()
                    }),
                    model: chosen,
                    local,
                    models,
                })
            }
        },
    }
}

/// An item the brain lent an answer, as the window shows it.
#[derive(Debug, Clone, Serialize)]
pub struct Used {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
struct Done {
    id: String,
    error: Option<String>,
    used: Vec<Used>,
}

/// Who answers now, with what (from Settings → AI Models).
async fn target(ai: &Ai) -> Answer<Target> {
    let settings = ai.settings();
    Ok(match settings.provider {
        Provider::Compatible => {
            let selected = settings.active_api();
            let base = api_base(&selected.base)?;
            if selected.model.is_empty() {
                return Err("Choose a model in Settings → AI Models.".into());
            }
            Target::Compatible {
                key: key(Some(&base)),
                base,
                model: selected.model,
                protocol: selected.protocol,
            }
        }
        Provider::Claude => Target::Claude {
            model: settings.claude_model.clone(),
            key: key(None).ok_or("Add your Anthropic API key in Settings → AI Models.")?,
        },
        Provider::Ollama => {
            let models = ollama_models(&ai.http, &settings.ollama_url).await?;
            let model = (!settings.ollama_model.is_empty()
                && models.iter().any(|m| m.name == settings.ollama_model))
            .then(|| settings.ollama_model.clone())
            .or_else(|| chat::pick_model(&models))
            .ok_or("No model is installed in Ollama. Choose one in Settings → AI Models.")?;
            Target::Ollama {
                url: settings.ollama_url.clone(),
                model,
            }
        }
    })
}

impl Target {
    /// The model's name, for people.
    fn model(&self) -> &str {
        match self {
            Target::Compatible { model, .. }
            | Target::Ollama { model, .. }
            | Target::Claude { model, .. } => model,
        }
    }
}

/// How long one whole answer for the brain may take.
const WRITE_LIMIT: Duration = Duration::from_secs(120);

/// One whole answer to one message, with the model that wrote it (for the brain's teaching, which reads the
/// answer as a whole rather than showing it as it comes).
pub(crate) async fn write(ai: &Ai, system: &str, message: &str) -> Answer<(String, String)> {
    let target = target(ai).await?;
    let turns = [Turn {
        role: Role::User,
        text: message.to_string(),
    }];
    let mut text = String::new();
    tokio::time::timeout(
        WRITE_LIMIT,
        stream(&ai.http, &target, system, &turns, |piece| text.push_str(&piece)),
    )
    .await
    .map_err(|_| "The AI took too long to answer.".to_string())??;
    Ok((text, target.model().to_string()))
}

/// Answers the conversation's last message (a stream of `ai-piece` events, then `ai-done`). `id` names the
/// answer for its events and for Stop; `references` are what the user pointed at, in words.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn ai_chat(
    app: tauri::AppHandle,
    ai: State<'_, Ai>,
    b: State<'_, brain::Shared>,
    session: State<'_, Session>,
    id: String,
    turns: Vec<Turn>,
    references: Vec<String>,
    selection: Vec<String>,
    playhead: f64,
) -> Answer<()> {
    let turns = chat::history(&turns);
    let question = turns
        .iter()
        .rev()
        .find(|t| t.role == Role::User)
        .map(|t| t.text.clone())
        .ok_or("Write a message first.")?;
    let target = target(&ai).await?;
    // what it is told
    let known = b.recall(&question, RECALL, RECALL_MINE)?;
    let used: Vec<Used> = known
        .iter()
        .map(|k| Used {
            id: k.id.clone(),
            title: k.title.clone(),
        })
        .collect();
    let project = {
        let s = session.lock().unwrap_or_else(|e| e.into_inner());
        chat::project_summary(&s.snapshot().project, &selection, playhead)
    };
    let system = chat::system_prompt(&Context {
        project,
        references,
        known: known
            .into_iter()
            .map(|k| Known {
                yours: k.source != tl_brain::Source::Starter,
                id: k.id,
                title: k.title,
                body: k.body,
            })
            .collect(),
    });
    let http = ai.http.clone();
    let events = app.clone();
    let answer_id = id.clone();
    let task = tauri::async_runtime::spawn(async move {
        let error = stream(&http, &target, &system, &turns, |text| {
            let _ = events.emit("ai-piece", json!({ "id": answer_id, "text": text }));
        })
        .await
        .err();
        let _ = events.emit(
            "ai-done",
            Done {
                id: answer_id.clone(),
                error,
                used,
            },
        );
        if let Some(ai) = tauri::Manager::try_state::<Ai>(&events) {
            ai.running
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&answer_id);
        }
    });
    ai.running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(id, task);
    Ok(())
}

/// Stops an answer being written (what was written stays).
#[tauri::command]
pub fn ai_cancel(app: tauri::AppHandle, ai: State<'_, Ai>, id: String) {
    if let Some(task) = ai.running.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
        task.abort();
        let _ = app.emit(
            "ai-done",
            Done {
                id,
                error: None,
                used: vec![],
            },
        );
    }
}

enum Target {
    Compatible {
        base: String,
        model: String,
        key: Option<String>,
        protocol: ApiProtocol,
    },
    Ollama {
        url: String,
        model: String,
    },
    Claude {
        model: String,
        key: String,
    },
}

/// Sends the request and hands each piece of the answer to `piece` as it comes.
async fn stream(
    http: &reqwest::Client,
    target: &Target,
    system: &str,
    turns: &[Turn],
    mut piece: impl FnMut(String),
) -> Answer<()> {
    let res = match target {
        Target::Compatible {
            base,
            model,
            key,
            protocol,
        } => {
            let mut messages: Vec<_> = turns
                .iter()
                .map(|t| json!({"role":t.role,"content":t.text}))
                .collect();
            let (endpoint, body) = match protocol {
                ApiProtocol::ChatCompletions => {
                    messages.insert(0, json!({"role":"system","content":system}));
                    (
                        "chat/completions",
                        json!({"model":model,"messages":messages,"stream":true}),
                    )
                }
                ApiProtocol::Responses => (
                    "responses",
                    json!({"model":model,"instructions":system,"input":messages,"stream":true,"store":false}),
                ),
            };
            authorised(http.post(format!("{base}/{endpoint}")), key.as_deref())
                .json(&body)
                .send()
                .await
                .map_err(|_| "Could not reach the chat endpoint.".to_string())?
        }
        Target::Ollama { url, model } => http
            .post(format!("{url}/api/chat"))
            .json(&chat::ollama_request(model, system, turns))
            .send()
            .await
            .map_err(|_| "Could not reach Ollama. Is it still running?".to_string())?,
        Target::Claude { model, key } => http
            .post(chat::CLAUDE_URL)
            .header("x-api-key", key)
            .header("anthropic-version", chat::CLAUDE_VERSION)
            .header("anthropic-beta", chat::CLAUDE_FALLBACK_BETA)
            .json(&chat::claude_request(model, system, turns))
            .send()
            .await
            .map_err(|_| "Could not reach Claude. Check your internet connection.".to_string())?,
    };
    let status = res.status().as_u16();
    if !res.status().is_success() {
        let body = res.text().await.unwrap_or_default();
        return Err(match target {
            Target::Compatible { .. } => {
                format!("The chat endpoint rejected this request (HTTP {status}). Check the model and key.")
            }
            Target::Claude { .. } => chat::claude_failure(status, &body),
            Target::Ollama { model, .. } => serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| v["error"].as_str().map(str::to_string))
                .unwrap_or_else(|| format!("Ollama could not answer with {model} ({status}).")),
        });
    }
    let mut claude = ClaudeStream::default();
    let mut finished = false;
    let mut bytes = res.bytes_stream();
    let mut buf: Vec<u8> = vec![];
    while let Some(chunk) = bytes.next().await {
        let chunk = chunk.map_err(|_| "The answer stopped coming. Try again.".to_string())?;
        buf.extend_from_slice(&chunk);
        while let Some(end) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=end).collect();
            let line = String::from_utf8_lossy(&line);
            let got = match target {
                Target::Compatible { .. } => compatible_piece(&line, &mut finished),
                Target::Ollama { .. } => chat::ollama_piece(&line),
                Target::Claude { .. } => claude.line(line.trim_end()),
            };
            match got {
                Some(Piece::Text(t)) => piece(t),
                Some(Piece::Done) => return Ok(()),
                Some(Piece::Failed(why)) => return Err(why),
                None => {}
            }
        }
    }
    if matches!(target, Target::Compatible { .. }) && !finished {
        return Err("The endpoint closed the answer before it finished.".into());
    }
    Ok(())
}

fn compatible_piece(line: &str, finished: &mut bool) -> Option<Piece> {
    let data = line.trim().strip_prefix("data:")?.trim();
    if data == "[DONE]" {
        return Some(Piece::Done);
    }
    let event: serde_json::Value = serde_json::from_str(data).ok()?;
    match event["type"].as_str() {
        Some("response.output_text.delta" | "response.refusal.delta") => {
            return event["delta"].as_str().map(|s| Piece::Text(s.into()));
        }
        Some("response.completed") => return Some(Piece::Done),
        Some("response.failed" | "response.incomplete" | "error") => {
            return Some(Piece::Failed(
                "The endpoint could not complete the answer.".into(),
            ));
        }
        _ => {}
    }
    if event.get("error").is_some() {
        return Some(Piece::Failed("The endpoint stopped the answer.".into()));
    }
    if event["choices"][0]["finish_reason"].is_string() {
        *finished = true;
    }
    event["choices"][0]["delta"]["content"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(|s| Piece::Text(s.into()))
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn compatible_model_discovery_and_chat() {
        use super::*;
        use std::io::{BufRead, BufReader, Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            for chat in [false, true] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut request = String::new();
                reader.read_line(&mut request).unwrap();
                assert!(request.starts_with(if chat {
                    "POST /v1/chat/completions "
                } else {
                    "GET /v1/models "
                }));
                let mut length = 0;
                loop {
                    let mut line = String::new();
                    reader.read_line(&mut line).unwrap();
                    if line.trim().is_empty() {
                        break;
                    }
                    if let Some(n) = line.to_lowercase().strip_prefix("content-length:") {
                        length = n.trim().parse().unwrap();
                    }
                }
                if chat {
                    let mut raw = vec![0; length];
                    reader.read_exact(&mut raw).unwrap();
                    let body: serde_json::Value = serde_json::from_slice(&raw).unwrap();
                    assert_eq!(body["model"], "test-model");
                    assert_eq!(body["messages"][1]["content"], "Hello");
                }
                let (mime, body) = if chat {
                    (
                        "text/event-stream",
                        "data: {\"choices\":[{\"delta\":{\"content\":\"Hello back\"}}]}\n\ndata: [DONE]\n\n",
                    )
                } else {
                    ("application/json", "{\"data\":[{\"id\":\"test-model\"}]}")
                };
                write!(socket, "HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Type: {mime}\r\nContent-Length: {}\r\n\r\n{body}", body.len()).unwrap();
            }
        });
        let http = reqwest::Client::builder().no_proxy().build().unwrap();
        tauri::async_runtime::block_on(async {
            let models = api_models(&http, &base).await.unwrap();
            assert_eq!(models[0].name, "test-model");
            let target = Target::Compatible {
                base,
                model: models[0].name.clone(),
                key: None,
                protocol: ApiProtocol::ChatCompletions,
            };
            let mut text = String::new();
            stream(
                &http,
                &target,
                "System",
                &[Turn {
                    role: Role::User,
                    text: "Hello".into(),
                }],
                |s| text.push_str(&s),
            )
            .await
            .unwrap();
            assert_eq!(text, "Hello back");
        });
        server.join().unwrap();
    }

    #[test]
    fn streams_openai_responses_events() {
        use super::*;
        let mut finished = false;
        assert_eq!(
            compatible_piece(
                r#"data: {"type":"response.output_text.delta","delta":"Hello"}"#,
                &mut finished
            ),
            Some(Piece::Text("Hello".into()))
        );
        assert_eq!(
            compatible_piece(r#"data: {"type":"response.completed"}"#, &mut finished),
            Some(Piece::Done)
        );
    }
    /// The credential store keeps a value across processes: `cargo test -p tempoloom-desktop keyring_ -- --ignored`
    /// with TL_KEY_STEP=write, then TL_KEY_STEP=read (which deletes it). Uses a throwaway entry, not the key.
    #[test]
    #[ignore]
    fn keyring_keeps_a_value_across_processes() {
        keyring_core::set_default_store(windows_native_keyring_store::Store::new().unwrap());
        let e = keyring_core::Entry::new("CuteCut", "selftest").unwrap();
        match std::env::var("TL_KEY_STEP").as_deref() {
            Ok("write") => e.set_password("sk-ant-selftest-value").unwrap(),
            Ok("read") => {
                assert_eq!(e.get_password().unwrap(), "sk-ant-selftest-value");
                e.delete_credential().unwrap();
            }
            _ => panic!("set TL_KEY_STEP"),
        }
    }
    /// A real answer from Ollama on this computer: `cargo test -p tempoloom-desktop answers_with_ollama -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn answers_with_ollama() {
        use super::*;
        let http = reqwest::Client::new();
        let models = tauri::async_runtime::block_on(ollama_models(&http, chat::OLLAMA_URL)).unwrap();
        let model = chat::pick_model(&models).expect("a local model");
        let system = chat::system_prompt(&Context {
            project: "Name: Test. 1080 × 1920 at 30 fps, 30.0 s long.".into(),
            references: vec![],
            known: vec![Known {
                id: "u".into(),
                title: "Brand colour".into(),
                body: "Titles use purple #7B5CFF.".into(),
                yours: true,
            }],
        });
        let turns = [Turn {
            role: Role::User,
            text: "In one sentence: what colour should my titles be?".into(),
        }];
        let mut text = String::new();
        let target = Target::Ollama {
            url: chat::OLLAMA_URL.into(),
            model: model.clone(),
        };
        tauri::async_runtime::block_on(stream(&http, &target, &system, &turns, |t| text.push_str(&t)))
            .unwrap();
        println!("{model}: {text}");
        assert!(
            text.to_lowercase().contains("purple") || text.contains("7B5CFF"),
            "{text}"
        );
    }
}
