use super::{
    js_space,
    lexical::index_field,
    pattern,
    structure::{
        clean_inline, clean_line, delimiter, parse_structures, positions, split_unit, Heading,
        Kind, Position, Unit, MAX, TARGET,
    },
};
use serde::{Deserialize, Serialize};
use serde_json::{value::RawValue, Value};
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    collections::{BTreeMap, HashSet},
    ops::Range,
};

pub const RULE_VERSION: u32 = 1;

#[derive(Deserialize)]
#[serde(transparent)]
pub struct Note(pub Value);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Chunked {
    rule_version: u32,
    source_fingerprint: Option<String>,
    chunks: Vec<Chunk>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Chunk {
    chunk_id: String,
    kind: &'static str,
    heading_path: Vec<Heading>,
    start_byte: usize,
    end_byte: usize,
    start_line: usize,
    end_line: usize,
    title_text: String,
    body_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    element_id: Option<Box<RawValue>>,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
}

#[derive(Serialize)]
pub struct Utf16Range {
    start: usize,
    end: usize,
}

pub fn utf16_range(text: &str, start_byte: usize, end_byte: usize) -> Option<Utf16Range> {
    text.get(start_byte..end_byte)?;
    let start = text[..start_byte].encode_utf16().count();
    Some(Utf16Range {
        start,
        end: start + text[start_byte..end_byte].encode_utf16().count(),
    })
}

fn string(value: Option<&Value>) -> Cow<'_, str> {
    match value {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(Value::String(text)) => text.into(),
        Some(Value::Number(number)) => ryu_js::Buffer::new()
            .format(number.as_f64().unwrap_or(f64::NAN))
            .to_owned()
            .into(),
        Some(Value::Bool(value)) => if *value { "true" } else { "false" }.into(),
        Some(Value::Array(_) | Value::Object(_)) => "".into(),
    }
}

fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(value) => *value,
        Value::Number(value) => value.as_f64().is_some_and(|n| n != 0.0),
        Value::String(value) => !value.is_empty(),
        _ => true,
    }
}

fn fingerprint(domain: &str, parts: impl IntoIterator<Item = impl AsRef<str>>) -> String {
    let mut hash = Sha256::new();
    let version = RULE_VERSION.to_string();
    let mut add = |part: &str| {
        hash.update((part.len() as u32).to_be_bytes());
        hash.update(part.as_bytes());
    };
    add(domain);
    add(&version);
    for part in parts {
        add(part.as_ref());
    }
    format!("{:x}", hash.finalize())
}

fn source_fingerprint(note: &Value, title: &str, content: &str, transcripts: &[Value]) -> String {
    let mut sorted: Vec<_> = transcripts.iter().collect();
    sorted.sort_by_cached_key(|doc| {
        doc.get("audio")
            .filter(|v| !v.is_null())
            .map_or_else(String::new, |v| string(Some(v)).into_owned())
    });
    let sync = truthy(&note["syncId"]);
    let id = note.get(if sync { "syncId" } else { "localNoteId" });
    fingerprint(
        "flota-retrieval/source",
        [
            id.map_or("".into(), |v| string(Some(v))),
            if sync { "sync" } else { "local" }.into(),
            note.get("noteType")
                .map_or("markdown".into(), |v| string(Some(v))),
            title.into(),
            content.into(),
        ]
        .into_iter()
        .chain(
            sorted
                .into_iter()
                .flat_map(|doc| [string(doc.get("audio")), string(doc.get("revision"))]),
        ),
    )
}

struct Chunker<'a> {
    content: &'a str,
    points: Vec<Position>,
    fingerprint: String,
    title: String,
    chunks: Vec<Chunk>,
}

