use crate::task::Background;
use flota_core::documents::{odf, pptx, ConvertedDocument};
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
