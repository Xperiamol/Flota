use super::{js_space, lexical::normalize, pattern, JS_SPACE};
use serde::Serialize;
use std::{collections::HashMap, ops::Range};

pub(super) const TARGET: usize = 350;
pub(super) const MAX: usize = 600;
const OVERLAP: usize = 60;

pub(super) struct Position {
    pub byte: usize,
    pub line: usize,
}

pub(super) fn positions(text: &str) -> Vec<Position> {
    let mut chars = text.char_indices().peekable();
    let mut points = Vec::with_capacity(text.len() + 1);
    let mut line = 1;
    while let Some((byte, c)) = chars.next() {
        points.push(Position { byte, line });
        if c == '\n' || (c == '\r' && !matches!(chars.peek(), Some((_, '\n')))) {
            line += 1;
        }
    }
    points.push(Position {
        byte: text.len(),
        line,
    });
    points
}

pub(super) fn clean_inline(text: &str) -> String {
    let text = pattern!(r"!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)").replace_all(text, "$1");
    let text = pattern!(&format!(
        r"(?:<(?:(?:https?|app)://)[^>\n]+>|(?:https?|app)://[^{JS_SPACE}<>()]+)"
    ))
    .replace_all(&text, " ");
    let text = inline_code(&text);
    let inner = format!(r"([\x{{10000}}-\x{{10ffff}}]|[^{JS_SPACE}](?:[^\n]*?[^{JS_SPACE}])?)");
    let text =
        pattern!(&format!(r"\*\*{inner}\*\*|__{inner}__|~~{inner}~~")).replace_all(&text, "$1$2$3");
    italic(&text)
}

fn inline_code(text: &str) -> String {
    let re = pattern!(r"`+|\n");
    let mut next = re.find(text);
    let mut output = String::with_capacity(text.len());
    let mut copied = 0;
    while let Some(open) = next {
        let Some(close) = re.find_at(text, open.end()) else {
            break;
        };
        next = Some(close);
        if open.as_str() == "\n" || close.as_str() == "\n" {
            continue;
        }
        output.push_str(&text[copied..open.end() - open.len().min(close.len())]);
        output.push_str(&text[open.end()..close.start()]);
        copied = close.start() + open.len().min(close.len());
        next = re.find_at(text, copied);
    }
    output.push_str(&text[copied..]);
    output
}

fn italic(text: &str) -> String {
    let re = pattern!(r"(^|[ \t\r\n\u{2028}\u{2029}])(?:\*([^*_\n]+)\*|_([^*_\n]+)_)");
    let mut output = String::with_capacity(text.len());
    let mut copied = 0;
    let mut search = 0;
    while let Some(m) = re.captures_at(text, search) {
        let whole = m.get(0).unwrap();
        search = whole.end();
        if text[whole.end()..].starts_with([
            ' ', '\t', '\r', '\n', '\u{2028}', '\u{2029}', '.', ',', '!', '?', '。', '！', '？',
        ]) || whole.end() == text.len()
        {
            output.push_str(&text[copied..m.get(1).unwrap().end()]);
            output.push_str(m.get(2).or_else(|| m.get(3)).unwrap().as_str());
            copied = whole.end();
        } else {
            search = text[..whole.end() - 1]
                .char_indices()
                .next_back()
                .unwrap()
                .0;
        }
    }
    output.push_str(&text[copied..]);
    output
}

#[derive(Clone, PartialEq, Eq, Hash, Serialize)]
pub(super) struct Heading {
    pub text: String,
    level: usize,
    ordinal: usize,
}

#[derive(Clone)]
pub(super) enum Kind {
    Paragraph,
    Line,
    Table,
    Code {
        opening: usize,
        closing: Option<usize>,
    },
}

#[derive(Clone)]
pub(super) struct Unit {
    pub span: Range<usize>,
    pub kind: Kind,
}

#[derive(Default)]
pub(super) struct Section {
    pub headings: Vec<Heading>,
    pub heading_span: Option<Range<usize>>,
    pub units: Vec<Unit>,
}

struct Row<'a> {
    span: Range<usize>,
    text: &'a str,
}

fn structural_lines<'a>(content: &'a str, points: &[Position]) -> Vec<Row<'a>> {
    let ends = (1..points.len()).filter(|&i| points[i].line != points[i - 1].line);
    let mut start = 0;
    ends.chain(std::iter::once(points.len() - 1))
        .filter_map(|end| {
            let span = start..end;
            start = end;
            (!span.is_empty()).then(|| Row {
                text: content[points[span.start].byte..points[end].byte]
                    .trim_end_matches(['\r', '\n']),
                span,
            })
        })
        .collect()
}

fn empty(text: &str) -> bool {
    text.trim_matches([' ', '\t']).is_empty()
}

fn list() -> &'static regex::Regex {
    pattern!(r"^[ \t]*(?:[-+*]|[0-9]+[.)])[ \t]+")
}

fn quote() -> &'static regex::Regex {
    pattern!(r"^ {0,3}>[ \t]?")
}

pub(super) fn delimiter(text: &str) -> bool {
    pattern!(r"^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$").is_match(text)
}

pub(super) fn clean_line(text: &str) -> String {
    clean_inline(&quote().replace(&list().replace(text, ""), ""))
}

