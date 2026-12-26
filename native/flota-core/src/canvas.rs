//! 画布正文的摘要。列表只需要几个数字和开头的文字，不必把整份画布交给界面。
use crate::js::repair_surrogates;
use serde::{Deserialize, Deserializer};
use serde_json::Value;
use std::borrow::Cow;

/// 文字总量够列表显示就停；单段也不超过这个长度
const TEXT_BUDGET: usize = 400;

#[derive(Debug, Default, PartialEq)]
pub struct Summary {
    /// 没有被删除的元素数
    pub live: u32,
    pub images: u32,
    pub shapes: u32,
    pub text_count: u32,
    /// 按画布里的顺序，前几段非空文字的原文
    pub texts: Vec<String>,
    /// 搜索用：画布上所有看得见的文字，一段一行。
    /// 直接搜 JSON 的话，“text”“type”这类字段名会命中每一张画布
    pub words: String,
}

#[derive(Deserialize)]
struct Canvas<'a> {
    #[serde(default, borrow, deserialize_with = "lenient")]
    elements: Vec<Element<'a>>,
}

#[derive(Default, Deserialize)]
struct Element<'a> {
    #[serde(default, borrow, rename = "type")]
    kind: Cow<'a, str>,
    #[serde(default, borrow)]
    text: Option<Cow<'a, str>>,
    /// 自动换行前的原文：`text` 里可能被插入了换行
    #[serde(default, borrow, rename = "originalText")]
    original: Option<Cow<'a, str>>,
    /// 画框的名字
    #[serde(default, borrow)]
    name: Option<Cow<'a, str>>,
    #[serde(default, borrow)]
    link: Option<Cow<'a, str>>,
    /// Mermaid、SVG 的源码存在这里
    #[serde(default, rename = "customData")]
    custom: Option<Value>,
    #[serde(default, rename = "isDeleted")]
    deleted: Option<bool>,
}

/// `elements: null` 当作空画布
fn lenient<'de, T: Deserialize<'de>, D: Deserializer<'de>>(input: D) -> Result<Vec<T>, D::Error> {
    Ok(Option::deserialize(input)?.unwrap_or_default())
}

/// 不是有效的画布时返回 `None`
pub fn summarize(content: &str) -> Option<Summary> {
    if let Ok(canvas) = serde_json::from_str(content) {
        return Some(count(&canvas));
    }
    let repaired = repair_surrogates(content);
    serde_json::from_str(&repaired)
        .ok()
        .map(|canvas| count(&canvas))
}

fn count(canvas: &Canvas) -> Summary {
    let mut summary = Summary::default();
    let mut budget = TEXT_BUDGET;
    for element in &canvas.elements {
        if element.deleted == Some(true) {
            continue;
        }
        summary.live += 1;
        match &*element.kind {
            "image" => summary.images += 1,
            "text" => {}
            _ => summary.shapes += 1,
        }
        for text in [&element.text, &element.name, &element.link]
            .into_iter()
            .flatten()
        {
            push_word(text, &mut summary.words);
        }
        if element.original != element.text {
            push_word(
                element.original.as_deref().unwrap_or_default(),
                &mut summary.words,
            );
        }
        if let Some(custom) = &element.custom {
            push_strings(custom, &mut summary.words);
        }
        let text = element.text.as_deref().unwrap_or_default().trim();
        if text.is_empty() {
            continue;
        }
        summary.text_count += 1;
        if budget > 0 {
            let head: String = text.chars().take(budget).collect();
            budget -= head.chars().count();
            summary.texts.push(head);
        }
    }
    summary
}

/// 收集里面所有的字符串值
fn push_strings(value: &Value, words: &mut String) {
    match value {
        Value::String(text) => push_word(text, words),
        Value::Array(items) => items.iter().for_each(|item| push_strings(item, words)),
        Value::Object(fields) => fields.values().for_each(|item| push_strings(item, words)),
        _ => {}
    }
}

fn push_word(text: &str, words: &mut String) {
    let text = text.trim();
    if !text.is_empty() {
        words.push_str(text);
        words.push('\n');
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_live_elements_and_keeps_leading_text() {
        let content = r#"{"type":"excalidraw","elements":[
            {"type":"text","text":" 标题\n\u4e00 ","x":1.5},
            {"type":"rectangle","text":null},
            {"type":"text","text":"  "},
            {"type":"image","fileId":"a"},
            {"type":"text","text":"删掉的","isDeleted":true}
        ],"fileMap":{"a":{"path":"x"}}}"#;
        let summary = summarize(content).unwrap();
        assert_eq!(
            (
                summary.live,
                summary.images,
                summary.shapes,
                summary.text_count
            ),
            (4, 1, 1, 1),
            "{summary:?}"
        );
        assert_eq!(summary.texts, ["标题\n一"]);
    }

    #[test]
    fn words_hold_visible_text_not_json_keys() {
        let content = r#"{"type":"excalidraw","elements":[
            {"type":"text","text":"Road\nmap","originalText":"Road map"},
            {"type":"frame","name":"第一季度"},
            {"type":"image","customData":{"mermaid":{"source":"graph TD; 登录-->首页"}}},
            {"type":"text","text":"删掉的","isDeleted":true}
        ]}"#;
        assert_eq!(
            summarize(content).unwrap().words,
            "Road\nmap\nRoad map\n第一季度\ngraph TD; 登录-->首页\n"
        );
    }

    #[test]
    fn text_cut_inside_an_emoji_does_not_hide_the_canvas() {
        let content = r#"{"elements":[{"type":"text","text":"半个\ud83d"}]}"#;
        assert_eq!(summarize(content).unwrap().texts, ["半个\u{fffd}"]);
    }

    #[test]
    fn long_text_is_cut_on_a_character_boundary() {
        let content = format!(
            r#"{{"elements":[{{"type":"text","text":"{}"}}]}}"#,
            "画".repeat(999)
        );
        assert_eq!(
            summarize(&content).unwrap().texts[0].chars().count(),
            TEXT_BUDGET
        );
    }

    #[test]
    fn empty_and_damaged_canvases_are_told_apart() {
        assert_eq!(summarize("{}"), Some(Summary::default()));
        assert_eq!(summarize(r#"{"elements":null}"#), Some(Summary::default()));
        assert_eq!(summarize("{"), None);
        assert_eq!(summarize("not json"), None);
    }
}
