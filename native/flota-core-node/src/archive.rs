use crate::task::Background;
use flota_core::archive;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::path::Path;

#[napi(object)]
pub struct ZipEntry {
    pub name: String,
    pub path: Option<String>,
    pub data: Option<Buffer>,
}

#[napi(catch_unwind, js_name = "zipWrite")]
pub fn zip_write(dest: String, entries: Vec<ZipEntry>) -> AsyncTask<Background<()>> {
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
    Background::new(move || archive::write(Path::new(&dest), entries?).map_err(Error::from))
}

#[napi(catch_unwind, js_name = "zipList")]
pub fn zip_list(file: String) -> AsyncTask<Background<Vec<String>>> {
    Background::new(move || archive::list(Path::new(&file)).map_err(Error::from))
}

#[napi(catch_unwind, js_name = "zipExtract")]
pub fn zip_extract(file: String, names: Vec<String>, into: String) -> AsyncTask<Background<()>> {
    Background::new(move || {
        archive::extract(Path::new(&file), &names, Path::new(&into)).map_err(Error::from)
    })
}
