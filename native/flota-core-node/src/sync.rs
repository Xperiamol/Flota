use crate::task::Background;
use flota_core::sync::{matches_note, note_hash};
use napi::bindgen_prelude::*;
use napi_derive::napi;

/// 一次算完整份清单。几千条记录逐个对象转换比计算本身还慢，所以两边都用 JSON 文本
#[napi(
    catch_unwind,
    js_name = "decideSync",
    ts_return_type = "Promise<string>"
)]
pub fn decide_sync(files: String, context: String) -> AsyncTask<Background<String>> {
    use flota_core::{
        js::repair_surrogates,
        sync::{decide, Context, FileState},
    };

    Background::new(move || {
        let invalid = |error: serde_json::Error| Error::from_reason(error.to_string());
        let context: Context = serde_json::from_str(&context).map_err(invalid)?;
        let files: Vec<FileState> =
            serde_json::from_str(&repair_surrogates(&files)).map_err(invalid)?;
        let decisions: Vec<_> = files.iter().map(|file| decide(file, &context)).collect();
        serde_json::to_string(&decisions).map_err(invalid)
    })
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
