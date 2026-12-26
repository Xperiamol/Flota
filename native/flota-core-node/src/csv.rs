use crate::task::Background;
use flota_core::csv::{self, CsvError};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
pub struct CsvNote {
    pub title: String,
    pub content: String,
    pub tags: String,
    pub category: String,
    #[napi(js_name = "created_at")]
    pub created_at: Option<String>,
    #[napi(js_name = "updated_at")]
    pub updated_at: Option<String>,
}

/// 读出 CSV 里的笔记；格式不对时拒绝，错误信息可以直接给用户看
#[napi(
    catch_unwind,
    js_name = "readCsvNotes",
    ts_return_type = "Promise<CsvNote[]>"
)]
pub fn read_csv_notes(text: String) -> AsyncTask<Background<Vec<CsvNote>>> {
    Background::new(move || {
        let notes = csv::read_notes(&text).map_err(|error| {
            Error::from_reason(match error {
                CsvError::Empty => "CSV文件格式无效".to_string(),
                CsvError::UnclosedQuote { line } => format!("第 {line} 行的引号没有闭合"),
            })
        })?;
        Ok(notes
            .into_iter()
            .map(|note| CsvNote {
                title: note.title,
                content: note.content,
                tags: note.tags,
                category: note.category,
                created_at: note.created_at,
                updated_at: note.updated_at,
            })
            .collect())
    })
}
