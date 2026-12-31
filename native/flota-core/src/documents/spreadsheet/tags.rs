//! 顺着原文走的标签扫描。只认规整的写法（双引号属性、没有注释和 CDATA），其余交回 SheetJS
use super::Stop;
use std::borrow::Cow;

#[derive(Clone, Copy)]
pub struct Tag<'a> {
    /// 含命名空间前缀
    pub full_name: &'a str,
    pub closing: bool,
    pub empty: bool,
    attrs: &'a str,
    pub start: usize,
    pub end: usize,
}

impl<'a> Tag<'a> {
    pub fn name(&self) -> &'a str {
        local(self.full_name)
    }

    pub fn opens(&self, name: &str) -> bool {
        !self.closing && !self.empty && self.name() == name
    }

    pub fn closes(&self, name: &str) -> bool {
        self.closing && self.name() == name
    }

    pub fn attrs(&self) -> impl Iterator<Item = (&'a str, &'a str)> {
        let mut parts = self.attrs.split('"');
        std::iter::from_fn(move || {
            let name = parts.next()?.trim_start().strip_suffix('=')?;
            Some((name, parts.next()?))
        })
    }

    /// 按本地名取属性，没有解转义；重名时取最后一个
    pub fn attr(&self, name: &str) -> Option<&'a str> {
        self.attrs()
            .filter(|(key, _)| local(key) == name)
            .last()
            .map(|(_, value)| value)
    }
}

fn local(name: &str) -> &str {
    name.split_once(':').map_or(name, |(_, local)| local)
}

pub struct Tags<'a> {
    text: &'a str,
    at: usize,
}

impl<'a> Tags<'a> {
    pub fn new(text: &'a str) -> Self {
        Self { text, at: 0 }
    }

    pub fn next(&mut self) -> Result<Option<Tag<'a>>, Stop> {
        let bytes = self.text.as_bytes();
        loop {
            let Some(offset) = self.text[self.at..].find('<') else {
                return Ok(None);
            };
            let start = self.at + offset;
            if self.text[start..].starts_with("<?") {
                self.at = start + self.text[start..].find("?>").ok_or(Stop::Unsupported)? + 2;
                continue;
            }
            let closing = bytes.get(start + 1) == Some(&b'/');
            let name_start = start + 1 + usize::from(closing);
            let name_len = self.text[name_start..]
                .find(|c: char| {
                    c.is_ascii_whitespace() || matches!(c, '/' | '>' | '<' | '"' | '\'' | '!' | '=')
                })
                .filter(|len| *len > 0)
                .ok_or(Stop::Unsupported)?;
            let name_end = name_start + name_len;
            let mut end = name_end;
            loop {
                match bytes.get(end) {
                    Some(b'>') => break,
                    Some(b'"') => {
                        let close =
                            end + 1 + self.text[end + 1..].find('"').ok_or(Stop::Unsupported)?;
                        let spaced = matches!(
                            bytes.get(close + 1),
                            Some(b' ' | b'\t' | b'\r' | b'\n' | b'/' | b'>')
                        );
                        if bytes[end - 1] != b'=' || bytes[end - 2].is_ascii_whitespace() || !spaced
                        {
                            return Err(Stop::Unsupported);
                        }
                        end = close + 1;
                    }
                    Some(b'<' | b'\'') | None => return Err(Stop::Unsupported),
                    Some(_) => end += 1,
                }
            }
            let empty = bytes[end - 1] == b'/' && !closing;
            self.at = end + 1;
            return Ok(Some(Tag {
                full_name: &self.text[name_start..name_end],
                closing,
                empty,
                attrs: &self.text[name_end..end - usize::from(empty)],
                start,
                end: self.at,
            }));
        }
    }

    /// 从开始标签之后读到同名结束标签，返回中间的原文
    pub fn inner(&mut self, open: &Tag) -> Result<&'a str, Stop> {
        while let Some(tag) = self.next()? {
            if tag.closes(open.name()) {
                return Ok(&self.text[open.end..tag.start]);
            }
            if tag.opens(open.name()) {
                break;
            }
        }
        Err(Stop::Unsupported)
    }
}

/// 还原 XML 实体，再还原 Excel 的 `_x000D_` 写法
pub fn unescape(text: &str) -> Result<Cow<'_, str>, Stop> {
    let mut out = Cow::Borrowed(text);
    if text.contains('&') {
        out = Cow::Owned(decode_entities(text)?);
    }
    if out.contains("_x") || out.contains("_X") {
        out = Cow::Owned(decode_escapes(&out)?);
    }
    Ok(out)
}

fn character(code: Option<u32>) -> Result<char, Stop> {
    // 超出基本平面的字符 SheetJS 会截断，成对的代理项要合起来看，都交回去
    code.filter(|code| *code <= 0xffff)
        .and_then(char::from_u32)
        .ok_or(Stop::Unsupported)
}

fn decode_entities(text: &str) -> Result<String, Stop> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let entity = rest[1..].split_once(';').map(|(entity, _)| entity);
        let decoded = match entity {
            Some("quot") => '"',
            Some("apos") => '\'',
            Some("gt") => '>',
            Some("lt") => '<',
            Some("amp") => '&',
            Some(entity) if entity.starts_with('#') => {
                let code = match entity[1..].strip_prefix(['x', 'X']) {
                    Some(hex) => u32::from_str_radix(hex, 16),
                    None => entity[1..].parse(),
                };
                character(code.ok())?
            }
            _ => return Err(Stop::Unsupported),
        };
        out.push(decoded);
        rest = &rest[entity.map_or(0, str::len) + 2..];
    }
    out.push_str(rest);
    Ok(out)
}

fn decode_escapes(text: &str) -> Result<String, Stop> {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(at) = rest.find('_') {
        out.push_str(&rest[..at]);
        rest = &rest[at..];
        let code = rest
            .get(1..7)
            .filter(|code| code.starts_with(['x', 'X']) && code.ends_with('_'))
            .map(|code| &code[1..5])
            .filter(|hex| hex.bytes().all(|byte| byte.is_ascii_hexdigit()));
        if let Some(hex) = code {
            out.push(character(u32::from_str_radix(hex, 16).ok())?);
            rest = &rest[7..];
        } else {
            out.push('_');
            rest = &rest[1..];
        }
    }
    out.push_str(rest);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unescapes_entities_and_excel_escapes() {
        assert_eq!(unescape("a&lt;b&#10;&#x4e2d;").ok().unwrap(), "a<b\n中");
        assert_eq!(
            unescape("_x000D_x_x0041_ _x41_").ok().unwrap(),
            "\rxA _x41_"
        );
        assert!(unescape("&#x1F600;").is_err());
        assert!(unescape("&nbsp;").is_err());
    }

    #[test]
    fn walks_tags_and_rejects_loose_markup() {
        let mut tags = Tags::new(r#"<?xml version="1.0"?><x:c r="A1" t="s>"><v/></x:c>"#);
        let tag = tags.next().ok().unwrap().unwrap();
        assert!(tag.opens("c"));
        assert_eq!(
            (tag.attr("r"), tag.attr("t"), tag.attr("s")),
            (Some("A1"), Some("s>"), None)
        );
        assert_eq!(tags.inner(&tag).ok().unwrap(), "<v/>");
        for text in [
            "<!-- -->",
            "<a b='1'/>",
            "<a b = \"1\"/>",
            "<a",
            "<a b=\"1\"c=\"2\">",
        ] {
            assert!(Tags::new(text).next().is_err(), "{text}");
        }
    }
}
