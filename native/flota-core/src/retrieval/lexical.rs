use serde::Deserialize;
use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::OnceLock;

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Cjk,
    Word,
    Mark,
    Other,
}

#[derive(Deserialize)]
struct UnicodeTable {
    combining: HashMap<u32, u8>,
    decomposition: HashMap<u32, String>,
    composition: HashMap<String, u32>,
    folding: HashMap<u32, String>,
    ranges: Vec<(u32, u32, Kind)>,
}

struct UnicodeData {
    combining: HashMap<u32, u8>,
    decomposition: HashMap<u32, String>,
    composition: HashMap<(u32, u32), u32>,
    folding: HashMap<u32, String>,
    ranges: Vec<(u32, u32, Kind)>,
}

fn unicode_data() -> &'static UnicodeData {
    static DATA: OnceLock<UnicodeData> = OnceLock::new();
    DATA.get_or_init(|| {
        let table: UnicodeTable = serde_json::from_str(include_str!("unicode-13.json"))
            .expect("valid embedded Unicode table");
        UnicodeData {
            combining: table.combining,
            decomposition: table.decomposition,
            composition: table
                .composition
                .into_iter()
                .map(|(pair, value)| {
                    let (a, b) = pair.split_once(',').expect("Unicode composition pair");
                    (
                        (
                            a.parse().expect("first scalar"),
                            b.parse().expect("second scalar"),
                        ),
                        value,
                    )
                })
                .collect(),
            folding: table.folding,
            ranges: table.ranges,
        }
    })
}

impl UnicodeData {
    fn combining(&self, cp: u32) -> u8 {
        self.combining.get(&cp).copied().unwrap_or_default()
    }

    fn compose(&self, a: u32, b: u32) -> Option<u32> {
        if (0x1100..=0x1112).contains(&a) && (0x1161..=0x1175).contains(&b) {
            return Some(0xac00 + ((a - 0x1100) * 21 + b - 0x1161) * 28);
        }
        if (0xac00..=0xd7a3).contains(&a)
            && (a - 0xac00).is_multiple_of(28)
            && (0x11a8..=0x11c2).contains(&b)
        {
            return Some(a + b - 0x11a7);
        }
        self.composition.get(&(a, b)).copied()
    }

    fn flush_marks(&self, marks: &mut [u32]) {
        marks.sort_by_key(|&cp| self.combining(cp));
    }
}

pub fn normalize(text: &str) -> String {
    if text.is_ascii() && !text.contains('\r') {
        return text.to_ascii_lowercase();
    }
    let data = unicode_data();
    let mut decomposed = Vec::with_capacity(text.len());
    let mut marks_start = 0;
    let mut chars = text.chars().peekable();
    while let Some(mut c) = chars.next() {
        if c == '\r' {
            chars.next_if_eq(&'\n');
            c = '\n';
        }
        let cp = u32::from(c);
        if (0xac00..=0xd7a3).contains(&cp) {
            data.flush_marks(&mut decomposed[marks_start..]);
            let s = cp - 0xac00;
            decomposed.extend([0x1100 + s / 588, 0x1161 + s % 588 / 28]);
            if s % 28 != 0 {
                decomposed.push(0x11a7 + s % 28);
            }
            marks_start = decomposed.len();
            continue;
        }
        let mut utf8 = [0; 4];
        let units = data
            .decomposition
            .get(&cp)
            .map_or_else(|| c.encode_utf8(&mut utf8) as &str, String::as_str);
        for unit in units.chars().map(u32::from) {
            if data.combining(unit) == 0 {
                data.flush_marks(&mut decomposed[marks_start..]);
                marks_start = decomposed.len() + 1;
            }
            decomposed.push(unit);
        }
    }
    data.flush_marks(&mut decomposed[marks_start..]);

    // Compact the decomposed scalars in place, keeping the active starter's index.
    let mut starter: Option<usize> = None;
    let mut previous_class = 0;
    let mut len = 0;
    for read_pos in 0..decomposed.len() {
        let cp = decomposed[read_pos];
        let class = data.combining(cp);
        if let Some(pos) = starter.filter(|_| previous_class == 0 || previous_class < class) {
            if let Some(replacement) = data.compose(decomposed[pos], cp) {
                decomposed[pos] = replacement;
                continue;
            }
        }
        if class == 0 {
            starter = Some(len);
        }
        decomposed[len] = cp;
        len += 1;
        previous_class = class;
    }

    let mut normalized = String::with_capacity(text.len());
    for &cp in &decomposed[..len] {
        if let Some(folded) = data.folding.get(&cp) {
            normalized.push_str(folded);
        } else {
            normalized.push(char::from_u32(cp).expect("valid Unicode scalar"));
        }
    }
    normalized
}

