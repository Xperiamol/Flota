//! 笔记指纹。手机端用同一套规则（夹具见 tests/fixtures/sync-decide.json 和安卓的 HashUtil），
//! 改一个字节就会让所有设备以为全部笔记都变了。
use md5::{Digest, Md5};
use std::borrow::Cow;
use std::fmt::Write;

fn md5(text: &str) -> String {
    format!("{:x}", Md5::digest(text.as_bytes()))
}

/// 开头 frontmatter 里的 updated_at 不算内容变化
fn without_updated_at(content: &str) -> Cow<'_, str> {
    let Some((front, rest)) = content
        .strip_prefix("---\n")
        .and_then(|body| body.split_once("\n---"))
    else {
        return content.into();
    };
    // JS 的 trim 把 BOM 当空白、不把 U+0085 当空白
    let space = |c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}');
    let kept: Vec<_> = front
        .split('\n')
        .filter(|line| !line.trim_start_matches(space).starts_with("updated_at:"))
        .collect();
    format!("---\n{}\n---{rest}", kept.join("\n")).into()
}

fn canvas_json(title: &str, content: &str) -> String {
    let quote = |text| serde_json::Value::from(text).to_string();
    format!(
        r#"{{"content":{},"title":{}}}"#,
        quote(content),
        quote(title)
    )
}

pub fn note_hash(note_type: &str, title: &str, content: &str) -> String {
    if note_type == "whiteboard" {
        md5(&canvas_json(title, content))
    } else {
        md5(&without_updated_at(content))
    }
}

/// 内容是否就是云端记录的那一版。画布还要认旧安卓版用 Gson 转义后算出的指纹
pub fn matches_note(is_canvas: bool, title: &str, content: &str, hash: &str) -> bool {
    if !is_canvas {
        return note_hash("markdown", title, content) == hash;
    }
    let json = canvas_json(title, content);
    if md5(&json) == hash {
        return true;
    }
    let mut escaped = String::with_capacity(json.len());
    for c in json.chars() {
        if matches!(c, '<' | '>' | '&' | '=' | '\'' | '\u{2028}' | '\u{2029}') {
            let _ = write!(escaped, "\\u{:04x}", c as u32);
        } else {
            escaped.push(c);
        }
    }
    md5(&escaped) == hash
}
