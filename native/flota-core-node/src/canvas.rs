use crate::task::Background;
use flota_core::canvas;
use napi_derive::napi;

#[napi(object)]
pub struct CanvasSummary {
    pub live: u32,
    pub images: u32,
    pub shapes: u32,
    pub text_count: u32,
    pub texts: Vec<String>,
    pub words: String,
}

/// 不是有效的画布时得到 null
#[napi(
    catch_unwind,
    js_name = "summarizeCanvas",
    ts_return_type = "Promise<CanvasSummary | null>"
)]
pub fn summarize_canvas(
    content: String,
) -> napi::bindgen_prelude::AsyncTask<Background<Option<CanvasSummary>>> {
    Background::new(move || {
        Ok(canvas::summarize(&content).map(|summary| CanvasSummary {
            live: summary.live,
            images: summary.images,
            shapes: summary.shapes,
            text_count: summary.text_count,
            texts: summary.texts,
            words: summary.words,
        }))
    })
}
