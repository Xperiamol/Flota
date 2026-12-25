use crate::task::Background;
use flota_core::images::UnusedImages;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::sync::{Arc, Mutex};

/// 分批喂正文、在后台线程查找，不需要同时把所有正文留在内存里
#[napi(js_name = "UnusedImageScan")]
pub struct UnusedImageScan(Arc<Mutex<UnusedImages>>);

fn poisoned<T>(_: T) -> Error {
    Error::from_reason("Image scan already failed")
}

#[napi]
impl UnusedImageScan {
    #[napi(constructor, catch_unwind)]
    pub fn new(names: Vec<String>) -> Result<Self> {
        let scan = UnusedImages::new(names).map_err(Error::from_reason)?;
        Ok(Self(Arc::new(Mutex::new(scan))))
    }

    /// 返回还没找到引用的文件名
    #[napi(catch_unwind, ts_return_type = "Promise<string[]>")]
    pub fn scan(&self, texts: Vec<String>) -> AsyncTask<Background<Vec<String>>> {
        let state = self.0.clone();
        Background::new(move || {
            let mut state = state.lock().map_err(poisoned)?;
            texts.iter().for_each(|text| state.scan(text));
            Ok(state.names())
        })
    }
}