pub fn chunk_note(Note(note): &Note) -> Chunked {
    let content = note["content"].as_str().unwrap_or_default();
    if note["indexEnabled"] == false
        || note["isDeleted"] == true
        || note["isDeleted"].as_f64() == Some(1.0)
        || content.starts_with("FLOTA-LOCK-1:")
    {
        return Chunked {
            rule_version: RULE_VERSION,
            source_fingerprint: None,
            chunks: vec![],
        };
    }
    let title = note["title"].as_str().unwrap_or_default();
    let transcripts = note["transcripts"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let mut chunker = Chunker {
        content,
        points: positions(content),
        fingerprint: source_fingerprint(note, title, content, transcripts),
        title: clean_inline(title),
        chunks: vec![],
    };
    chunker.append("title", &[], 0..0, String::new());
    match note.get("noteType").map(Value::as_str) {
        None | Some(Some("markdown")) => chunker.markdown(),
        Some(Some("whiteboard")) => chunker.whiteboard(),
        _ => {}
    }
    if !transcripts.is_empty() {
        chunker.transcripts(transcripts);
    }
    Chunked {
        rule_version: RULE_VERSION,
        source_fingerprint: Some(chunker.fingerprint),
        chunks: chunker.chunks,
    }
}

pub struct IndexedNote {
    pub fingerprint: Option<String>,
    pub chunks: Vec<IndexedChunk>,
}

/// 直接可以写进索引表的一行
pub struct IndexedChunk {
    pub payload: String,
    pub title_text: String,
    pub body_text: String,
    pub title_tokens: String,
    pub body_tokens: String,
}

pub fn index_note(note: &Note) -> serde_json::Result<IndexedNote> {
    let Chunked {
        source_fingerprint,
        chunks,
        ..
    } = chunk_note(note);
    let chunks = chunks.into_iter().map(|chunk| {
        let mut payload = serde_json::to_value(&chunk)?;
        if let Some(fields) = payload.as_object_mut() {
            fields.remove("titleText");
            fields.remove("bodyText");
        }
        Ok(IndexedChunk {
            payload: payload.to_string(),
            title_tokens: index_field(&chunk.title_text),
            body_tokens: index_field(&chunk.body_text),
            title_text: chunk.title_text,
            body_text: chunk.body_text,
        })
    });
    Ok(IndexedNote {
        fingerprint: source_fingerprint,
        chunks: chunks.collect::<serde_json::Result<_>>()?,
    })
}

impl Chunker<'_> {
    fn chunk(&self, kind: &'static str, span: Range<usize>, body: String) -> Chunk {
        Chunk {
            chunk_id: String::new(),
            kind,
            heading_path: vec![],
            start_byte: self.points[span.start].byte,
            end_byte: self.points[span.end].byte,
            start_line: self.points[span.start].line,
            end_line: self.points[span.end.saturating_sub(1)].line,
            title_text: self.title.clone(),
            body_text: body,
            element_id: None,
            extra: Default::default(),
        }
    }

    fn append(
        &mut self,
        kind: &'static str,
        headings: &[Heading],
        span: Range<usize>,
        body: String,
    ) {
        let mut chunk = self.chunk(kind, span, body);
        chunk.chunk_id = self.id(
            kind,
            [&chunk.start_byte.to_string(), &chunk.end_byte.to_string()],
        );
        for heading in headings {
            chunk.title_text.push('\n');
            chunk.title_text.push_str(&heading.text);
        }
        chunk.heading_path = headings.to_vec();
        self.chunks.push(chunk);
    }

    fn id<'a>(
        &self,
        kind: &'a str,
        parts: impl IntoIterator<Item = impl AsRef<str> + 'a>,
    ) -> String {
        fingerprint(
            "flota-retrieval/chunk",
            [Cow::Borrowed(&*self.fingerprint), Cow::Borrowed(kind)]
                .into_iter()
                .chain(
                    parts
                        .into_iter()
                        .map(|part| Cow::Owned(part.as_ref().to_owned())),
                ),
        )
    }

    fn body(&self, unit: &Unit) -> Cow<'_, str> {
        let raw = |start: usize, end: usize| {
            &self.content[self.points[start].byte..self.points[end].byte]
        };
        if let Kind::Code { opening, closing } = unit.kind {
            let start = unit.span.start.max(opening);
            let end = unit.span.end.min(closing.unwrap_or(unit.span.end));
            return if start < end { raw(start, end) } else { "" }.into();
        }
        let text = raw(unit.span.start, unit.span.end);
        if matches!(unit.kind, Kind::Table) && delimiter(text.trim_end_matches(['\r', '\n'])) {
            "".into()
        } else {
            clean_line(text).into()
        }
    }

    fn group(&mut self, headings: &[Heading], units: &[Unit]) {
        if let Some(first) = units.first() {
            let end = units.last().unwrap().span.end;
            let body = units
                .iter()
                .map(|unit| self.body(unit))
                .collect::<Vec<_>>()
                .join("\n");
            self.append(
                "body",
                headings,
                first.span.start..end,
                body.trim_matches(js_space).into(),
            );
        }
    }

    fn markdown(&mut self) {
        for section in parse_structures(self.content, &self.points) {
            let units = &section.units;
            let headings = &section.headings;
            if units.is_empty() {
                if let Some(span) = section.heading_span {
                    self.append(
                        "body",
                        headings,
                        span.start..span.end.min(span.start + MAX),
                        String::new(),
                    );
                }
            }
            let mut first = 0;
            for (i, unit) in units.iter().enumerate() {
                if unit.span.len() > MAX {
                    self.group(headings, &units[first..i]);
                    let pieces: Vec<_> = split_unit(unit, self.content, &self.points).collect();
                    for piece in pieces {
                        self.group(headings, &[piece]);
                    }
                    first = i + 1;
                } else if i > first && unit.span.end - units[first].span.start > TARGET {
                    self.group(headings, &units[first..i]);
                    first = i;
                }
            }
            self.group(headings, &units[first..]);
        }
    }

    fn whiteboard(&mut self) {
        let Some(elements) = raw_object(self.content).and_then(|board| {
            serde_json::from_str::<Vec<&RawValue>>(board.get("elements")?.get()).ok()
        }) else {
            return;
        };
        let mut ordinal = 0;
        for element in elements {
            let Some(element) = raw_object(element.get()) else {
                continue;
            };
            let field = |key| {
                element
                    .get(key)
                    .and_then(|v| serde_json::from_str::<Value>(&repair_surrogates(v.get())).ok())
            };
            let Some(Value::String(text)) = field("text") else {
                continue;
            };
            if field("isDeleted").is_some_and(|v| truthy(&v))
                || field("type").as_ref().and_then(Value::as_str) != Some("text")
                || text.trim_matches(js_space).is_empty()
            {
                continue;
            }
            let id = field("id");
            for part in pieces(&text) {
                ordinal += 1;
                let mut chunk = self.chunk("whiteboard", 0..0, part.into());
                chunk.chunk_id = self.id(
                    "whiteboard",
                    [string(id.as_ref()), ordinal.to_string().into()],
                );
                chunk.element_id = element.get("id").map(|raw| (*raw).to_owned());
                self.chunks.push(chunk);
            }
        }
    }

    fn transcripts(&mut self, docs: &[Value]) {
        let mut seen = HashSet::new();
        let mut ordinal = 0;
        for reference in pattern!(r"!\[[^\]\n]*\]\(([^)\n]+)\)").captures_iter(self.content) {
            let Some(path) = pattern!(r"(?i-u)^(?:app://)?audio/([a-z0-9][a-z0-9._-]{0,159}\.(?:mp3|m4a|wav|aac|ogg|opus|flac|webm))$").captures(&reference[1]) else { continue; };
            let audio = format!("audio/{}", &path[1]);
            if !seen.insert(audio.clone()) {
                continue;
            }
            let Some(doc) = docs.iter().find(|doc| doc["audio"] == audio) else {
                continue;
            };
            let range = reference.get(0).unwrap().range();
            let scalar = |byte| self.points.binary_search_by_key(&byte, |p| p.byte).unwrap();
            let span = scalar(range.start)..scalar(range.end);
            let revision = doc.get("revision");
            let mut emit = |text, start: Option<&Value>, end: Value| {
                ordinal += 1;
                let mut chunk = self.chunk("transcript", span.clone(), text);
                chunk.chunk_id = self.id(
                    "transcript",
                    [
                        Cow::Borrowed(audio.as_str()),
                        string(revision),
                        start.map_or("".into(), |v| string(Some(v))),
                        ordinal.to_string().into(),
                    ],
                );
                chunk
                    .extra
                    .insert("audio".into(), Value::String(audio.clone()));
                if let Some(revision) = revision {
                    chunk
                        .extra
                        .insert("transcriptRevision".into(), revision.clone());
                }
                if let Some(start) = start {
                    chunk.extra.insert("startMs".into(), start.clone());
                    chunk.extra.insert("endMs".into(), end);
                }
                self.chunks.push(chunk);
            };
            if let Some(segments) = doc["segments"]
                .as_array()
                .filter(|segments| !segments.is_empty())
            {
                transcript_segments(segments, emit);
            } else if let Some(text) = doc["text"].as_str() {
                for part in pieces(text) {
                    emit(part.into(), None, Value::Null);
                }
            }
        }
    }
}

