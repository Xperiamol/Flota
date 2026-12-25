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