fn classify(c: char) -> Kind {
    if c.is_ascii() {
        return if c.is_ascii_alphanumeric() {
            Kind::Word
        } else {
            Kind::Other
        };
    }
    let cp = u32::from(c);
    let ranges = &unicode_data().ranges;
    ranges
        .binary_search_by(|&(start, end, _)| {
            if cp < start {
                Ordering::Greater
            } else if cp > end {
                Ordering::Less
            } else {
                Ordering::Equal
            }
        })
        .map_or(Kind::Other, |i| ranges[i].2)
}

fn horizontal_space(c: char) -> bool {
    matches!(
        c,
        '\t' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}' | '\u{202f}' | '\u{205f}' | '\u{3000}'
    )
}

fn scan_tokens(normalized: &str, mut emit: impl FnMut(Option<&str>)) {
    let mut chars = normalized
        .char_indices()
        .map(|(i, c)| (i, c, classify(c)))
        .peekable();
    let mut has_token = false;
    let mut boundary = false;
    let mut append = |token, boundary: &mut bool| {
        if *boundary && has_token {
            emit(None);
        }
        *boundary = false;
        has_token = true;
        emit(Some(token));
    };
    while let Some((start, c, kind)) = chars.next() {
        let mut end = start + c.len_utf8();
        match kind {
            Kind::Cjk => {
                let mut previous = start;
                while let Some((i, next, _)) = chars.next_if(|&(_, _, kind)| kind == Kind::Cjk) {
                    end = i + next.len_utf8();
                    append(&normalized[previous..end], &mut boundary);
                    previous = i;
                }
                if previous == start {
                    append(&normalized[start..end], &mut boundary);
                }
            }
            Kind::Word => {
                while let Some(&(i, next, kind)) = chars.peek() {
                    if matches!(kind, Kind::Word | Kind::Mark) {
                        chars.next();
                        end = i + next.len_utf8();
                    } else if matches!(next, '.' | '_' | '-') {
                        let after = i + 1;
                        if let Some(word) = normalized[after..].chars().next() {
                            if classify(word) == Kind::Word {
                                chars.next();
                                chars.next();
                                end = after + word.len_utf8();
                                continue;
                            }
                        }
                        break;
                    } else {
                        break;
                    }
                }
                append(&normalized[start..end], &mut boundary);
            }
            _ if !horizontal_space(c) => boundary = true,
            _ => {}
        }
    }
}

pub fn lex(normalized: &str) -> Vec<Option<String>> {
    let mut tokens = Vec::new();
    scan_tokens(normalized, |token| tokens.push(token.map(str::to_owned)));
    tokens
}

pub(super) fn encode(token: &str) -> String {
    let mut output = String::with_capacity(token.len() * 2 + 1);
    append_encoded(&mut output, token);
    output
}

fn append_encoded(output: &mut String, token: &str) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    output.push('t');
    for byte in token.bytes() {
        output.push(char::from(HEX[usize::from(byte >> 4)]));
        output.push(char::from(HEX[usize::from(byte & 15)]));
    }
}

pub fn index_field(text: &str) -> String {
    let normalized = normalize(text);
    let mut output = String::with_capacity(normalized.len().saturating_mul(3));
    scan_tokens(&normalized, |token| {
        if !output.is_empty() {
            output.push(' ');
        }
        if let Some(token) = token {
            append_encoded(&mut output, token);
        } else {
            output.push('z');
        }
    });
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_compatibility_case_line_endings_and_hangul() {
        assert_eq!(normalize("ＡＢＣ－４２ Straße Σςσ"), "abc-42 strasse σσσ");
        assert_eq!(normalize("Cafe\u{301}\r\nK\rÅ"), "café\nk\nå");
        assert_eq!(normalize("각 각"), "각 각");
        assert_eq!(normalize("a\u{315}\u{300}각\u{301}"), "à\u{315}각\u{301}");
    }

    #[test]
    fn scans_cjk_words_connectors_and_boundaries() {
        assert_eq!(
            lex("😀上海大\t中 kb-42_x.7--c\n"),
            vec![
                Some("上海".into()),
                Some("海大".into()),
                Some("中".into()),
                Some("kb-42_x.7".into()),
                None,
                Some("c".into()),
            ]
        );
        assert_eq!(
            index_field("Cafe\u{301}\r\nKB-42_x.7"),
            "t636166c3a9 z t6b622d34325f782e37"
        );
        assert_eq!(index_field("\r.\u{200a}"), "");
    }
}
