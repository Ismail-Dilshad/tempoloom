//! Captions from speech: the Python helper (sidecars/python, `speech.transcribe`) reads the words said in a
//! media file on this computer with the Omnilingual speech model. One file is read at a time; the window hears
//! how far it is (`speech-progress`, done and total pieces) and can stop it. Nothing is uploaded.
//!
//! The model lives in the app's data folder (`models/omnilingual-asr`), or where `TL_SPEECH_MODEL_DIR` says (a
//! model that is already on this computer). The helper runs with uv from its project folder (`TL_PY_HELPER`
//! says where, for a build that is not run from this checkout).

use crate::commands::Shared;
use serde::Serialize;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

type Answer<T> = Result<T, String>;

/// The reading that is running, if any.
#[derive(Debug, Default)]
pub struct Listening {
    child: Mutex<Option<Child>>,
}

/// Whether speech can be read on this computer.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// The helper and its speech runtime are there.
    pub runtime: bool,
    /// The model found (its folder name), if any.
    pub model: Option<String>,
    /// How big the model to get is (MB).
    pub download_mb: u32,
    /// Where the model is looked for.
    pub model_dir: String,
    /// Why the helper could not answer, if it could not.
    pub error: Option<String>,
}

/// A word said, with its time in the file (seconds).
#[derive(Debug, Clone, Serialize, serde::Deserialize)]
pub struct Word {
    pub t: String,
    pub s: f64,
    pub e: f64,
}

/// What was heard in a file.
#[derive(Debug, Serialize)]
pub struct Heard {
    pub text: String,
    pub words: Vec<Word>,
    /// A guess at the language (`ckb`, `ar`, `fa`), when the script tells.
    pub code: Option<String>,
}

fn model_dir(app: &tauri::AppHandle) -> Answer<PathBuf> {
    if let Some(dir) = std::env::var_os("TL_SPEECH_MODEL_DIR") {
        return Ok(PathBuf::from(dir));
    }
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("models")
        .join("omnilingual-asr"))
}

/// The helper: `uv run python -m tl_ai` in its project. `--no-sync`: starting it never installs anything (the
/// project is set up once with `uv sync --extra speech`).
fn helper() -> Command {
    let project = std::env::var_os("TL_PY_HELPER")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../sidecars/python"));
    let mut cmd = tl_media::quiet("uv");
    cmd.args(["run", "--quiet", "--no-sync", "--project"])
        .arg(project)
        .args(["python", "-m", "tl_ai"])
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    cmd
}

pub(crate) fn start() -> Answer<Child> {
    helper().spawn().map_err(|e| match e.kind() {
        std::io::ErrorKind::NotFound => {
            "Reading speech needs uv (the Python helper's runner). Install it and make sure `uv` runs in a terminal."
                .to_string()
        }
        _ => format!("the speech helper could not start: {e}"),
    })
}

/// One request to a started helper; stdin closes after it, so the helper stops once it has answered.
pub(crate) fn send(child: &mut Child, method: &str, params: Value) -> Answer<()> {
    let mut stdin = child.stdin.take().ok_or("the speech helper has no input")?;
    let line = json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params});
    writeln!(stdin, "{line}").map_err(|e| format!("the speech helper stopped: {e}"))
}

/// The helper's answer from its output lines: progress notices go to `progress`, the reply is returned.
pub(crate) fn answer(
    lines: impl Iterator<Item = String>,
    mut progress: impl FnMut(&Value),
) -> Option<Answer<Value>> {
    for line in lines {
        let Ok(msg) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if msg.get("method").and_then(Value::as_str) == Some("progress") {
            progress(&msg["params"]);
        } else if msg.get("id").is_some() {
            if let Some(err) = msg.get("error") {
                return Some(Err(err["message"]
                    .as_str()
                    .unwrap_or("the speech helper failed")
                    .to_string()));
            }
            return Some(Ok(msg["result"].clone()));
        }
    }
    None
}

fn stderr_of(child: &mut Child) -> String {
    let mut text = String::new();
    if let Some(mut e) = child.stderr.take() {
        let _ = std::io::Read::read_to_string(&mut e, &mut text);
    }
    text.lines().last().unwrap_or("").trim().to_string()
}

