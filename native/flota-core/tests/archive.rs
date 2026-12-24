use flota_core::archive::{self, Entry, Source};
use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, SystemTime};
use zip::{write::SimpleFileOptions, ZipWriter};

struct TempDir(PathBuf);

impl TempDir {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "flota-archive-{}-{nonce}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn bytes(name: &str, data: &[u8]) -> Entry {
    Entry {
        name: name.into(),
        source: Source::Bytes(data.into()),
    }
}

#[test]
fn round_trips_file_and_bytes_with_unicode_names() {
    let temp = TempDir::new();
    let input = temp.0.join("input");
    let zip = temp.0.join("test.zip");
    let out = temp.0.join("out");
    fs::write(&input, b"report").unwrap();
    let name = "附件/报告 最终版.pdf";
    archive::write(
        &zip,
        vec![
            Entry {
                name: name.into(),
                source: Source::File(input),
            },
            bytes("preview.JPG", b"image"),
        ],
    )
    .unwrap();
    let names = archive::list(&zip).unwrap();
    assert_eq!(names, [name, "preview.JPG"]);
    archive::extract(&zip, &names, &out).unwrap();
    assert_eq!(fs::read(out.join(name)).unwrap(), b"report");
    assert_eq!(fs::read(out.join("preview.JPG")).unwrap(), b"image");
}

#[test]
fn skips_missing_source_files() {
    let temp = TempDir::new();
    let zip = temp.0.join("test.zip");
    archive::write(
        &zip,
        vec![
            Entry {
                name: "missing.txt".into(),
                source: Source::File(temp.0.join("absent")),
            },
            bytes("keep.txt", b"keep"),
        ],
    )
    .unwrap();
    assert_eq!(archive::list(&zip).unwrap(), ["keep.txt"]);
}

#[test]
fn rejects_invalid_entry_names() {
    let temp = TempDir::new();
    let zip = temp.0.join("test.zip");
    for name in ["../x", "/x", "a\\b", "", "a//b", "a/./b", "C:x"] {
        assert_eq!(
            archive::write(&zip, vec![bytes(name, b"invalid")])
                .unwrap_err()
                .kind(),
            ErrorKind::InvalidInput
        );
    }

    let mut writer = ZipWriter::new(File::create(&zip).unwrap());
    writer
        .start_file("../x", SimpleFileOptions::default())
        .unwrap();
    writer.write_all(b"invalid").unwrap();
    writer.finish().unwrap();
    assert_eq!(archive::list(&zip).unwrap(), ["../x"]);
    assert_eq!(
        archive::extract(&zip, &["../x".into()], &temp.0.join("out"))
            .unwrap_err()
            .kind(),
        ErrorKind::InvalidData
    );
    assert!(!temp.0.join("x").exists());
}

#[test]
fn failed_write_leaves_existing_archive_and_removes_part() {
    let temp = TempDir::new();
    let zip = temp.0.join("test.zip");
    fs::write(&zip, b"old data").unwrap();
    assert!(archive::write(&zip, vec![bytes("a", b"first"), bytes("a", b"duplicate")]).is_err());
    assert_eq!(fs::read(&zip).unwrap(), b"old data");
    assert!(!temp.0.join("test.zip.part").exists());
}

#[test]
fn preserves_source_modification_time_within_two_seconds() {
    let temp = TempDir::new();
    let input = temp.0.join("input");
    let zip = temp.0.join("test.zip");
    let out = temp.0.join("out");
    let modified = SystemTime::UNIX_EPOCH + Duration::from_secs(1_700_000_001);
    let file = File::create(&input).unwrap();
    file.set_modified(modified).unwrap();
    drop(file);
    archive::write(
        &zip,
        vec![Entry {
            name: "file.txt".into(),
            source: Source::File(input),
        }],
    )
    .unwrap();
    archive::extract(&zip, &["file.txt".into()], &out).unwrap();
    let actual = fs::metadata(out.join("file.txt"))
        .unwrap()
        .modified()
        .unwrap();
    assert!(
        actual
            .duration_since(modified)
            .unwrap_or_else(|error| error.duration())
            <= Duration::from_secs(2)
    );
}
