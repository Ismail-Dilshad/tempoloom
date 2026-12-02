//! Ask AI's answers (Settings → AI chooses who answers). Ollama on this computer by default; Claude when the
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
    self, AiSettings, ClaudeStream, Context, Known, LocalModel, Piece, Provider, Role, Turn,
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

fn key_entry() -> Answer<keyring_core::Entry> {
    keyring_core::Entry::new(KEY_SERVICE, KEY_USER)
        .map_err(|_| "This computer's credential store is not available.".to_string())
}

/// The Claude key, if one is kept.
fn key() -> Option<String> {
    key_entry()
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
    pub claude_models: Vec<(String, String)>,
}

#[tauri::command]
pub fn ai_setup(ai: State<'_, Ai>) -> AiSetup {
    AiSetup {
        settings: ai.settings(),
        key_set: key().is_some(),
        claude_models: chat::CLAUDE_MODELS
            .iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect(),
    }
}

#[tauri::command]
pub fn ai_settings_set(ai: State<'_, Ai>, settings: AiSettings) -> Answer<AiSettings> {
    let settings = settings.cleaned();
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    std::fs::write(&ai.file, text).map_err(|e| format!("Could not save the AI settings: {e}"))?;
    *ai.settings.lock().unwrap_or_else(|e| e.into_inner()) = settings.clone();
    Ok(settings)
}

/// Keeps the user's Claude key in the credential store (checked for its shape only; the first answer tests it).
#[tauri::command]
pub fn ai_key_set(key: String) -> Answer<()> {
    let key = key.trim();
    if !key.starts_with("sk-ant-") || key.len() < 20 || key.chars().any(char::is_whitespace) {
        return Err("That does not look like an Anthropic API key (it starts with sk-ant-).".into());
    }
    key_entry()?
        .set_password(key)
        .map_err(|_| "Could not keep the key in this computer's credential store.".to_string())
}

#[tauri::command]
pub fn ai_key_clear() -> Answer<()> {
    match key_entry()?.delete_credential() {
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
    /// Ollama's models, for Settings → AI.
    pub models: Vec<LocalModel>,
}

async fn ollama_models(http: &reqwest::Client, url: &str) -> Answer<Vec<LocalModel>> {
    let tags: serde_json::Value = http
        .get(format!("{url}/api/tags"))
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .map_err(|_| {
            "Ollama isn't running on this computer. Start Ollama, or choose Claude in Settings → AI."
                .to_string()
        })?
        .json()
        .await
        .map_err(|_| "Ollama answered in a way CuteCut doesn't understand.".to_string())?;
    Ok(chat::local_models(&tags))
}

#[tauri::command]
pub async fn ai_status(ai: State<'_, Ai>) -> Answer<AiStatus> {
    let s = ai.settings();
    match s.provider {
        Provider::Claude => {
            let ready = key().is_some();
            Ok(AiStatus {
                provider: s.provider,
                ready,
                // its name, as people know it
                model: chat::CLAUDE_MODELS
                    .iter()
                    .find(|(id, _)| *id == s.claude_model)
                    .map(|(_, name)| name.to_string())
                    .or(Some(s.claude_model.clone())),
                local: false,
                problem: (!ready).then(|| "Add your Anthropic API key in Settings → AI.".to_string()),
                models: vec![],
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
                        "No model is installed in Ollama. Install one (for example qwen2.5:7b) and choose it in Settings → AI.".to_string()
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
    let settings = ai.settings();
    // who answers, with what
    let target = match settings.provider {
        Provider::Claude => Target::Claude {
            model: settings.claude_model.clone(),
            key: key().ok_or("Add your Anthropic API key in Settings → AI.")?,
        },
        Provider::Ollama => {
            let models = ollama_models(&ai.http, &settings.ollama_url).await?;
            let model = (!settings.ollama_model.is_empty()
                && models.iter().any(|m| m.name == settings.ollama_model))
            .then(|| settings.ollama_model.clone())
            .or_else(|| chat::pick_model(&models))
            .ok_or("No model is installed in Ollama. Choose one in Settings → AI.")?;
            Target::Ollama {
                url: settings.ollama_url.clone(),
                model,
            }
        }
    };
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
    Ollama { url: String, model: String },
    Claude { model: String, key: String },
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
            Target::Claude { .. } => chat::claude_failure(status, &body),
            Target::Ollama { model, .. } => serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| v["error"].as_str().map(str::to_string))
                .unwrap_or_else(|| format!("Ollama could not answer with {model} ({status}).")),
        });
    }
    let mut claude = ClaudeStream::default();
    let mut bytes = res.bytes_stream();
    let mut buf: Vec<u8> = vec![];
    while let Some(chunk) = bytes.next().await {
        let chunk = chunk.map_err(|_| "The answer stopped coming. Try again.".to_string())?;
        buf.extend_from_slice(&chunk);
        while let Some(end) = buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = buf.drain(..=end).collect();
            let line = String::from_utf8_lossy(&line);
            let got = match target {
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
    Ok(())
}

#[cfg(all(test, windows))]
mod tests {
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
