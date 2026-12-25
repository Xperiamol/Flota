use crate::task::Background;
use flota_core::retrieval::{chunk, lexical, query};
use napi::bindgen_prelude::*;
use napi::{JsFunction, JsObject, JsUnknown, ValueType};
use napi_derive::napi;
use serde_json::{Map, Value};

#[napi(catch_unwind, js_name = "indexField")]
pub fn index_field(text: String) -> String {
    lexical::index_field(&text)
}

#[napi(catch_unwind, js_name = "indexFields")]
pub fn index_fields(texts: Vec<String>) -> Vec<String> {
    texts
        .iter()
        .map(|text| lexical::index_field(text))
        .collect()
}

fn value(object: &JsObject, key: &str) -> Option<Value> {
    let value = object.get_named_property::<napi::JsUnknown>(key).ok()?;
    Some(match value.get_type().ok()? {
        ValueType::Null => Value::Null,
        ValueType::Boolean => Value::Bool(value.coerce_to_bool().ok()?.get_value().ok()?),
        ValueType::Number => Value::from(value.coerce_to_number().ok()?.get_double().ok()?),
        ValueType::String => Value::String(
            value
                .coerce_to_string()
                .ok()?
                .into_utf8()
                .ok()?
                .into_owned()
                .ok()?,
        ),
        _ => return None,
    })
}

fn fields(object: &JsObject, names: &[&str]) -> Map<String, Value> {
    names
        .iter()
        .filter_map(|&name| Some((name.into(), value(object, name)?)))
        .collect()
}

fn documents(
    object: &JsObject,
    key: &str,
    convert: impl Fn(&JsObject) -> Map<String, Value>,
) -> Value {
    let Ok(array) = object.get_named_property::<JsObject>(key) else {
        return Value::Null;
    };
    let Ok(count) = array.get_array_length() else {
        return Value::Null;
    };
    Value::Array(
        (0..count)
            .map(|i| {
                array
                    .get_element::<JsObject>(i)
                    .ok()
                    .map_or(Value::Null, |doc| Value::Object(convert(&doc)))
            })
            .collect(),
    )
}

fn json(value: impl serde::Serialize) -> Result<Value> {
    serde_json::to_value(value).map_err(|e| Error::from_reason(e.to_string()))
}

#[napi]
pub const RULE_VERSION: u32 = chunk::RULE_VERSION;

#[napi(catch_unwind, js_name = "chunkNote")]
pub fn chunk_note(env: Env, note: JsObject) -> Result<JsUnknown> {
    let output = serde_json::to_string(&chunk::chunk_note(&note_input(&note)))
        .map_err(|error| Error::from_reason(error.to_string()))?;
    let json: JsObject = env.get_global()?.get_named_property("JSON")?;
    let parse: JsFunction = json.get_named_property("parse")?;
    parse.call(None, &[env.create_string(&output)?])
}

#[napi(object)]
pub struct IndexedNote {
    pub fingerprint: Option<String>,
    pub chunks: Vec<IndexedChunk>,
}

#[napi(object)]
pub struct IndexedChunk {
    pub payload: String,
    pub title_text: String,
    pub body_text: String,
    pub title_tokens: String,
    pub body_tokens: String,
}

/// 某一篇出错时那一项是 null，不连累同批的其他笔记
#[napi(
    catch_unwind,
    js_name = "indexNotes",
    ts_return_type = "Promise<(IndexedNote | null)[]>"
)]
pub fn index_notes(notes: Vec<JsObject>) -> AsyncTask<Background<Vec<Option<IndexedNote>>>> {
    let inputs: Vec<_> = notes.iter().map(note_input).collect();
    Background::new(move || Ok(inputs.iter().map(index_one).collect()))
}

fn index_one(note: &chunk::Note) -> Option<IndexedNote> {
    let indexed = std::panic::catch_unwind(|| chunk::index_note(note))
        .ok()?
        .ok()?;
    Some(IndexedNote {
        fingerprint: indexed.fingerprint,
        chunks: indexed
            .chunks
            .into_iter()
            .map(|chunk| IndexedChunk {
                payload: chunk.payload,
                title_text: chunk.title_text,
                body_text: chunk.body_text,
                title_tokens: chunk.title_tokens,
                body_tokens: chunk.body_tokens,
            })
            .collect(),
    })
}

fn note_input(note: &JsObject) -> chunk::Note {
    let mut input = fields(
        note,
        &[
            "syncId",
            "localNoteId",
            "title",
            "content",
            "noteType",
            "indexEnabled",
            "isDeleted",
        ],
    );
    input.insert(
        "transcripts".into(),
        documents(note, "transcripts", |doc| {
            let mut doc_fields = fields(doc, &["audio", "revision", "text"]);
            doc_fields.insert(
                "segments".into(),
                documents(doc, "segments", |segment| {
                    fields(segment, &["text", "startMs", "endMs"])
                }),
            );
            doc_fields
        }),
    );
    chunk::Note(Value::Object(input))
}

#[napi(catch_unwind, js_name = "normalizeText")]
pub fn normalize_text(text: String) -> String {
    lexical::normalize(&text)
}

#[napi(catch_unwind, js_name = "buildQuery")]
pub fn build_query(text: String) -> Result<Value> {
    json(query::build_query(&text))
}

#[napi(catch_unwind, js_name = "chunkRange")]
pub fn chunk_range(text: String, start_byte: f64, end_byte: f64) -> Result<Value> {
    let valid = |offset: f64| offset >= 0.0 && offset <= text.len() as f64 && offset.fract() == 0.0;
    json(if valid(start_byte) && valid(end_byte) {
        chunk::utf16_range(&text, start_byte as usize, end_byte as usize)
    } else {
        None
    })
}