#[tauri::command]
pub async fn speech_status(app: tauri::AppHandle) -> Answer<Status> {
    let dir = model_dir(&app)?;
    let model_dir = dir.to_string_lossy().to_string();
    let asked = model_dir.clone();
    let got = tauri::async_runtime::spawn_blocking(move || -> Answer<Value> {
        let mut child = start()?;
        send(&mut child, "speech.status", json!({"model_dir": asked}))?;
        let out = child.stdout.take().ok_or("the speech helper has no output")?;
        let got = answer(BufReader::new(out).lines().map_while(Result::ok), |_| {});
        let why = stderr_of(&mut child);
        let _ = child.wait();
        got.unwrap_or_else(|| {
            Err(if why.is_empty() {
                "the speech helper did not answer".into()
            } else {
                why
            })
        })
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok(match got {
        Ok(v) => Status {
            runtime: v["runtime"].as_bool().unwrap_or(false),
            model: v["model"].as_str().map(str::to_string),
            download_mb: v["download_mb"].as_u64().unwrap_or(751) as u32,
            model_dir,
            error: None,
        },
        Err(e) => Status {
            runtime: false,
            model: None,
            download_mb: 751,
            model_dir,
            error: Some(e),
        },
    })
}

/// Reads the words said in a media file of the project.
#[tauri::command]
pub async fn speech_transcribe(
    app: tauri::AppHandle,
    s: State<'_, Shared>,
    running: State<'_, Listening>,
    media: String,
) -> Answer<Heard> {
    let path = {
        let session = s.lock().unwrap_or_else(|e| e.into_inner());
        let project = session.snapshot().project;
        let m = project.media(&media).ok_or("that media is not in the project")?;
        m.path
            .clone()
            .ok_or_else(|| format!("{} has no file on this computer", m.name))?
    };
    let dir = model_dir(&app)?;
    let (out, err) = {
        let mut slot = running.child.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err("speech is already being read".into());
        }
        let mut child = start()?;
        send(
            &mut child,
            "speech.transcribe",
            json!({"path": path, "model_dir": dir.to_string_lossy()}),
        )?;
        let out = child.stdout.take();
        let err = child.stderr.take();
        *slot = Some(child);
        (out, err)
    };
    let emitter = app.clone();
    let got = tauri::async_runtime::spawn_blocking(move || {
        let errors = std::thread::spawn(move || {
            let mut text = String::new();
            if let Some(mut e) = err {
                let _ = std::io::Read::read_to_string(&mut e, &mut text);
            }
            text
        });
        let got = out.and_then(|o| {
            answer(BufReader::new(o).lines().map_while(Result::ok), |p| {
                let _ = emitter.emit("speech-progress", p.clone());
            })
        });
        (got, errors.join().unwrap_or_default())
    })
    .await
    .map_err(|e| e.to_string())?;
    // Cancelling takes the child away first, so a missing child here means it was cancelled.
    let child = running.child.lock().unwrap_or_else(|e| e.into_inner()).take();
    let Some(mut child) = child else {
        return Err("cancelled".into());
    };
    let _ = child.wait();
    let (got, errors) = got;
    let v = got.unwrap_or_else(|| {
        let why = errors.lines().last().unwrap_or("").trim().to_string();
        Err(if why.is_empty() {
            "the speech helper stopped".into()
        } else {
            why
        })
    })?;
    let words: Vec<Word> = serde_json::from_value(v["words"].clone()).map_err(|e| e.to_string())?;
    Ok(Heard {
        text: v["text"].as_str().unwrap_or_default().to_string(),
        words,
        code: v["code"].as_str().map(str::to_string),
    })
}

#[tauri::command]
pub fn speech_cancel(running: State<'_, Listening>) {
    if let Some(mut child) = running.child.lock().unwrap_or_else(|e| e.into_inner()).take() {
        stop(&mut child);
    }
}

/// Stops the helper and what it started (uv runs Python as a child of its own, which a plain kill would leave
/// running on Windows).
pub(crate) fn stop(child: &mut Child) {
    #[cfg(windows)]
    {
        let _ = tl_media::quiet("taskkill")
            .args(["/T", "/F", "/PID", &child.id().to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_progress_then_the_reply_or_its_error() {
        let lines = [
            r#"{"jsonrpc":"2.0","method":"progress","params":{"done":0,"total":2}}"#,
            "not json",
            r#"{"jsonrpc":"2.0","id":1,"result":{"words":[]}}"#,
        ];
        let mut seen = vec![];
        let got = answer(lines.iter().map(|l| l.to_string()), |p| {
            seen.push(p["total"].clone())
        });
        assert_eq!(got, Some(Ok(json!({"words": []}))));
        assert_eq!(seen, [json!(2)]);
        let err = [r#"{"jsonrpc":"2.0","id":1,"error":{"code":-32603,"message":"no model"}}"#];
        assert_eq!(
            answer(err.iter().map(|l| l.to_string()), |_| {}),
            Some(Err("no model".into()))
        );
        assert_eq!(answer(std::iter::empty(), |_| {}), None);
    }
}
