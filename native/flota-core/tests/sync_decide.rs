use flota_core::sync::{decide, merge_meta, signature, Context, FileState};
use serde_json::{from_str, from_value, json, to_value, Value};

#[test]
fn decisions_and_metadata_match_javascript_fixture() {
    let fixture: Value = from_str(include_str!("fixtures/sync-decide.json")).unwrap();
    for row in fixture["decisions"].as_array().unwrap() {
        let state = from_value(row[0].clone()).unwrap();
        let context = from_value(row[1].clone()).unwrap();
        assert_eq!(to_value(decide(&state, &context)).unwrap(), row[2], "{row}");
    }
    for row in fixture["signatures"].as_array().unwrap() {
        assert_eq!(json!(signature(&row[0])), row[1], "{row}");
    }
    for row in fixture["merges"].as_array().unwrap() {
        assert_eq!(
            merge_meta(&row[0], &row[1], &row[2], row[3].as_bool().unwrap()),
            row[4],
            "{row}"
        );
    }
}

fn note(remote: Value, local: Value, cached: Value) -> FileState {
    from_value(json!({ "id": "n1", "remote": remote, "local": local, "cached": cached })).unwrap()
}

fn context() -> Context {
    Context {
        device_id: "m".into(),
        reset_remote_settings: false,
    }
}

#[test]
fn restored_from_trash_is_uploaded() {
    let state = note(
        json!({"h":"same", "d":1, "t":20}),
        json!({"h":"same", "d":0, "t":31}),
        json!({"h":"same", "d":1, "t":30}),
    );
    assert_eq!(decide(&state, &context()).unwrap().op, "upload");
}

#[test]
fn remote_only_content_edit_wins_even_if_local_timestamp_is_newer() {
    let state = note(
        json!({"h":"remote", "d":0, "t":20}),
        json!({"h":"base", "d":0, "t":30}),
        json!({"h":"base", "d":0, "t":10}),
    );
    let decision = decide(&state, &context()).unwrap();
    assert_eq!(decision.op, "download");
    assert!(!decision.conflict);
}

#[test]
fn concurrent_title_and_tags_edits_both_survive() {
    let state = note(
        json!({"h":"same", "d":0, "t":20, "meta":{"title":"new title"}}),
        json!({"h":"same", "d":0, "t":30, "meta":{"title":"old title","tags":"new tag"}}),
        json!({"h":"same", "d":0, "t":10, "meta":{"title":"old title"}}),
    );
    let decision = decide(&state, &context()).unwrap();
    assert_eq!(decision.op, "upload");
    let meta = decision.adopt_remote_meta.unwrap();
    assert_eq!(meta["title"], "new title");
    assert_eq!(meta["tags"], "new tag");
}

#[test]
fn equal_timestamps_are_settled_by_device_id() {
    for (device, expected) in [
        ("a", "local-wins"),
        ("m", "local-wins"),
        ("z", "remote-wins"),
    ] {
        let state = note(
            json!({"h":"remote", "d":0, "t":20, "dev":device}),
            json!({"h":"local", "d":0, "t":20}),
            json!({"h":"base", "d":0, "t":10}),
        );
        let decision = decide(&state, &context()).unwrap();
        assert_eq!(decision.reason, expected);
        assert!(decision.conflict);
    }
}

#[test]
fn a_damaged_entry_does_not_stop_the_batch() {
    // 缺字段或类型不对的条目按"没有这个值"处理，其余条目照常决定
    let state = note(
        json!({"h":"remote", "t":20}),
        json!({"h":"base", "t":null, "d":0, "ext":7, "dev":3}),
        json!({"h":"base", "d":false, "t":10, "meta":"x"}),
    );
    assert_eq!(decide(&state, &context()).unwrap().op, "download");
    let empty = note(json!({}), Value::Null, Value::Null);
    assert_eq!(decide(&empty, &context()).unwrap().op, "download");
}
