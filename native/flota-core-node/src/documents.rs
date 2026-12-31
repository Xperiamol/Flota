use crate::task::Background;
use flota_core::documents::{odf, pptx, spreadsheet, ConvertedDocument};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object, object_from_js = false)]
pub struct NativeDocumentResult {
    pub markdown: String,
    pub skipped_images: u32,
}

impl From<ConvertedDocument> for NativeDocumentResult {
    fn from(doc: ConvertedDocument) -> Self {
        Self {
            markdown: doc.markdown,
            skipped_images: doc.skipped_images,
        }
    }
}

#[napi(catch_unwind, js_name = "pptxToMarkdown")]
pub fn pptx_to_markdown(buffer: Buffer) -> AsyncTask<Background<NativeDocumentResult>> {
    let bytes = buffer.to_vec();
    Background::new(move || {
        pptx::pptx_to_markdown(&bytes)
            .map(NativeDocumentResult::from)
            .map_err(Error::from_reason)
    })
}

#[napi(catch_unwind, js_name = "odfToMarkdown")]
pub fn odf_to_markdown(buffer: Buffer) -> AsyncTask<Background<NativeDocumentResult>> {
    let bytes = buffer.to_vec();
    Background::new(move || {
        odf::odf_to_markdown(&bytes)
            .map(NativeDocumentResult::from)
            .map_err(Error::from_reason)
    })
}

/// xlsx / xlsm / ods；返回 null 表示有没对照过的写法，由 SheetJS 处理
#[napi(
    catch_unwind,
    js_name = "spreadsheetToMarkdown",
    ts_return_type = "Promise<string | null>"
)]
pub fn spreadsheet_to_markdown(buffer: Buffer) -> AsyncTask<Background<Option<String>>> {
    let bytes = buffer.to_vec();
    Background::new(move || {
        spreadsheet::spreadsheet_to_markdown(&bytes).map_err(Error::from_reason)
    })
}
