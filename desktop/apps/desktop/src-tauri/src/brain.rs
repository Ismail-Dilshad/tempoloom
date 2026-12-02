//! The brain's commands (Settings → Brain): list and search what the AI knows, add a note, change or delete an
//! item, pause learning, export or import it, and reset it to the starter knowledge. The brain is one database
//! in the app's data folder (brain.db), shared by every project. Teaching it from a video is in `teach`.

use std::path::Path;
use std::sync::Mutex;
use tauri::State;
use tl_brain::{Brain, Draft, Filter, Item, Source, Stats};

/// The open brain (in memory when the data folder cannot be written, so the app still runs).
#[derive(Debug)]
pub struct Shared(Mutex<Brain>);

impl Shared {
    /// Whether learning is paused (nothing new is learned while it is).
    pub fn paused(&self) -> Answer<bool> {
        let brain = self.0.lock().unwrap_or_else(|e| e.into_inner());
        brain.paused().map_err(|e| e.to_string())
    }

    /// Marks lessons with what they would replace (see `Brain::mark_known`).
    pub fn mark_known(&self, lessons: &mut [tl_brain::lessons::Lesson], source: &Source) -> Answer<()> {
        let brain = self.0.lock().unwrap_or_else(|e| e.into_inner());
        brain.mark_known(lessons, source).map_err(|e| e.to_string())
    }

    /// What the brain knows that bears on a message (see `Brain::recall`).
    pub fn recall(&self, text: &str, limit: usize, mine: usize) -> Answer<Vec<Item>> {
        let brain = self.0.lock().unwrap_or_else(|e| e.into_inner());
        brain.recall(text, limit, mine).map_err(|e| e.to_string())
    }

    pub fn open(home: &Path) -> Self {
        let brain = Brain::open(&home.join("brain.db"))
            .or_else(|_| Brain::in_memory())
            .expect("an in-memory database always opens");
        Shared(Mutex::new(brain))
    }
}

type Answer<T> = Result<T, String>;

fn with<T>(s: &State<'_, Shared>, f: impl FnOnce(&Brain) -> tl_brain::Result<T>) -> Answer<T> {
    let brain = s.0.lock().unwrap_or_else(|e| e.into_inner());
    f(&brain).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn brain_list(s: State<'_, Shared>, filter: Filter) -> Answer<Vec<Item>> {
    with(&s, |b| b.list(&filter))
}

#[tauri::command]
pub fn brain_stats(s: State<'_, Shared>) -> Answer<Stats> {
    with(&s, |b| b.stats())
}

/// A note the user writes.
#[tauri::command]
pub fn brain_add(s: State<'_, Shared>, draft: Draft) -> Answer<Item> {
    with(&s, |b| b.add(draft, Source::Note))
}

#[tauri::command]
pub fn brain_update(s: State<'_, Shared>, id: String, draft: Draft) -> Answer<Item> {
    with(&s, |b| b.update(&id, draft))
}

/// Saves the lessons the user chose to keep, from one video; returns how many.
#[tauri::command]
pub fn brain_learn(s: State<'_, Shared>, lessons: Vec<Draft>, source: Source) -> Answer<usize> {
    with(&s, |b| b.learn(lessons, source).map(|saved| saved.len()))
}

#[tauri::command]
pub fn brain_remove(s: State<'_, Shared>, id: String) -> Answer<()> {
    with(&s, |b| b.remove(&id))
}

#[tauri::command]
pub fn brain_pause(s: State<'_, Shared>, paused: bool) -> Answer<()> {
    with(&s, |b| b.set_paused(paused))
}

#[tauri::command]
pub fn brain_reset(s: State<'_, Shared>) -> Answer<()> {
    with(&s, |b| b.reset())
}

/// Writes the whole brain to a file the user chose.
#[tauri::command]
pub fn brain_export(s: State<'_, Shared>, path: String) -> Answer<()> {
    let text = with(&s, |b| b.export())?;
    std::fs::write(&path, text).map_err(|e| format!("Could not save the brain: {e}"))
}

/// Adds the items of a brain file the user chose; returns how many.
#[tauri::command]
pub fn brain_import(s: State<'_, Shared>, path: String) -> Answer<usize> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Could not read the file: {e}"))?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err("That file is too big to be a brain file.".into());
    }
    let text = std::fs::read_to_string(&path).map_err(|e| format!("Could not read the file: {e}"))?;
    with(&s, |b| b.import(&text))
}
