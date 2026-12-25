use flota_core::retrieval::{
    chunk::{chunk_note, utf16_range, Note, RULE_VERSION},
    lexical::{index_field, normalize},
    query::build_query,
};
use serde_json::{json, Value};

#[test]
fn retrieval_matches_javascript_oracle() {
    let fixture: Value = serde_json::from_str(include_str!("fixtures/retrieval.json")).unwrap();
    assert_eq!(fixture["ruleVersion"], RULE_VERSION);
    for (key, run) in [
        (
            "notes",
            (|v| json!(chunk_note(&Note(v)))) as fn(Value) -> Value,
        ),
        ("normalization", |v| json!(normalize(v.as_str().unwrap()))),
        ("queries", |v| json!(build_query(v.as_str().unwrap()))),
        ("fields", |v| json!(index_field(v.as_str().unwrap()))),
    ] {
        for (i, row) in fixture[key].as_array().unwrap().iter().enumerate() {
            assert_eq!(run(row["input"].clone()), row["expected"], "{key}[{i}]");
        }
    }
    for row in fixture["coordinates"].as_array().unwrap() {
        let offset = |key| row["input"][key].as_u64().unwrap() as usize;
        assert_eq!(
            json!(utf16_range(
                row["text"].as_str().unwrap(),
                offset("startByte"),
                offset("endByte")
            )),
            row["expected"]
        );
    }
}

#[test]
fn overlapping_chunks_count_scalars_and_keep_crlf_intact() {
    let text = "🧭".repeat(599) + "\r\n" + &"尾".repeat(61);
    let chunks = json!(chunk_note(&Note(json!({"title":"", "content":text}))));
    let first = &chunks["chunks"][1];
    let second = &chunks["chunks"][2];
    assert_eq!(first["endByte"], 599 * 4);
    assert_eq!(second["startByte"], 539 * 4);
}

#[test]
fn range_rejects_mid_scalar_and_reversed_offsets() {
    assert!(utf16_range("a🧭", 2, 5).is_none());
    assert!(utf16_range("a🧭", 5, 1).is_none());
    assert_eq!(json!(utf16_range("a🧭", 1, 5)), json!({"start":1,"end":3}));
}

#[test]
fn malformed_note_fields_are_safe() {
    let note = Note(json!({"title":42, "content":null, "transcripts":[null, false]}));
    assert_eq!(json!(chunk_note(&note))["chunks"][0]["bodyText"], "");
}

#[test]
fn inline_emphasis_retries_after_invalid_closing_context() {
    let note = Note(json!({"title":"*#\t*s*", "content":"*\r*s*"}));
    let output = json!(chunk_note(&note));
    assert_eq!(output["chunks"][0]["titleText"], "*#\ts");
    assert_eq!(output["chunks"][1]["bodyText"], "*\rs");
}
