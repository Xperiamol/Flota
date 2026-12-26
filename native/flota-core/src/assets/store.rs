//! 画布图片落盘。文件名就是内容的指纹，所以同名文件必须逐字节一致才能复用。
use base64::alphabet::STANDARD;
use base64::engine::{DecodePaddingMode, Engine, GeneralPurpose, GeneralPurposeConfig};
use md5::{Digest, Md5};
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

const BASE64: GeneralPurpose = GeneralPurpose::new(
    &STANDARD,
    GeneralPurposeConfig::new()
        .with_decode_padding_mode(DecodePaddingMode::Indifferent)
        .with_decode_allow_trailing_bits(true),
);

/// 把 data URL 存进 `dir`，返回文件名
pub fn store_data_url(dir: &Path, data_url: &str) -> io::Result<String> {
    let encoded = payload(data_url);
    let bytes = decode(encoded);
    if bytes.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "画布图片内容为空",
        ));
    }
    let name = format!(
        "{:x}.{}",
        Md5::digest(encoded.as_bytes()),
        extension(data_url)
    );
    let path = dir.join(&name);
    match fs::read(&path) {
        Ok(existing) if existing == bytes => return Ok(name),
        // 旧版可能留下只写了一半的文件，重新写
        Ok(_) => {}
        Err(error) if error.kind() == io::ErrorKind::NotFound => {}
        Err(error) => return Err(error),
    }
    write_atomic(&path, &bytes)?;
    Ok(name)
}

/// 逗号后面的部分；没有逗号就当整段都是 base64
fn payload(data_url: &str) -> &str {
    data_url.split(',').nth(1).unwrap_or(data_url)
}

fn extension(data_url: &str) -> &'static str {
    let mime = data_url
        .split_once(',')
        .map(|(head, _)| head.to_ascii_lowercase())
        .and_then(|head| {
            let kind = head.strip_prefix("data:")?.strip_suffix(";base64")?;
            kind.split(';').next().map(str::to_owned)
        });
    match mime.as_deref() {
        Some("image/jpeg") => "jpg",
        Some("image/gif") => "gif",
        Some("image/svg+xml") => "svg",
        Some("image/webp") => "webp",
        Some("image/bmp") => "bmp",
        _ => "png",
    }
}

/// 与 Node 的 `Buffer.from(text, 'base64')` 一样宽松：接受网址用的字符，跳过换行等杂质，遇到 `=` 结束
fn decode(text: &str) -> Vec<u8> {
    if let Ok(bytes) = BASE64.decode(text) {
        return bytes;
    }
    let mut clean: Vec<u8> = text
        .bytes()
        .take_while(|&byte| byte != b'=')
        .filter_map(|byte| match byte {
            b'-' => Some(b'+'),
            b'_' => Some(b'/'),
            b'+' | b'/' => Some(byte),
            _ => byte.is_ascii_alphanumeric().then_some(byte),
        })
        .collect();
    // 多出来的单个字符凑不成一个字节
    if clean.len() % 4 == 1 {
        clean.pop();
    }
    BASE64.decode(clean).unwrap_or_default()
}

/// 先写同目录的临时文件再改名：中途断电也不会留下半张图片
fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_nanos());
    let temporary = path.with_file_name(format!(
        ".{}.{}-{nanos}-{}.tmp",
        path.file_name().unwrap_or_default().to_string_lossy(),
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed),
    ));
    let written = File::create_new(&temporary)
        .and_then(|mut file| file.write_all(bytes).and_then(|()| file.sync_all()))
        .and_then(|()| fs::rename(&temporary, path));
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    written
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(std::path::PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir =
                std::env::temp_dir().join(format!("flota-assets-{name}-{}", std::process::id()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn names(&self) -> Vec<String> {
            fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().into_string().unwrap())
                .collect()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn stores_once_and_rewrites_a_damaged_file() {
        let folder = Folder::new("store");
        let url = "data:image/jpeg;base64,aGVsbG8=";
        let name = store_data_url(&folder.0, url).unwrap();
        assert!(name.ends_with(".jpg"));
        assert_eq!(fs::read(folder.0.join(&name)).unwrap(), b"hello");
        fs::write(folder.0.join(&name), "hel").unwrap();
        assert_eq!(store_data_url(&folder.0, url).unwrap(), name);
        assert_eq!(fs::read(folder.0.join(&name)).unwrap(), b"hello");
        assert_eq!(folder.names(), [name], "没有留下临时文件");
    }

    #[test]
    fn failed_writes_leave_nothing_behind() {
        let folder = Folder::new("fail");
        assert!(store_data_url(&folder.0, "data:image/png;base64,").is_err());
        assert!(store_data_url(&folder.0.join("missing"), "aGVsbG8=").is_err());
        // 目标是个目录，改名会失败
        let name = store_data_url(&folder.0, "aGVsbG8=").unwrap();
        fs::remove_file(folder.0.join(&name)).unwrap();
        fs::create_dir(folder.0.join(&name)).unwrap();
        assert!(store_data_url(&folder.0, "aGVsbG8=").is_err());
        assert_eq!(folder.names(), [name]);
    }
}
