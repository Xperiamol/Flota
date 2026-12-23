use flota_core::memory::{
    decode_snapshot, encode_snapshot, DecodeError, Record, MAX_SNAPSHOT_BYTES,
};
use serde_json::{json, Value};

const WRITER: &str = "00000000-0000-0000-0000-000000000001";
const LIVE: &str = "00000000-0000-0000-0000-000000000003";
const DEAD: &str = "00000000-0000-0000-0000-000000000005";
const FIXTURE: &str = include_str!("fixtures/snapshot-v1.json");

#[test]
fn snapshot_round_trip() {
    let snapshot = decode_snapshot(FIXTURE.as_bytes(), WRITER).unwrap();
    let Record::Live {
        content,
        updated_at,
        ..
    } = &snapshot.records[LIVE]
    else {
        panic!("expected a live record");
    };
    assert_eq!(content, "台湾 café\r\n🚀 e\u{301}");
    assert_eq!(*updated_at, 9_007_199_254_740_991);
    assert!(matches!(snapshot.records[DEAD], Record::Tombstone { .. }));
    let encoded = encode_snapshot(&snapshot);
    assert_eq!(encode_snapshot(&snapshot), encoded);
    let decoded = decode_snapshot(&encoded, WRITER).unwrap();
    assert_eq!(snapshot, decoded);
    assert_eq!(encode_snapshot(&decoded), encoded);
}

#[test]
fn golden_decode_errors() {
    let cases: Vec<Value> =
        serde_json::from_str(include_str!("fixtures/codec-cases.json")).unwrap();
    for case in cases {
        let bytes: Vec<u8> = if let Some(hex) = case["hex"].as_str() {
            (0..hex.len())
                .step_by(2)
                .map(|i| u8::from_str_radix(&hex[i..i + 2], 16).unwrap())
                .collect()
        } else {
            case["json"].as_str().unwrap().as_bytes().to_vec()
        };
        let expected = match case["error"].as_str().unwrap() {
            "Bom" => DecodeError::Bom,
            "InvalidUtf8" => DecodeError::InvalidUtf8,
            "InvalidJson" => DecodeError::InvalidJson,
            "DuplicateKey" => DecodeError::DuplicateKey,
            "UnsupportedVersion" => DecodeError::UnsupportedVersion,
            "InvalidField" => DecodeError::InvalidField(case["field"].as_str().unwrap().into()),
            error => panic!("unknown fixture error {error}"),
        };
        assert_eq!(decode_snapshot(&bytes, WRITER), Err(expected), "{case}");
    }
}

#[test]
fn size_and_writer_validation_order() {
    let mut bytes = vec![b' '; MAX_SNAPSHOT_BYTES];
    bytes[..FIXTURE.len()].copy_from_slice(FIXTURE.as_bytes());
    assert!(decode_snapshot(&bytes, WRITER).is_ok());
    bytes.push(b' ');
    bytes[..3].copy_from_slice(&[0xef, 0xbb, 0xbf]);
    assert_eq!(decode_snapshot(&bytes, WRITER), Err(DecodeError::TooLarge));

    assert_eq!(
        decode_snapshot(FIXTURE.as_bytes(), LIVE),
        Err(DecodeError::WriterMismatch)
    );
    let wrong_version = FIXTURE.replace("\"version\": 1", "\"version\": 2");
    assert_eq!(
        decode_snapshot(wrong_version.as_bytes(), LIVE),
        Err(DecodeError::UnsupportedVersion)
    );
}

#[test]
fn strict_snapshot_fields() {
    for (record, field, value) in [
        (LIVE, "category", json!("")),
        (LIVE, "layer", json!("")),
        (LIVE, "createdAt", json!(1.0)),
        (
            LIVE,
            "createdAt",
            json!({"$serde_json::private::Number": "1"}),
        ),
        (LIVE, "updatedAt", json!(9_007_199_254_740_992_u64)),
        (LIVE, "updatedAt", json!(-1)),
        (LIVE, "revision", json!(0)),
        (LIVE, "writerId", json!("not-a-uuid")),
        (LIVE, "opId", json!("00000000-0000-0000-0000-00000000000A")),
        (LIVE, "deleted", json!(0)),
        (DEAD, "content", json!("tombstone must have no content")),
    ] {
        let mut wire: Value = serde_json::from_str(FIXTURE).unwrap();
        wire["records"][record][field] = value;
        assert_eq!(
            decode_snapshot(wire.to_string().as_bytes(), LIVE),
            Err(DecodeError::InvalidField(field.into()))
        );
    }

    let mut wire: Value = serde_json::from_str(FIXTURE).unwrap();
    wire["records"][LIVE]
        .as_object_mut()
        .unwrap()
        .remove("content");
    assert_eq!(
        decode_snapshot(wire.to_string().as_bytes(), WRITER),
        Err(DecodeError::InvalidField("content".into()))
    );
    for (field, value) in [
        ("epoch", json!("0/")),
        ("snapshotId", json!("00000000000000000000000000000002")),
        ("records", json!({"invalid": {}})),
        ("unknown", json!(null)),
    ] {
        let mut wire: Value = serde_json::from_str(FIXTURE).unwrap();
        wire[field] = value;
        assert_eq!(
            decode_snapshot(wire.to_string().as_bytes(), WRITER),
            Err(DecodeError::InvalidField(field.into()))
        );
    }
}
