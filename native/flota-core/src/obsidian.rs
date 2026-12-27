use crate::js::is_space;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

const SPACE: &str =
    r"[\t-\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]";

static FRONT: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(&format!(r"\A---{SPACE}*\n([\s\S]*?)\n---{SPACE}*\n")).unwrap());
static HEADING: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(&format!(
        r"(?:\A|[\r\n\u{{2028}}\u{{2029}}])#{SPACE}+([^\r\n\u{{2028}}\u{{2029}}]+)"
    ))
    .unwrap()
});
static TAG: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"#([a-zA-Z0-9_\u{4e00}-\u{9fa5}-]+)").unwrap());
static LINK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]").unwrap());
static WIKI_IMAGE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"!\[\[([^\]]+)\]\]").unwrap());
static MD_IMAGE: LazyLock<Regex> = LazyLock::new(|| {
    let non_space = &SPACE[1..SPACE.len() - 1];
    Regex::new(&format!(
        r#"!\[([^\]]*)\]\({SPACE}*(<[^>]+>|[^){non_space}]+)(?:{SPACE}+["'][^)]*["'])?{SPACE}*\)"#
    ))
    .unwrap()
});
static REMOTE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i-u)\A(?:[a-z][a-z0-9+.-]*:|//|images/)").unwrap());

#[derive(Clone)]
pub enum Field {
    Text(String),
    List(Vec<String>),
}

impl Field {
    fn truthy(&self) -> bool {
        !matches!(self, Self::Text(value) if value.is_empty())
    }
}

pub struct Image {
    pub kind: &'static str,
    pub original: String,
    pub path: String,
    pub alt: String,
}

pub struct ParsedNote {
    pub title: Field,
    pub content: String,
    pub tags: String,
    pub front_matter: Option<Vec<(String, Field)>>,
    pub images: Vec<Image>,
}

pub struct Parser {
    pub convert_links: bool,
    pub image_extensions: Vec<String>,
    pub windows_paths: bool,
}

impl Parser {
    pub fn parse(&self, text: &str, fallback_title: String) -> ParsedNote {
        let (front_matter, body) = split_front(text);
        let field = |name| {
            front_matter
                .as_ref()
                .and_then(|map| {
                    map.iter()
                        .find(|(key, _)| key == name)
                        .map(|(_, field)| field)
                })
                .filter(|value| value.truthy())
        };
        let title = field("title").cloned().unwrap_or_else(|| {
            Field::Text(
                HEADING
                    .captures(body)
                    .map_or(fallback_title, |m| m[1].trim_matches(is_space).to_owned()),
            )
        });

        let head_tags: &[String] = match field("tags") {
            Some(Field::Text(tag)) => std::slice::from_ref(tag),
            Some(Field::List(tags)) => tags,
            None => &[],
        };
        let mut seen = HashSet::new();
        let tags = head_tags
            .iter()
            .map(|tag| tag.strip_prefix('#').unwrap_or(tag))
            .chain(TAG.captures_iter(body).map(|m| m.get(1).unwrap().as_str()))
            .filter(|tag| seen.insert(*tag))
            .collect::<Vec<_>>()
            .join(",");
        let content = if self.convert_links {
            convert_links(body)
        } else {
            body.to_owned()
        };
        let images = self.images(&content);
        ParsedNote {
            title,
            content,
            tags,
            front_matter,
            images,
        }
    }

    fn basename<'a>(&self, target: &'a str) -> &'a str {
        let is_separator = |ch| ch == '/' || (self.windows_paths && ch == '\\');
        let target = if self.windows_paths
            && matches!(target.as_bytes(), [letter, b':', ..] if letter.is_ascii_alphabetic())
        {
            &target[2..]
        } else {
            target
        };
        target
            .trim_end_matches(is_separator)
            .rsplit(is_separator)
            .next()
            .unwrap_or_default()
    }

    fn image_stem<'a>(&self, target: &'a str) -> Option<&'a str> {
        let name = self.basename(target);
        let (stem, extension) = match name.rfind('.') {
            Some(index) if index > 0 && name != ".." => name.split_at(index),
            _ => ("", ""),
        };
        if target.is_empty() || !self.image_extensions.contains(&extension.to_lowercase()) {
            return None;
        }
        Some(if extension.is_empty() { name } else { stem })
    }

    fn images(&self, content: &str) -> Vec<Image> {
        if self.image_extensions.is_empty() {
            return Vec::new();
        }
        let wiki = WIKI_IMAGE.captures_iter(content).filter_map(|m| {
            let target = m[1]
                .split(['|', '#'])
                .next()
                .unwrap()
                .trim_matches(is_space);
            Some(Image {
                kind: "wiki",
                original: m[0].to_owned(),
                path: target.to_owned(),
                alt: self.image_stem(target)?.to_owned(),
            })
        });
        let markdown = MD_IMAGE.captures_iter(content).filter_map(|m| {
            let target = m[2].strip_prefix('<').unwrap_or(&m[2]);
            let target = target
                .strip_suffix('>')
                .unwrap_or(target)
                .trim_matches(is_space);
            if REMOTE.is_match(target) {
                return None;
            }
            let path = decode_uri(target).unwrap_or_else(|| target.to_owned());
            self.image_stem(&path)?;
            Some(Image {
                kind: "markdown",
                original: m[0].to_owned(),
                path,
                alt: m[1].to_owned(),
            })
        });
        wiki.chain(markdown).collect()
    }
}