fn pieces(mut text: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        if text.is_empty() {
            return None;
        }
        let (part, rest) =
            text.split_at(text.char_indices().nth(MAX).map_or(text.len(), |(i, _)| i));
        text = rest;
        Some(part)
    })
}

fn time_value(end: f64) -> Value {
    if end.fract() == 0.0 && end.abs() <= 9_007_199_254_740_991.0 {
        Value::from(end as i64)
    } else {
        Value::from(end)
    }
}

fn transcript_segments<'a>(
    segments: &'a [Value],
    mut emit: impl FnMut(String, Option<&'a Value>, Value),
) {
    let mut text = String::new();
    let mut length = 0;
    let mut start = None;
    let mut end: f64 = f64::NEG_INFINITY;
    for (piece, segment) in segments
        .iter()
        .filter_map(|s| Some((s["text"].as_str()?, s)))
        .flat_map(|(text, s)| pieces(text).map(move |part| (part, s)))
    {
        let size = piece.chars().count();
        if length != 0 && length + 1 + size > TARGET {
            emit(std::mem::take(&mut text), start.take(), time_value(end));
            length = 0;
            end = f64::NEG_INFINITY;
        }
        if length == 0 {
            start = segment.get("startMs");
        } else {
            text.push('\n');
            length += 1;
        }
        let next = segment["endMs"].as_f64().unwrap_or(f64::NAN);
        end = if next.is_nan() {
            next
        } else if end.is_nan() {
            end
        } else {
            end.max(next)
        };
        text.push_str(piece);
        length += size;
    }
    if length != 0 {
        emit(text, start, time_value(end));
    }
}

fn raw_object(json: &str) -> Option<BTreeMap<String, &RawValue>> {
    json.trim_start()
        .starts_with('{')
        .then(|| serde_json::from_str(json).ok())
        .flatten()
}

fn repair_surrogates(json: &str) -> Cow<'_, str> {
    // 保留合法代理对，只替换 JSON 字符串里未配对的转义。
    pattern!(
        r"(?i)\\(?:u[dD][89ab][0-9a-f]{2}\\u[dD][c-f][0-9a-f]{2}|u[dD][89a-f][0-9a-f]{2}|[^u])"
    )
    .replace_all(json, |m: &regex::Captures<'_>| {
        if m[0].len() == 6 && m[0].as_bytes()[1] == b'u' {
            "\\ufffd".into()
        } else {
            m[0].to_owned()
        }
    })
}
