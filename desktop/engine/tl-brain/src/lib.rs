//! The AI's brain: what it knows about video editing and motion design.
//!
//! One SQLite database on this computer (in the app's data folder), shared by every project. It starts with
//! curated starter knowledge (`seed/starter.json`) and grows only with what the user approves: notes they
//! write, and lessons from videos, links (`lessons`) and their own edits (`edit`). Every item keeps where it
//! came from. Search is full text (FTS5). Reset empties it back to the starter knowledge.

pub mod asked;
pub mod edit;
pub mod lessons;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// What an item is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Domain {
    Editing,
    Motion,
    Both,
}

/// What kind of knowledge an item is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Principle,
    Technique,
    Style,
    Rule,
    Preference,
    Recipe,
    Avoid,
    Fact,
}

/// Where an item came from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Source {
    /// The curated knowledge the app starts with.
    Starter,
    /// Written by the user.
    Note,
    /// Learned from a video file.
    Video { name: String },
    /// Learned from a video at a link.
    Link { url: String, title: Option<String> },
    /// Learned from one of the user's edits.
    Edit { project: String },
}

impl Source {
    fn code(&self) -> &'static str {
        match self {
            Source::Starter => "starter",
            Source::Note => "note",
            Source::Video { .. } => "video",
            Source::Link { .. } => "link",
            Source::Edit { .. } => "edit",
        }
    }
}

/// One piece of knowledge.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub domain: Domain,
    pub kind: Kind,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub source: Source,
    /// When it was added and last changed (milliseconds since 1970).
    pub created: i64,
    pub updated: i64,
}

/// What the user writes (or a lesson they approve) to add or change an item.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Draft {
    pub domain: Domain,
    pub kind: Kind,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

/// Which items to list.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Filter {
    /// Words to search for (any order, prefixes match).
    #[serde(default)]
    pub query: Option<String>,
    /// Only this subject (items about both count for each).
    #[serde(default)]
    pub domain: Option<Domain>,
    /// Only what the user added or the brain learned (not the starter knowledge).
    #[serde(default)]
    pub mine: bool,
}

/// How much the brain holds, and whether it is learning.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Stats {
    pub total: usize,
    pub starter: usize,
    pub learned: usize,
    pub editing: usize,
    pub motion: usize,
    pub paused: bool,
}

#[derive(Debug, thiserror::Error)]
pub enum BrainError {
    #[error("the brain's database: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("not a brain file: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Invalid(&'static str),
    #[error("no such item")]
    NotFound,
}

pub type Result<T> = std::result::Result<T, BrainError>;

const STARTER: &str = include_str!("../seed/starter.json");
/// Raised when the starter knowledge gains items, so an existing brain takes the new ones in.
const STARTER_VERSION: i64 = 1;
const MAX_TITLE: usize = 120;
const MAX_BODY: usize = 4000;

#[derive(Deserialize)]
struct Seed {
    id: String,
    domain: Domain,
    kind: Kind,
    title: String,
    body: String,
    tags: Vec<String>,
}

/// The brain, open on its database.
#[derive(Debug)]
pub struct Brain {
    db: Connection,
}

