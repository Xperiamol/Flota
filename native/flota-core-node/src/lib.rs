use flota_core::lexical;
use napi::bindgen_prelude::*;
use napi_derive::napi;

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