type FrontMatter = Vec<(String, Field)>;

fn split_front(text: &str) -> (Option<FrontMatter>, &str) {
    let Some(m) = FRONT.captures(text) else {
        return (None, text);
    };
    let lines: Vec<_> = m[1].split('\n').collect();
    let mut first_line = HashMap::new();
    let mut field_index = HashMap::new();
    let mut fields = Vec::new();
    for (index, line) in lines.iter().enumerate() {
        let first = *first_line.entry(*line).or_insert(index);
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        if key.is_empty() {
            continue;
        }
        let key = key.trim_matches(is_space);
        // JavaScript assigned this name through Object.prototype rather than storing an own field.
        if key == "__proto__" {
            continue;
        }
        let mut value = value.trim_matches(is_space);
        for quote in ['"', '\''] {
            if value.starts_with(quote) && value.ends_with(quote) {
                value = value.get(1..value.len() - 1).unwrap_or_default();
                break;
            }
        }
        let list = if let Some(inner) = value
            .strip_prefix('[')
            .and_then(|value| value.strip_suffix(']'))
        {
            Some(
                inner
                    .split(',')
                    .map(|part| part.trim_matches(is_space).to_owned())
                    .collect(),
            )
        } else if matches!(key, "tags" | "aliases") {
            // Identical keys reuse the first identical source line in the legacy parser.
            let entries: Vec<_> = lines[first + 1..]
                .iter()
                .map_while(|line| line.strip_prefix("  - "))
                .map(|item| item.trim_matches(is_space).to_owned())
                .collect();
            (!entries.is_empty()).then_some(entries)
        } else {
            None
        };
        let field = list.map_or_else(|| Field::Text(value.to_owned()), Field::List);
        match field_index.get(key).copied() {
            Some(index) => fields[index] = (key.to_owned(), field),
            None => {
                field_index.insert(key, fields.len());
                fields.push((key.to_owned(), field));
            }
        }
    }
    (Some(fields), &text[m.get(0).unwrap().end()..])
}

fn convert_links(body: &str) -> String {
    let mut result = String::with_capacity(body.len());
    let mut start = 0;
    let mut last = 0;
    while let Some(m) = LINK.captures_at(body, start) {
        let full = m.get(0).unwrap();
        if full.start() > 0 && body.as_bytes()[full.start() - 1] == b'!' {
            start = full.start() + 1;
            continue;
        }
        result.push_str(&body[last..full.start()]);
        result.push('[');
        result.push_str(m.get(3).map_or(&m[1], |display| display.as_str()));
        result.push_str("](");
        result.push_str(&m[1]);
        if let Some(heading) = m.get(2) {
            result.push('#');
            result.push_str(heading.as_str());
        }
        result.push(')');
        last = full.end();
        start = last;
    }
    result.push_str(&body[last..]);
    result
}

fn decode_uri(target: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(target.len());
    let mut parts = target.split('%');
    bytes.extend_from_slice(parts.next()?.as_bytes());
    for part in parts {
        let hex = part.get(..2)?;
        if !hex.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return None;
        }
        let byte = u8::from_str_radix(hex, 16).ok()?;
        if b";/?:@&=+$,#".contains(&byte) {
            bytes.push(b'%');
            bytes.extend_from_slice(hex.as_bytes());
        } else {
            bytes.push(byte);
        }
        bytes.extend_from_slice(&part.as_bytes()[2..]);
    }
    String::from_utf8(bytes).ok()
}
