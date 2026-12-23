use flota_core::memory::{
    bind_first_sync, decode_snapshot, normalize_content, Binding, LegacyRecord, Records,
};
use serde_json::Value;

const WRITER: &str = "00000000-0000-0000-0000-000000000001";
const LIVE: &str = "00000000-0000-0000-0000-000000000003";
const EXTRA: &str = "00000000-0000-0000-0000-000000000006";

fn fixture() -> (Vec<LegacyRecord>, Value, Records) {
    let data: Value = serde_json::from_str(include_str!("fixtures/binding-cases.json")).unwrap();
    let locals = data["locals"]
        .as_array()
        .unwrap()
        .iter()
        .map(|value| LegacyRecord {
            local_id: value["local_id"].as_i64().unwrap(),
            uuid: value["uuid"].as_str().unwrap().into(),
            category: value["category"].as_str().unwrap().into(),
            layer: value["layer"].as_str().unwrap().into(),
            content: value["content"].as_str().unwrap().into(),
            created_at: value["created_at"].as_u64().unwrap(),
            updated_at: value["updated_at"].as_u64().unwrap(),
        })
        .collect();
    let snapshot = decode_snapshot(include_bytes!("fixtures/snapshot-v1.json"), WRITER).unwrap();
    (locals, data["bindings"].clone(), snapshot.records)
}

#[test]
fn first_sync_golden_bindings() {
    let (locals, expected, remote) = fixture();
    let expected: Vec<_> = expected
        .as_array()
        .unwrap()
        .iter()
        .map(|value| Binding {
            uuid: value["uuid"].as_str().unwrap().into(),
            keep_local_id: value["keep_local_id"].as_i64().unwrap(),
            merged_local_ids: value["merged_local_ids"]
                .as_array()
                .unwrap()
                .iter()
                .map(|id| id.as_i64().unwrap())
                .collect(),
            adopt_remote: value["adopt_remote"].as_bool().unwrap(),
        })
        .collect();
    assert_eq!(bind_first_sync(&locals, &remote), expected);
}

#[test]
fn ambiguous_or_occupied_remote_identity_stays_local() {
    let (mut locals, _, mut remote) = fixture();
    let mut existing = locals
        .iter()
        .find(|local| local.local_id == 3)
        .unwrap()
        .clone();
    existing.local_id = 1;
    existing.uuid = LIVE.into();
    locals.push(existing);
    let bindings = bind_first_sync(&locals, &remote);
    assert_eq!(bindings[0].keep_local_id, 1);
    assert_eq!(bindings[0].uuid, LIVE);
    assert!(bindings[0].adopt_remote);
    assert!(!bindings[2].adopt_remote);
    assert_eq!(bindings[2].merged_local_ids, [4]);

    remote.insert(EXTRA.into(), remote[LIVE].clone());
    assert_eq!(bind_first_sync(&locals, &remote), bindings);
    locals.pop();
    let bindings = bind_first_sync(&locals, &remote);
    assert_eq!(bindings[1].keep_local_id, 3);
    assert!(!bindings[1].adopt_remote);
}

#[test]
fn normalization_trims_only_ascii_space_tab_and_newline() {
    assert_eq!(normalize_content(" \rcafe\u{301}\r\nline \t"), "café\nline");
    assert_eq!(normalize_content(" 　 spaced 　 \n"), "　 spaced 　");
    assert_eq!(normalize_content("\u{a0}x\u{b}"), "\u{a0}x\u{b}");
}
