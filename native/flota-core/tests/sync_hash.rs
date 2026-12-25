use flota_core::sync::{matches_note, note_hash};

// 由替换前的 JS 实现生成，安卓端 HashUtil 也必须得到同样的值
const MARKDOWN: [(&str, &str); 4] = [
    ("", "d41d8cd98f00b204e9800998ecf8427e"),
    ("正文 😀", "9765feff5aaf1b1f6ae1e17bb079a22c"),
    (
        "---\ntitle: a\n  updated_at: 1\n---\n正文",
        "7dc7555fc5e076f5d329b1f39979a66e",
    ),
    ("---\n没有结尾", "835f093fb61b32e863798fc6cd468bc4"),
];
const CANVAS: [(&str, &str, &str); 3] = [
    (
        "画布",
        "{\"elements\":[]}",
        "5b405aa7e83bd469883c4475087d17b4",
    ),
    ("", "", "8e8eb0e304ae93c8078d5ca02d312a5e"),
    (
        "引号\"\\",
        "换行\n\t\u{0001} ",
        "0e1fe54bbe04d7238509f8f2caf4d06c",
    ),
];

#[test]
fn hashes_match_what_other_devices_already_published() {
    for (content, hash) in MARKDOWN {
        assert_eq!(
            note_hash("markdown", "标题不影响", content),
            hash,
            "{content:?}"
        );
        assert!(matches_note(false, "", content, hash));
    }
    for (title, content, hash) in CANVAS {
        assert_eq!(note_hash("whiteboard", title, content), hash, "{title:?}");
        assert!(matches_note(true, title, content, hash));
        assert!(!matches_note(true, title, "别的内容", hash));
    }
}

#[test]
fn only_the_timestamp_line_in_front_matter_is_ignored() {
    let note = |time| {
        note_hash(
            "markdown",
            "",
            &format!("---\ntitle: a\nupdated_at: {time}\n---\n正文"),
        )
    };
    assert_eq!(note(1), note(2));
    let body = |time| note_hash("markdown", "", &format!("正文\nupdated_at: {time}"));
    assert_ne!(body(1), body(2));
}

#[test]
fn canvases_published_by_old_android_versions_are_recognised() {
    assert!(matches_note(
        true,
        "a<b",
        r#"{"x":"1&2=3'"}"#,
        "b2c361f763beb373d3641b825be4c9d0"
    ));
}
