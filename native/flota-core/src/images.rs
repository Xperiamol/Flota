//! 找出没有任何正文提到的图片。
//!
//! 只看文件名在正文里有没有出现，不解析语法：尖括号、标题、`\(` 转义、`%20`、HTML、画布 JSON
//! 的写法各不相同，漏认一种就会删掉正在用的图片。宁可少删，不可误删。
use aho_corasick::AhoCorasick;
use std::borrow::Cow;
use unicode_normalization::{is_nfc, UnicodeNormalization};

pub struct UnusedImages {
    names: Vec<String>,
    unused: Vec<bool>,
    left: usize,
    matcher: AhoCorasick,
}

/// macOS 的文件名可能是分解形式，正文里通常是合成形式
fn fold(text: &str) -> String {
    let lower = text.to_lowercase();
    if is_nfc(&lower) {
        lower
    } else {
        lower.nfc().collect()
    }
}

/// 只还原写对了的 `%XX`：正文里常有「涨了 100%」，不能因此放弃整篇
fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let hex = |at: usize| Some((*bytes.get(at)? as char).to_digit(16)? as u8);
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match (bytes[at], hex(at + 1), hex(at + 2)) {
            (b'%', Some(high), Some(low)) => {
                out.push(high << 4 | low);
                at += 3;
            }
            (byte, ..) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    (out.len() != bytes.len()).then(|| String::from_utf8_lossy(&out).into_owned())
}

impl UnusedImages {
    pub fn new(names: Vec<String>) -> Result<Self, String> {
        let matcher = AhoCorasick::new(names.iter().map(|name| fold(name)))
            .map_err(|error| error.to_string())?;
        Ok(Self {
            unused: vec![true; names.len()],
            left: names.len(),
            names,
            matcher,
        })
    }

    pub fn scan(&mut self, text: &str) {
        if self.left == 0 {
            return;
        }
        let text = if text.contains('\\') {
            Cow::Owned(text.replace('\\', ""))
        } else {
            Cow::Borrowed(text)
        };
        self.mark(&text);
        if let Some(decoded) = percent_decode(&text) {
            self.mark(&decoded);
        }
    }

    fn mark(&mut self, text: &str) {
        for hit in self.matcher.find_overlapping_iter(&fold(text)) {
            let unused = &mut self.unused[hit.pattern()];
            self.left -= usize::from(*unused);
            *unused = false;
        }
    }

    pub fn names(&self) -> Vec<String> {
        self.names
            .iter()
            .zip(&self.unused)
            .filter(|(_, &unused)| unused)
            .map(|(name, _)| name.clone())
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unused(names: &[&str], texts: &[&str]) -> Vec<String> {
        let mut scan =
            UnusedImages::new(names.iter().map(|name| name.to_string()).collect()).unwrap();
        texts.iter().for_each(|text| scan.scan(text));
        scan.names()
    }

    #[test]
    fn every_way_of_writing_a_reference_counts() {
        let texts = [
            r#"![](<images/1700_ab.png>) ![a](images/1701_cd.jpg "标题")"#,
            r#"<img src="app://images/1702_ef.webp" width="300">"#,
            r"![](images/paste\(1\).png) ![](images/my%20photo.png) ![](images/1704\_x.png)",
            r#"{"fileMap":{"f1":{"fileName":"1703_gh.png"},"f2":"1705_ij.PNG"}}"#,
            "---\ncover: images/1706_kl.jpeg\n---\n正文",
            r#"{"content":"换行\nimages/1707_mn.png"}"#,
        ];
        let names = [
            "1700_ab.png",
            "1701_cd.jpg",
            "1702_ef.webp",
            "paste(1).png",
            "my photo.png",
            "1704_x.png",
            "1703_gh.png",
            "1705_ij.png",
            "1706_kl.jpeg",
            "1707_mn.png",
        ];
        assert_eq!(unused(&names, &texts), Vec::<String>::new());
    }

    #[test]
    fn only_names_that_never_appear_are_unused() {
        let texts = ["![](images/1700_ab.png)", "", "a.png 之外"];
        assert_eq!(
            unused(
                &["1700_ab.png", "1799_zz.png", "A.png", "other photo.png"],
                &texts
            ),
            ["1799_zz.png", "other photo.png"]
        );
        assert_eq!(unused(&["a.png"], &[]), ["a.png"]);
        assert_eq!(unused(&[], &["a.png"]), Vec::<String>::new());
    }

    #[test]
    fn a_stray_percent_sign_does_not_hide_other_references() {
        assert_eq!(
            unused(
                &["my photo.png", "图 1.png"],
                &["涨了 100%，![](my%20photo.png) ![](%E5%9B%BE%201.png) %E5%9B"]
            ),
            Vec::<String>::new()
        );
    }

    #[test]
    fn overlapping_and_decomposed_names_are_found() {
        assert_eq!(
            unused(&["b.png", "ab.png"], &["images/ab.png"]),
            Vec::<String>::new()
        );
        assert_eq!(
            unused(&["cafe\u{301}.png"], &["images/CAFÉ.png"]),
            Vec::<String>::new()
        );
    }
}
