use flota_core::{archive, lexical};
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::path::Path;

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

#[napi(object)]
pub struct ZipEntry {
    pub name: String,
    pub path: Option<String>,
    pub data: Option<Buffer>,
}

pub struct ZipTask<T>(Option<Box<dyn FnOnce() -> Result<T> + Send>>);

impl<T> ZipTask<T> {
    fn new(run: impl FnOnce() -> Result<T> + Send + 'static) -> AsyncTask<Self>
    where
        Self: napi::Task,
    {
        AsyncTask::new(Self(Some(Box::new(run))))
    }
}

impl<T: Send + ToNapiValue + TypeName + 'static> napi::Task for ZipTask<T> {
    type Output = T;
    type JsValue = T;

    fn compute(&mut self) -> Result<T> {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let run = self
                .0
                .take()
                .ok_or_else(|| Error::from_reason("ZIP task already ran"))?;
            run()
        }))
        .map_err(|_| Error::from_reason("Native ZIP task failed"))?
    }

    fn resolve(&mut self, _env: Env, output: T) -> Result<T> {
        Ok(output)
    }
}

#[napi(js_name = "zipWrite")]
pub fn zip_write(dest: String, entries: Vec<ZipEntry>) -> AsyncTask<ZipTask<()>> {
    let entries: Result<Vec<_>> = entries
        .into_iter()
        .map(|ZipEntry { name, path, data }| {
            let source = match (path, data) {
                (Some(path), None) => archive::Source::File(path.into()),
                (None, Some(data)) => archive::Source::Bytes(data.to_vec()),
                _ => {
                    return Err(Error::from_reason(
                        "Each ZIP entry requires exactly one of path or data",
                    ))
                }
            };
            Ok(archive::Entry { name, source })
        })
        .collect();
    ZipTask::new(move || archive::write(Path::new(&dest), entries?).map_err(Error::from))
}

#[napi(js_name = "zipList")]
pub fn zip_list(file: String) -> AsyncTask<ZipTask<Vec<String>>> {
    ZipTask::new(move || archive::list(Path::new(&file)).map_err(Error::from))
}

#[napi(js_name = "zipExtract")]
pub fn zip_extract(file: String, names: Vec<String>, into: String) -> AsyncTask<ZipTask<()>> {
    ZipTask::new(move || {
        archive::extract(Path::new(&file), &names, Path::new(&into)).map_err(Error::from)
    })
}

#[napi(js_name = "decideSync")]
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
