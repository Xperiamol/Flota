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

#[napi(catch_unwind, js_name = "zipWrite")]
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

#[napi(catch_unwind, js_name = "zipList")]
pub fn zip_list(file: String) -> AsyncTask<ZipTask<Vec<String>>> {
    ZipTask::new(move || archive::list(Path::new(&file)).map_err(Error::from))
}

#[napi(catch_unwind, js_name = "zipExtract")]
pub fn zip_extract(file: String, names: Vec<String>, into: String) -> AsyncTask<ZipTask<()>> {
    ZipTask::new(move || {
        archive::extract(Path::new(&file), &names, Path::new(&into)).map_err(Error::from)
    })
}
