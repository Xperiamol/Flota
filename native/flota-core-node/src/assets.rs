use crate::task::Background;
use flota_core::assets;
use napi::bindgen_prelude::*;
use napi_derive::napi;
use std::path::Path;

#[napi(object)]
pub struct AssetReferences {
    pub images: Vec<String>,
    pub files: Vec<String>,
}

/// 正文引用的本地文件；画布内容损坏时得到 null
#[napi(
    catch_unwind,
    js_name = "assetReferences",
    ts_return_type = "Promise<AssetReferences | null>"
)]
pub fn asset_references(
    is_canvas: bool,
    content: String,
) -> AsyncTask<Background<Option<AssetReferences>>> {
    Background::new(move || {
        Ok(if is_canvas {
            assets::in_canvas(&content).map(|images| AssetReferences {
                images,
                files: Vec::new(),
            })
        } else {
            let found = assets::in_markdown(&content);
            Some(AssetReferences {
                images: found.images,
                files: found.files,
            })
        })
    })
}

/// 把 data URL 存成文件，返回文件名
#[napi(
    catch_unwind,
    js_name = "storeDataUrl",
    ts_return_type = "Promise<string>"
)]
pub fn store_data_url(dir: String, data_url: String) -> AsyncTask<Background<String>> {
    Background::new(move || assets::store_data_url(Path::new(&dir), &data_url).map_err(Error::from))
}
