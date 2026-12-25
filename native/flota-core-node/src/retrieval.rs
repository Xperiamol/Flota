use flota_core::retrieval::{chunk, lexical, query};
use napi::bindgen_prelude::*;
use napi::{JsFunction, JsObject, JsUnknown, ValueType};
use napi_derive::napi;
use serde_json::{Map, Value};

fn tokenize(text: &str) -> Result<String> {
    std::panic::catch_unwind(|| lexical::index_field(text))
        .map_err(|_| Error::from_reason("Native retrieval tokenizer failed"))
}

#[napi(js_name = "indexField")]
pub fn index_field(text: String) -> Result<String> {
    tokenize(&text)
}

#[napi(js_name = "indexFields")]
pub fn index_fields(texts: Vec<String>) -> Result<Vec<String>> {
    texts.iter().map(|text| tokenize(text)).collect()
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

#[napi(js_name = "chunkNote")]
pub fn chunk_note(env: Env, note: JsObject) -> Result<JsUnknown> {
    let mut input = fields(
        &note,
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
        documents(&note, "transcripts", |doc| {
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
    let output = serde_json::to_string(&chunk::chunk_note(&chunk::Note(Value::Object(input))))
        .map_err(|error| Error::from_reason(error.to_string()))?;
    let json: JsObject = env.get_global()?.get_named_property("JSON")?;
    let parse: JsFunction = json.get_named_property("parse")?;
    parse.call(None, &[env.create_string(&output)?])
}

#[napi(js_name = "normalizeText")]
pub fn normalize_text(text: String) -> String {
    lexical::normalize(&text)
}

#[napi(js_name = "buildQuery")]
pub fn build_query(text: String) -> Result<Value> {
    json(query::build_query(&text))
}

#[napi(js_name = "chunkRange")]
pub fn chunk_range(text: String, start_byte: f64, end_byte: f64) -> Result<Value> {
    let valid = |offset: f64| offset >= 0.0 && offset <= text.len() as f64 && offset.fract() == 0.0;
    json(if valid(start_byte) && valid(end_byte) {
        chunk::utf16_range(&text, start_byte as usize, end_byte as usize)
    } else {
        None
    })
}
