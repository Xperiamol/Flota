//! 旧数据是 JS 写的。这里放 JS 和 Rust 处理文字时不一样、又会影响结果的地方。
use std::borrow::Cow;

/// JS 的 `\s` 和 trim：把 BOM 当空白，不把 U+0085 当空白
pub fn is_space(c: char) -> bool {
    c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}')
}

/// 标题或正文从表情中间截断时，JSON.stringify 会写出单独的半个字符（如 `\ud83d`）。
/// JS 读得回来，serde_json 会拒绝整份内容；这里把它换成 `\ufffd`。没有问题的内容原样返回。
pub fn repair_surrogates(json: &str) -> Cow<'_, str> {
    let bytes = json.as_bytes();
    let unit = |at: usize| {
        let hex = bytes.get(at..at + 6)?.strip_prefix(b"\\u")?;
        u16::from_str_radix(std::str::from_utf8(hex).ok()?, 16).ok()
    };
    let mut repaired: Option<Vec<u8>> = None;
    let mut at = 0;
    while let Some(step) = bytes[at..].iter().position(|&byte| byte == b'\\') {
        at += step;
        at += match unit(at) {
            Some(0xd800..=0xdbff) if matches!(unit(at + 6), Some(0xdc00..=0xdfff)) => 12,
            Some(0xd800..=0xdfff) => {
                let output = repaired.get_or_insert_with(|| bytes.to_vec());
                output[at..at + 6].copy_from_slice(b"\\ufffd");
                6
            }
            Some(_) => 6,
            // 普通转义占两个字节，`\\ud83d` 里的反斜杠不能当成转义开头
            None => 2,
        };
        if at >= bytes.len() {
            break;
        }
    }
    match repaired {
        Some(bytes) => String::from_utf8(bytes)
            .expect("only ASCII escapes were replaced")
            .into(),
        None => json.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_lone_surrogates_are_replaced() {
        for (input, expected) in [
            (r#""\ud83d\ude00""#, r#""\ud83d\ude00""#),
            (r#""半\ud83d""#, r#""半\ufffd""#),
            (
                r#""\ude00\ud83d\ud83d\ude00""#,
                r#""\ufffd\ufffd\ud83d\ude00""#,
            ),
            (r#""\\ud83d""#, r#""\\ud83d""#),
            (r#""\\\ud83d""#, r#""\\\ufffd""#),
            (r#""\n\u00e9""#, r#""\n\u00e9""#),
            (r#"\"#, r#"\"#),
            (r#"\u12"#, r#"\u12"#),
            (r#"\u字字"#, r#"\u字字"#),
            ("", ""),
        ] {
            assert_eq!(repair_surrogates(input), expected, "{input}");
        }
    }
}