impl Brain {
    /// Opens (or makes) the brain at `path`, with the starter knowledge in it.
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        Self::with(Connection::open(path)?)
    }

    /// A brain kept in memory only (tests, or when the data folder cannot be written).
    pub fn in_memory() -> Result<Self> {
        Self::with(Connection::open_in_memory()?)
    }

    fn with(db: Connection) -> Result<Self> {
        db.execute_batch(
            "pragma journal_mode = wal;
             pragma foreign_keys = on;
             create table if not exists items(
               id text primary key, domain text not null, kind text not null, title text not null, body text not null,
               tags text not null default '[]', source text not null, origin text not null,
               created integer not null, updated integer not null);
             create virtual table if not exists items_fts using fts5(id unindexed, title, body, tags, tokenize = 'unicode61 remove_diacritics 2');
             create table if not exists meta(key text primary key, value text not null);
             create table if not exists removed_starter(id text primary key);",
        )?;
        let brain = Brain { db };
        brain.seed()?;
        Ok(brain)
    }

    /// Adds the starter items it does not have yet (not the ones the user deleted).
    fn seed(&self) -> Result<()> {
        let have: i64 = self
            .meta("starter_version")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        if have >= STARTER_VERSION {
            return Ok(());
        }
        let seeds: Vec<Seed> = serde_json::from_str(STARTER)?;
        let tx = self.db.unchecked_transaction()?;
        let t = now();
        for s in seeds {
            let removed: bool = tx
                .query_row("select 1 from removed_starter where id = ?1", [&s.id], |_| {
                    Ok(true)
                })
                .optional()?
                .unwrap_or(false);
            let exists: bool = tx
                .query_row("select 1 from items where id = ?1", [&s.id], |_| Ok(true))
                .optional()?
                .unwrap_or(false);
            if removed || exists {
                continue;
            }
            put(
                &tx,
                &Item {
                    id: s.id,
                    domain: s.domain,
                    kind: s.kind,
                    title: s.title,
                    body: s.body,
                    tags: s.tags,
                    source: Source::Starter,
                    created: t,
                    updated: t,
                },
            )?;
        }
        tx.execute("insert into meta(key, value) values('starter_version', ?1) on conflict(key) do update set value = excluded.value", [STARTER_VERSION.to_string()])?;
        tx.commit()?;
        Ok(())
    }

    fn meta(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .db
            .query_row("select value from meta where key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    fn set_meta(&self, key: &str, value: &str) -> Result<()> {
        self.db.execute("insert into meta(key, value) values(?1, ?2) on conflict(key) do update set value = excluded.value", [key, value])?;
        Ok(())
    }

    /// The items that match, best match first when searching, else newest first (starter knowledge last).
    pub fn list(&self, f: &Filter) -> Result<Vec<Item>> {
        let words = f.query.as_deref().map(fts_query).filter(|q| !q.is_empty());
        let mut sql = String::from(
            "select i.id, i.domain, i.kind, i.title, i.body, i.tags, i.source, i.created, i.updated from items i",
        );
        let mut args: Vec<String> = vec![];
        let mut wheres: Vec<String> = vec![];
        if let Some(q) = &words {
            sql.push_str(" join items_fts f on f.id = i.id");
            args.push(q.clone());
            wheres.push(format!("items_fts match ?{}", args.len()));
        }
        if let Some(d) = f.domain {
            args.push(code(&d));
            wheres.push(format!("(i.domain = ?{} or i.domain = 'both')", args.len()));
        }
        if f.mine {
            wheres.push("i.origin <> 'starter'".into());
        }
        if !wheres.is_empty() {
            sql.push_str(" where ");
            sql.push_str(&wheres.join(" and "));
        }
        sql.push_str(if words.is_some() {
            " order by bm25(items_fts, 0, 4, 1, 2)"
        } else {
            " order by i.origin = 'starter', i.updated desc, i.title"
        });
        let mut st = self.db.prepare(&sql)?;
        let rows = st.query_map(rusqlite::params_from_iter(args.iter()), row)?;
        Ok(rows.collect::<std::result::Result<Vec<_>, _>>()?)
    }

    /// What the brain knows that bears on a message, for the AI to use: the user's own rules and preferences
    /// (newest first, at most `mine`), then the items that best match the message's words (any of them, best
    /// first), up to `limit` in all. It only reads, so it works while learning is paused too.
    pub fn recall(&self, text: &str, limit: usize, mine: usize) -> Result<Vec<Item>> {
        let mut out: Vec<Item> = {
            let mut st = self.db.prepare(
                "select id, domain, kind, title, body, tags, source, created, updated from items
                 where origin <> 'starter' and kind in ('preference', 'rule', 'avoid') order by updated desc limit ?1",
            )?;
            let rows = st.query_map([mine as i64], row)?;
            rows.collect::<std::result::Result<Vec<_>, _>>()?
        };
        let words = recall_query(text);
        if !words.is_empty() && out.len() < limit {
            let mut st = self.db.prepare(
                "select i.id, i.domain, i.kind, i.title, i.body, i.tags, i.source, i.created, i.updated from items i
                 join items_fts f on f.id = i.id where items_fts match ?1 order by bm25(items_fts, 0, 4, 1, 2) limit ?2",
            )?;
            let rows = st.query_map(params![words, (limit * 2) as i64], row)?;
            for it in rows {
                let it = it?;
                if out.len() >= limit {
                    break;
                }
                if !out.iter().any(|o| o.id == it.id) {
                    out.push(it);
                }
            }
        }
        out.truncate(limit);
        Ok(out)
    }

    pub fn get(&self, id: &str) -> Result<Item> {
        self.db
            .query_row("select id, domain, kind, title, body, tags, source, created, updated from items where id = ?1", [id], row)
            .optional()?
            .ok_or(BrainError::NotFound)
    }

    /// Adds an item the user approved, from where it came.
    pub fn add(&self, draft: Draft, source: Source) -> Result<Item> {
        let draft = clean(draft)?;
        let t = now();
        let item = Item {
            id: new_id(&self.db)?,
            domain: draft.domain,
            kind: draft.kind,
            title: draft.title,
            body: draft.body,
            tags: draft.tags,
            source,
            created: t,
            updated: t,
        };
        let tx = self.db.unchecked_transaction()?;
        put(&tx, &item)?;
        tx.commit()?;
        Ok(item)
    }

    /// Saves the lessons the user approved, all from one source, in one step. Returns them as saved. A lesson
    /// with a key (a `key:…` tag) replaces the one with the same key learned before from the same source, so
    /// learning from the same video or edit again updates what it knew rather than repeating it.
    pub fn learn(&self, drafts: Vec<Draft>, source: Source) -> Result<Vec<Item>> {
        if self.paused()? {
            return Err(BrainError::Invalid("learning is paused"));
        }
        let drafts = drafts.into_iter().map(clean).collect::<Result<Vec<_>>>()?;
        let tx = self.db.unchecked_transaction()?;
        let t = now();
        let from = serde_json::to_string(&source)?;
        let mut saved = vec![];
        for d in drafts {
            let earlier = match d.tags.iter().find(|t| t.starts_with("key:")) {
                Some(key) => tx
                    .query_row(
                        "select id, created from items where source = ?1 and exists(select 1 from json_each(items.tags) where value = ?2)",
                        params![from, key],
                        |r| Ok((r.get::<_, String>(0)?, r.get(1)?)),
                    )
                    .optional()?,
                None => None,
            };
            let (id, created) = match earlier {
                Some(found) => found,
                None => (new_id(&tx)?, t),
            };
            let item = Item {
                id,
                domain: d.domain,
                kind: d.kind,
                title: d.title,
                body: d.body,
                tags: d.tags,
                source: source.clone(),
                created,
                updated: t,
            };
            put(&tx, &item)?;
            saved.push(item);
        }
        tx.commit()?;
        Ok(saved)
    }

    /// The item a keyed lesson from `source` would replace (one learned before with the same `key:` tag).
    pub fn known(&self, source: &Source, key: &str) -> Result<Option<Item>> {
        let from = serde_json::to_string(source)?;
        Ok(self
            .db
            .query_row(
                "select id, domain, kind, title, body, tags, source, created, updated from items
                 where source = ?1 and exists(select 1 from json_each(items.tags) where value = ?2)",
                params![from, key],
                row,
            )
            .optional()?)
    }

    /// Marks each lesson with the title of what it would replace, so the user sees it before saving.
    pub fn mark_known(&self, lessons: &mut [lessons::Lesson], source: &Source) -> Result<()> {
        for l in lessons {
            if let Some(key) = l.draft.tags.iter().find(|t| t.starts_with("key:")) {
                l.replaces = self.known(source, key)?.map(|i| i.title);
            }
        }
        Ok(())
    }

    /// Changes an item's words, subject or kind (its source stays). A lesson changed this way is the user's own
    /// from then on, so it loses its key and learning again never replaces it.
    pub fn update(&self, id: &str, draft: Draft) -> Result<Item> {
        let mut draft = clean(draft)?;
        // the words are the user's now: learning again from its source must not replace them
        draft.tags.retain(|t| !t.starts_with("key:"));
        let old = self.get(id)?;
        let item = Item {
            domain: draft.domain,
            kind: draft.kind,
            title: draft.title,
            body: draft.body,
            tags: draft.tags,
            updated: now(),
            ..old
        };
        let tx = self.db.unchecked_transaction()?;
        put(&tx, &item)?;
        tx.commit()?;
        Ok(item)
    }

    /// Takes an item away (a starter item stays away when the starter knowledge grows).
    pub fn remove(&self, id: &str) -> Result<()> {
        let item = self.get(id)?;
        let tx = self.db.unchecked_transaction()?;
        tx.execute("delete from items where id = ?1", [id])?;
        tx.execute("delete from items_fts where id = ?1", [id])?;
        if item.source == Source::Starter {
            tx.execute("insert or ignore into removed_starter(id) values(?1)", [id])?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Erases everything it learned and everything changed, back to the starter knowledge (learning on).
    pub fn reset(&self) -> Result<()> {
        self.db.execute_batch(
            "delete from items; delete from items_fts; delete from removed_starter; delete from meta;",
        )?;
        self.seed()
    }

    pub fn stats(&self) -> Result<Stats> {
        let count =
            |sql: &str| -> Result<usize> { Ok(self.db.query_row(sql, [], |r| r.get::<_, i64>(0))? as usize) };
        let total = count("select count(*) from items")?;
        let starter = count("select count(*) from items where origin = 'starter'")?;
        Ok(Stats {
            total,
            starter,
            learned: total - starter,
            editing: count("select count(*) from items where domain in ('editing', 'both')")?,
            motion: count("select count(*) from items where domain in ('motion', 'both')")?,
            paused: self.paused()?,
        })
    }

    /// Whether learning is paused: nothing new is offered to save while it is.
    pub fn paused(&self) -> Result<bool> {
        Ok(self.meta("paused")?.as_deref() == Some("1"))
    }

    pub fn set_paused(&self, paused: bool) -> Result<()> {
        self.set_meta("paused", if paused { "1" } else { "0" })
    }

    /// Everything in the brain as one file (JSON), to keep or move to another computer.
    pub fn export(&self) -> Result<String> {
        let items = self.list(&Filter::default())?;
        Ok(serde_json::to_string_pretty(&Exported {
            app: "CuteCut brain".into(),
            version: 1,
            items,
        })?)
    }

    /// Adds the items of an exported brain (an item with the same id is replaced). Returns how many.
    pub fn import(&self, text: &str) -> Result<usize> {
        let file: Exported = serde_json::from_str(text)?;
        if file.version != 1 {
            return Err(BrainError::Invalid("this brain file is from a newer version"));
        }
        let tx = self.db.unchecked_transaction()?;
        let mut n = 0;
        for it in file.items {
            let d = clean(Draft {
                domain: it.domain,
                kind: it.kind,
                title: it.title.clone(),
                body: it.body.clone(),
                tags: it.tags.clone(),
            })?;
            put(
                &tx,
                &Item {
                    title: d.title,
                    body: d.body,
                    tags: d.tags,
                    ..it
                },
            )?;
            n += 1;
        }
        tx.commit()?;
        Ok(n)
    }
}

#[derive(Serialize, Deserialize)]
struct Exported {
    app: String,
    version: u32,
    items: Vec<Item>,
}

fn put(tx: &rusqlite::Transaction<'_>, i: &Item) -> Result<()> {
    let tags = serde_json::to_string(&i.tags)?;
    tx.execute(
        "insert into items(id, domain, kind, title, body, tags, source, origin, created, updated) values(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         on conflict(id) do update set domain = excluded.domain, kind = excluded.kind, title = excluded.title, body = excluded.body,
           tags = excluded.tags, source = excluded.source, origin = excluded.origin, updated = excluded.updated",
        params![i.id, code(&i.domain), code(&i.kind), i.title, i.body, tags, serde_json::to_string(&i.source)?, i.source.code(), i.created, i.updated],
    )?;
    tx.execute("delete from items_fts where id = ?1", [&i.id])?;
    tx.execute(
        "insert into items_fts(id, title, body, tags) values(?1, ?2, ?3, ?4)",
        params![i.id, i.title, i.body, i.tags.join(" ")],
    )?;
    Ok(())
}

fn row(r: &rusqlite::Row<'_>) -> rusqlite::Result<Item> {
    let json = |i: usize| -> rusqlite::Result<serde_json::Value> {
        let s: String = r.get(i)?;
        Ok(serde_json::from_str(&s).unwrap_or(serde_json::Value::Null))
    };
    let text = |i: usize| -> rusqlite::Result<serde_json::Value> { Ok(serde_json::Value::String(r.get(i)?)) };
    Ok(Item {
        id: r.get(0)?,
        domain: from(text(1)?)?,
        kind: from(text(2)?)?,
        title: r.get(3)?,
        body: r.get(4)?,
        tags: from(json(5)?).unwrap_or_default(),
        source: from(json(6)?)?,
        created: r.get(7)?,
        updated: r.get(8)?,
    })
}

fn from<T: serde::de::DeserializeOwned>(v: serde_json::Value) -> rusqlite::Result<T> {
    serde_json::from_value(v)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e)))
}

