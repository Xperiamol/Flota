//! 画布正文的摘要。列表只需要几个数字和开头的文字，不必把整份画布交给界面。
use serde::{Deserialize, Deserializer};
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
    #[serde(default, rename = "isDeleted")]
    deleted: Option<bool>,
}

/// `elements: null` 当作空画布
fn lenient<'de: 'a, 'a, D: Deserializer<'de>>(input: D) -> Result<Vec<Element<'a>>, D::Error> {
    Ok(Option::deserialize(input)?.unwrap_or_default())
}

/// 不是有效的画布时返回 `None`
pub fn summarize(content: &str) -> Option<Summary> {
    let canvas: Canvas = serde_json::from_str(content).ok()?;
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
    Some(summary)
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
