//! 笔记用到的本地文件：正文里引用了哪些、画布图片怎么落盘。
mod refs;
mod store;

pub use refs::{in_canvas, in_markdown, References};
pub use store::store_data_url;