fn heading<'a>(row: &str, next: &str, in_table: bool) -> Option<(String, usize, bool)> {
    if let Some(atx) =
        pattern!(r"^ {0,3}(#{1,6})(?:[ \t]+|$)([^\r\n\u{2028}\u{2029}]*)$").captures(row)
    {
        let text = pattern!(r"[ \t]+#+[ \t]*$").replace(&atx[2], "");
        return Some((
            clean_inline(&text).trim_matches(js_space).into(),
            atx[1].len(),
            false,
        ));
    }
    if !in_table
        && !empty(row)
        && !list().is_match(row)
        && !quote().is_match(row)
        && !row.contains('|')
    {
        if let Some(setext) = pattern!(r"^ {0,3}(=+|-+)[ \t]*$").captures(next) {
            let level = if setext[1].starts_with('=') { 1 } else { 2 };
            return Some((clean_inline(row).trim_matches(js_space).into(), level, true));
        }
    }
    None
}

type HeadingCounts = HashMap<(Vec<Heading>, usize, String), usize>;

fn enter_heading(
    path: &[Heading],
    text: String,
    level: usize,
    counts: &mut HeadingCounts,
) -> Vec<Heading> {
    let mut path = path.to_vec();
    path.retain(|heading| heading.level < level);
    let ordinal = counts
        .entry((path.clone(), level, normalize(&text)))
        .or_insert(0);
    *ordinal += 1;
    path.push(Heading {
        text,
        level,
        ordinal: *ordinal,
    });
    path
}

pub(super) fn parse_structures(content: &str, points: &[Position]) -> Vec<Section> {
    let mut sections = vec![Section::default()];
    let mut counts = HashMap::new();
    let mut fence: Option<&str> = None;
    let mut in_table = false;
    let mut paragraph = false;
    let rows = structural_lines(content, points);
    let mut rows = rows.iter().peekable();
    while let Some(row) = rows.next() {
        let section = sections.last_mut().unwrap();
        let marker =
            pattern!(r"^ {0,3}(~{3,}|`{3,})([^\r\n\u{2028}\u{2029}]*)$").captures(row.text);
        if let Some(open) = fence {
            let unit = section.units.last_mut().unwrap();
            unit.span.end = row.span.end;
            if marker.is_some_and(|m| m[1].starts_with(open) && empty(&m[2])) {
                if let Kind::Code { closing, .. } = &mut unit.kind {
                    *closing = Some(row.span.start);
                }
                fence = None;
            }
            continue;
        }
        let next = rows.peek().map_or("", |next| next.text);
        let kind = if let Some(marker) = marker {
            fence = Some(marker.get(1).unwrap().as_str());
            in_table = false;
            Kind::Code {
                opening: row.span.end,
                closing: None,
            }
        } else if let Some((text, level, setext)) = heading(row.text, next, in_table) {
            let headings = enter_heading(&section.headings, text, level, &mut counts);
            let end = if setext {
                rows.next().unwrap().span.end
            } else {
                row.span.end
            };
            sections.push(Section {
                headings,
                heading_span: Some(row.span.start..end),
                units: vec![],
            });
            paragraph = false;
            in_table = false;
            continue;
        } else if empty(row.text) {
            paragraph = false;
            in_table = false;
            continue;
        } else {
            in_table = row.text.contains('|') && (in_table || delimiter(next));
            if in_table {
                Kind::Table
            } else if list().is_match(row.text) || quote().is_match(row.text) {
                Kind::Line
            } else {
                Kind::Paragraph
            }
        };
        if paragraph && matches!(kind, Kind::Paragraph) {
            section.units.last_mut().unwrap().span.end = row.span.end;
        } else {
            paragraph = matches!(kind, Kind::Paragraph);
            section.units.push(Unit {
                span: row.span.clone(),
                kind,
            });
        }
    }
    sections
}

pub(super) fn split_unit<'a>(
    unit: &'a Unit,
    text: &'a str,
    points: &'a [Position],
) -> impl Iterator<Item = Unit> + 'a {
    let mut start = unit.span.start;
    let mut done = false;
    let newline = |at: usize| points[at].line != points[at - 1].line;
    let inside_crlf = |at: usize| {
        text[..points[at].byte].ends_with('\r') && text[points[at].byte..].starts_with('\n')
    };
    std::iter::from_fn(move || {
        if done {
            return None;
        }
        if unit.span.end - start <= MAX {
            done = true;
            return Some(Unit {
                span: start..unit.span.end,
                kind: unit.kind.clone(),
            });
        }
        let limit = start + MAX;
        let earliest = start + TARGET / 2 + 1;
        let mut end = (earliest..=limit)
            .rev()
            .find(|&i| newline(i))
            .or_else(|| {
                (earliest..=limit).rev().find(|&i| {
                    text[points[i - 1].byte..points[i].byte]
                        .starts_with(['。', '！', '？', '.', '!', '?', '；', ';'])
                })
            })
            .unwrap_or(limit);
        end -= usize::from(inside_crlf(end));
        let piece = Unit {
            span: start..end,
            kind: unit.kind.clone(),
        };
        start = end - OVERLAP;
        if matches!(unit.kind, Kind::Code { .. } | Kind::Table) {
            while start < end && !newline(start) {
                start += 1;
            }
        }
        start += usize::from(inside_crlf(start));
        Some(piece)
    })
}
