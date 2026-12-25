use crate::task::Background;
use flota_core::sync::{matches_note, note_hash};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(catch_unwind, js_name = "decideSync")]
pub fn decide_sync(
    files: Vec<serde_json::Value>,
    context: serde_json::Value,
) -> Result<Vec<serde_json::Value>> {
    use flota_core::sync::{decide, Context, FileState};
    use serde_json::{from_value, to_value};

    let invalid = |error: serde_json::Error| Error::from_reason(error.to_string());
    let context: Context = from_value(context).map_err(invalid)?;
    files
        .into_iter()
        .map(|file| {
            let file: FileState = from_value(file).map_err(invalid)?;
            to_value(decide(&file, &context)).map_err(invalid)
        })
        .collect()
}

#[napi(object)]
pub struct HashedNote {
    pub note_type: String,
    pub title: String,
    pub content: String,
}

#[napi(catch_unwind, js_name = "noteHash")]
pub fn hash_note(note_type: String, title: String, content: String) -> String {
    note_hash(&note_type, &title, &content)
}

#[napi(
    catch_unwind,
    js_name = "noteHashes",
    ts_return_type = "Promise<string[]>"
)]
pub fn hash_notes(notes: Vec<HashedNote>) -> AsyncTask<Background<Vec<String>>> {
    Background::new(move || {
        Ok(notes
            .iter()
            .map(|note| note_hash(&note.note_type, &note.title, &note.content))
            .collect())
    })
}

#[napi(catch_unwind, js_name = "matchesNoteHash")]
pub fn matches_note_hash(is_canvas: bool, title: String, content: String, hash: String) -> bool {
    matches_note(is_canvas, &title, &content, &hash)
}
