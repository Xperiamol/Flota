pub mod odf;
pub mod pptx;
pub mod spreadsheet;
pub mod text;
pub mod xml;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConvertedDocument {
    pub markdown: String,
    pub skipped_images: u32,
}