/// A lowercase name as stored (the serde name).
fn code<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .unwrap_or_default()
}

/// The words of a search as FTS5 prefix terms, each quoted (so punctuation cannot break the query).
fn fts_query(q: &str) -> String {
    q.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{}\"*", w.to_lowercase()))
        .collect::<Vec<_>>()
        .join(" ")
}

/// A message as a search: its telling words (3 letters or more, common words left out), any of which may match.
fn recall_query(text: &str) -> String {
    const COMMON: &[&str] = &[
        "the", "and", "for", "you", "your", "with", "this", "that", "what", "how", "can", "should", "would",
        "could", "make", "want", "need", "about", "from", "have", "are", "was", "will", "into", "some",
        "more", "please", "like", "just", "it's", "its", "but", "not", "all", "any", "out", "one", "use",
        "get", "good", "better", "best", "way",
    ];
    let mut words: Vec<String> = text
        .split(|c: char| !c.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|w| w.chars().count() >= 3 && !COMMON.contains(&w.as_str()))
        .collect();
    words.dedup();
    words.truncate(24);
    words
        .iter()
        .map(|w| format!("\"{w}\"*"))
        .collect::<Vec<_>>()
        .join(" OR ")
}

pub(crate) fn clean(d: Draft) -> Result<Draft> {
    let title = d.title.split_whitespace().collect::<Vec<_>>().join(" ");
    let body = d.body.trim().to_string();
    if title.is_empty() {
        return Err(BrainError::Invalid("give it a title"));
    }
    if body.is_empty() {
        return Err(BrainError::Invalid("write what it should know"));
    }
    if title.chars().count() > MAX_TITLE || body.chars().count() > MAX_BODY {
        return Err(BrainError::Invalid("too long"));
    }
    let mut tags: Vec<String> = d
        .tags
        .iter()
        .map(|t| t.trim().to_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    tags.dedup();
    tags.truncate(12);
    Ok(Draft {
        title,
        body,
        tags,
        ..d
    })
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn new_id(db: &Connection) -> Result<String> {
    loop {
        let n: i64 = db.query_row("select abs(random()) % 2176782336", [], |r| r.get(0))?; // 36^6
        let id = format!("u-{}-{}", radix36(now()), radix36(n));
        let taken: bool = db
            .query_row("select 1 from items where id = ?1", [&id], |_| Ok(true))
            .optional()?
            .unwrap_or(false);
        if !taken {
            return Ok(id);
        }
    }
}

fn radix36(mut n: i64) -> String {
    const D: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut s = vec![];
    loop {
        s.push(D[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    s.reverse();
    String::from_utf8(s).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn note(title: &str, body: &str) -> Draft {
        Draft {
            domain: Domain::Editing,
            kind: Kind::Preference,
            title: title.into(),
            body: body.into(),
            tags: vec![],
        }
    }

    #[test]
    fn starts_with_editing_and_motion_knowledge() {
        let b = Brain::in_memory().unwrap();
        let s = b.stats().unwrap();
        assert!(s.starter > 50, "{s:?}");
        assert_eq!(s.learned, 0);
        assert!(s.editing > 20 && s.motion > 30);
        assert!(!s.paused);
    }

    #[test]
    fn searches_by_words_and_prefixes_and_filters() {
        let b = Brain::in_memory().unwrap();
        let hits = b
            .list(&Filter {
                query: Some("eas".into()),
                ..Filter::default()
            })
            .unwrap();
        assert!(hits.iter().any(|i| i.id == "mo-easing-never-linear"));
        let motion = b
            .list(&Filter {
                domain: Some(Domain::Motion),
                ..Filter::default()
            })
            .unwrap();
        assert!(motion.iter().all(|i| i.domain != Domain::Editing));
        // punctuation in a search cannot break it
        assert!(
            b.list(&Filter {
                query: Some("\"cuts\" (AND) *".into()),
                ..Filter::default()
            })
            .is_ok()
        );
    }

    #[test]
    fn adds_changes_and_removes_what_you_teach_it() {
        let b = Brain::in_memory().unwrap();
        let it = b
            .add(note("  My brand  colour ", "Titles use #7B5CFF."), Source::Note)
            .unwrap();
        assert_eq!(it.title, "My brand colour");
        assert_eq!(
            b.list(&Filter {
                mine: true,
                ..Filter::default()
            })
            .unwrap(),
            vec![it.clone()]
        );
        assert_eq!(
            b.list(&Filter {
                query: Some("7b5cff".into()),
                ..Filter::default()
            })
            .unwrap()[0]
                .id,
            it.id
        );
        let changed = b
            .update(
                &it.id,
                note("My brand colour", "Titles and lower thirds use #7B5CFF."),
            )
            .unwrap();
        assert_eq!(changed.source, Source::Note);
        assert_eq!(changed.created, it.created);
        assert!(
            b.list(&Filter {
                query: Some("thirds".into()),
                ..Filter::default()
            })
            .unwrap()
            .iter()
            .any(|i| i.id == it.id)
        );
        b.remove(&it.id).unwrap();
        assert!(matches!(b.get(&it.id), Err(BrainError::NotFound)));
        assert!(matches!(
            b.add(note(" ", "x"), Source::Note),
            Err(BrainError::Invalid(_))
        ));
    }

    #[test]
    fn a_deleted_starter_item_stays_deleted_and_reset_brings_it_back() {
        let dir = std::env::temp_dir().join(format!("tl-brain-test-{}", now()));
        let path = dir.join("brain.db");
        {
            let b = Brain::open(&path).unwrap();
            b.remove("mo-easing-never-linear").unwrap();
            b.add(note("Mine", "Kept"), Source::Note).unwrap();
            b.set_paused(true).unwrap();
        }
        let b = Brain::open(&path).unwrap();
        assert!(b.get("mo-easing-never-linear").is_err());
        assert_eq!(b.stats().unwrap().learned, 1);
        assert!(b.paused().unwrap());
        b.reset().unwrap();
        let s = b.stats().unwrap();
        assert_eq!(s.learned, 0);
        assert!(!s.paused);
        assert!(b.get("mo-easing-never-linear").is_ok());
        drop(b);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn learns_approved_lessons_from_one_source_unless_paused() {
        let b = Brain::in_memory().unwrap();
        let src = Source::Video {
            name: "vlog.mp4".into(),
        };
        let saved = b
            .learn(
                vec![
                    note("Cut fast", "Every 1.5 s."),
                    note("Warm look", "Orange tones."),
                ],
                src.clone(),
            )
            .unwrap();
        assert_eq!(saved.len(), 2);
        assert!(saved.iter().all(|i| i.source == src));
        assert_eq!(b.stats().unwrap().learned, 2);
        b.set_paused(true).unwrap();
        assert!(matches!(
            b.learn(vec![note("x", "y")], src),
            Err(BrainError::Invalid(_))
        ));
    }

    #[test]
    fn learning_again_from_the_same_source_replaces_what_it_learned() {
        let b = Brain::in_memory().unwrap();
        let keyed = |title: &str| Draft {
            tags: vec!["rhythm".into(), "key:rhythm".into()],
            ..note(title, "Body.")
        };
        let edit = Source::Edit {
            project: "Vlog".into(),
        };
        let first = b.learn(vec![keyed("Cut every 2 s")], edit.clone()).unwrap();
        let again = b
            .learn(vec![keyed("Cut every 1.5 s"), note("Unkeyed", "Body.")], edit)
            .unwrap();
        assert_eq!(again[0].id, first[0].id);
        assert_eq!(b.get(&first[0].id).unwrap().title, "Cut every 1.5 s");
        // another source keeps its own
        b.learn(
            vec![keyed("Cut every 3 s")],
            Source::Video { name: "a.mp4".into() },
        )
        .unwrap();
        assert_eq!(b.stats().unwrap().learned, 3);
        let found = b
            .list(&Filter {
                query: Some("cut every".into()),
                mine: true,
                ..Filter::default()
            })
            .unwrap();
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn a_lesson_you_changed_is_never_replaced_by_learning_again() {
        let b = Brain::in_memory().unwrap();
        let keyed = |title: &str| Draft {
            tags: vec!["key:rhythm".into()],
            ..note(title, "Body.")
        };
        let edit = Source::Edit {
            project: "Vlog".into(),
        };
        let first = b.learn(vec![keyed("Cut every 2 s")], edit.clone()).unwrap();
        // before you change it, a new lesson says what it would replace
        let mut again = vec![lessons::Lesson {
            draft: keyed("Cut every 1.5 s"),
            why: String::new(),
            replaces: None,
        }];
        b.mark_known(&mut again, &edit).unwrap();
        assert_eq!(again[0].replaces.as_deref(), Some("Cut every 2 s"));
        // your words win from then on
        b.update(&first[0].id, keyed("Cut on the beat")).unwrap();
        b.mark_known(&mut again, &edit).unwrap();
        assert_eq!(again[0].replaces, None);
        b.learn(vec![keyed("Cut every 1.5 s")], edit).unwrap();
        assert_eq!(b.get(&first[0].id).unwrap().title, "Cut on the beat");
        assert_eq!(b.stats().unwrap().learned, 2);
    }

    #[test]
    fn recalls_your_rules_then_what_a_whole_sentence_is_about() {
        let b = Brain::in_memory().unwrap();
        let rule = Draft {
            kind: Kind::Rule,
            ..note("Brand colour", "Titles use #7B5CFF.")
        };
        b.add(rule, Source::Note).unwrap();
        let got = b
            .recall("How should I make the captions in my vlog easier to read?", 5, 3)
            .unwrap();
        assert_eq!(got[0].title, "Brand colour"); // yours first
        assert!(got.len() > 1 && got.len() <= 5);
        assert!(
            got.iter().any(|i| i.title.to_lowercase().contains("caption")),
            "{:?}",
            got.iter().map(|i| &i.title).collect::<Vec<_>>()
        );
        // only common words: just your own
        assert_eq!(b.recall("can you make it better?", 5, 3).unwrap().len(), 1);
    }

    #[test]
    fn exports_and_imports() {
        let a = Brain::in_memory().unwrap();
        let it = a
            .add(
                note("Short cuts", "Cut every 1.5 s on talking heads."),
                Source::Link {
                    url: "https://example.com/v".into(),
                    title: Some("Example".into()),
                },
            )
            .unwrap();
        let file = a.export().unwrap();
        let b = Brain::in_memory().unwrap();
        b.reset().unwrap();
        assert!(b.import(&file).unwrap() > 50);
        assert_eq!(b.get(&it.id).unwrap().source, it.source);
        assert!(matches!(b.import("not json"), Err(BrainError::Json(_))));
    }
}
