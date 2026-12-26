//! 找出正文引用的图片、录音和附件。同步靠它决定要传哪些文件：漏一个，另一台设备就缺一张图。
use crate::js::{is_space, repair_surrogates};
use regex::{Captures, Regex};
use serde::de::{Deserializer, IgnoredAny, MapAccess, Visitor};
use serde_json::Value;
use std::collections::HashSet;
use std::sync::LazyLock;

#[derive(Debug, Default, PartialEq)]
pub struct References {
    /// 相对数据目录的路径，去重，保持出现顺序
    pub images: Vec<String>,
    /// 录音和附件
    pub files: Vec<String>,
}

/// JS 的 `\s`。Rust 的 `\s` 多了 U+0085、少了 BOM
const SPACE: &str = r"[\t-\r\p{Zs}\u{2028}\u{2029}\u{feff}]";
/// JS 的 `.` 不匹配这些换行
const NOT_NEWLINE: &str = r"[^\n\r\u{2028}\u{2029}]";

fn regex(pattern: &str) -> Regex {
    let pattern = pattern.replace("{S}", SPACE).replace("{ANY}", NOT_NEWLINE);
    Regex::new(&pattern).expect("built-in pattern")
}

macro_rules! pattern {
    ($name:ident, $pattern:literal) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| regex($pattern));
    };
}

pattern!(FRONT_MATTER, r"(?s)\A---{S}*\n(.*?)\n---{S}*(?:\n|\z)");
pattern!(
    COVER,
    r#"(?im)^{S}*(?:cover|thumbnail|banner|image|preview){S}*:{S}*['"]?((?:app://)?images/[^'"\n]+?)['"]?{S}*$"#
);
pattern!(MARKDOWN_IMAGE, r"!\[{ANY}*?\]\((?:app://)?(images/[^)]+)\)");
pattern!(HTML_IMAGE, r#"src=["'](?:app://)?(images/[^"']+)["']"#);
pattern!(RECORDING, r"!\[{ANY}*?\]\((?:app://)?(audio/[^)]+)\)");
pattern!(ATTACHMENT, r"\[[^\]]+\]\((?:app://)?(attachments/[^)]+)\)");

/// 正文可能来自网页剪藏或别的设备；带 `..` 或反斜杠的路径会读写到数据目录之外，
/// 以 `/` 结尾的是目录，不是文件
fn is_safe(path: &str) -> bool {
    !path.ends_with('/')
        && !path.contains(|c: char| c == '\\' || c < ' ')
        && !path.split('/').any(|part| part == "..")
}

fn keep(paths: impl Iterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    paths
        .filter(|path| is_safe(path) && seen.insert(path.clone()))
        .collect()
}

fn captured(found: Captures) -> String {
    found[1].to_owned()
}

fn covers(content: &str) -> Vec<String> {
    let Some(front) = FRONT_MATTER.captures(content) else {
        return Vec::new();
    };
    let body = front[1].replace(['\r', '\u{2028}', '\u{2029}'], "\n");
    COVER
        .captures_iter(&body)
        .map(|found| {
            let path = found[1].trim_matches(is_space);
            path.strip_prefix("app://").unwrap_or(path).to_owned()
        })
        .filter(|path| path.starts_with("images/"))
        .collect()
}

pub fn in_markdown(content: &str) -> References {
    let all = |pattern: &'static Regex| pattern.captures_iter(content).map(captured);
    References {
        images: keep(
            covers(content)
                .into_iter()
                .chain(all(&MARKDOWN_IMAGE))
                .chain(all(&HTML_IMAGE)),
        ),
        files: keep(
            all(&RECORDING)
                .chain(all(&ATTACHMENT))
                .map(|path| path.trim_matches(is_space).to_owned()),
        ),
    }
}

/// 只取顶层的 `fileMap`，其余内容跳过不解析
struct FileMap;

impl<'de> Visitor<'de> for FileMap {
    type Value = Value;

    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("a canvas")
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
        let mut files = Value::Null;
        while let Some(key) = map.next_key::<String>()? {
            if key == "fileMap" {
                files = map.next_value()?;
            } else {
                map.next_value::<IgnoredAny>()?;
            }
        }
        Ok(files)
    }
}

fn file_map(content: &str) -> serde_json::Result<Value> {
    let mut json = serde_json::Deserializer::from_str(content);
    let files = json.deserialize_map(FileMap)?;
    json.end()?;
    Ok(files)
}

/// 画布引用的图片；内容不是有效的画布时返回 `None`
pub fn in_canvas(content: &str) -> Option<Vec<String>> {
    let files = file_map(content)
        .or_else(|_| file_map(&repair_surrogates(content)))
        .ok()?;
    let entries: Vec<&Value> = match &files {
        Value::Object(files) => files.values().collect(),
        Value::Array(files) => files.iter().collect(),
        _ => Vec::new(),
    };
    let names = entries
        .into_iter()
        // 旧画布直接存文件名，新画布存 { fileName }
        .filter_map(|file| file.as_str().or_else(|| file.get("fileName")?.as_str()))
        .filter(|name| !name.is_empty())
        .map(|name| format!("images/whiteboard/{name}"));
    Some(keep(names))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markdown_references_keep_order_and_drop_unsafe_paths() {
        let found = in_markdown(
            "---\r\nCover: 'app://images/封面.png' \r\nbanner: images/b.jpg\n---\n\
             ![图](images/a b.png) ![](app://images/whiteboard/w.png)<img src='images/a b.png'>\n\
             ![跨\n行](images/no.png) ![越界](images/../x.png) ![目录](images/x/)\n\
             ![录音](audio/r.m4a) [件](app://attachments/ok.pdf ) [越](attachments/..\\x)",
        );
        assert_eq!(
            found.images,
            [
                "images/封面.png",
                "images/b.jpg",
                "images/a b.png",
                "images/whiteboard/w.png"
            ]
        );
        assert_eq!(found.files, ["audio/r.m4a", "attachments/ok.pdf"]);
    }

    #[test]
    fn canvas_references_cover_old_formats_and_broken_emoji() {
        let board = r#"{"fileMap":"旧值","elements":[{"text":"半个\ud83d","n":1e999}],
            "fileMap":{"a":"old.png","b":{"fileName":"new.png"},"c":null,"d":{"fileName":""},"e":"../x"}}"#;
        assert_eq!(
            in_canvas(board).unwrap(),
            ["images/whiteboard/old.png", "images/whiteboard/new.png"]
        );
        assert_eq!(in_canvas(r#"{"fileMap":null}"#), Some(Vec::new()));
        for damaged in ["", "null", "[]", "{", r#"{"fileMap":{}} x"#] {
            assert_eq!(in_canvas(damaged), None, "{damaged}");
        }
    }
}
