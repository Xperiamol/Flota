use chrono::{Local, NaiveDateTime, TimeZone};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use zip::{write::SimpleFileOptions, CompressionMethod, DateTime, ZipArchive, ZipWriter};

pub enum Source {
    File(PathBuf),
    Bytes(Vec<u8>),
}

pub struct Entry {
    pub name: String,
    pub source: Source,
}

fn validate_name(name: &str, kind: ErrorKind) -> io::Result<()> {
    if name.contains('\\')
        || name.split('/').any(|part| matches!(part, "" | "." | ".."))
        || name
            .split('/')
            .next()
            .is_some_and(|part| part.contains(':'))
    {
        return Err(io::Error::new(
            kind,
            format!("Invalid ZIP entry name: {name:?}"),
        ));
    }
    Ok(())
}

fn compression(name: &str) -> CompressionMethod {
    let extension = Path::new(name)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    match extension.as_str() {
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "heic" | "avif" | "mp3" | "m4a" | "aac"
        | "ogg" | "opus" | "flac" | "mp4" | "webm" | "mov" | "zip" | "gz" | "7z" | "docx"
        | "xlsx" | "pptx" => CompressionMethod::Stored,
        _ => CompressionMethod::Deflated,
    }
}

pub fn write(dest: &Path, entries: Vec<Entry>) -> io::Result<()> {
    let mut part = dest.as_os_str().to_os_string();
    part.push(".part");
    let part = PathBuf::from(part);
    let file = File::create_new(&part)?;
    let result = write_entries(file, entries).and_then(|()| fs::rename(&part, dest));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

fn write_entries(file: File, entries: Vec<Entry>) -> io::Result<()> {
    let mut zip = ZipWriter::new(file);
    let mut names = HashSet::new();
    for Entry { name, source } in entries {
        validate_name(&name, ErrorKind::InvalidInput)?;
        if !names.insert(name.clone()) {
            return Err(io::Error::new(
                ErrorKind::InvalidInput,
                format!("Duplicate ZIP entry: {name:?}"),
            ));
        }
        let options = SimpleFileOptions::default().compression_method(compression(&name));
        match source {
            Source::File(path) => {
                let mut file = match File::open(path) {
                    Ok(file) => file,
                    Err(error) if error.kind() == ErrorKind::NotFound => continue,
                    Err(error) => return Err(error),
                };
                let metadata = file.metadata()?;
                let modified = metadata
                    .modified()
                    .ok()
                    .and_then(|time| {
                        DateTime::try_from(chrono::DateTime::<Local>::from(time).naive_local()).ok()
                    })
                    .unwrap_or_default();
                zip.start_file(
                    name,
                    options
                        .large_file(metadata.len() >= 0xFFFF_FFFF)
                        .last_modified_time(modified),
                )?;
                io::copy(&mut file, &mut zip)?;
            }
            Source::Bytes(data) => {
                let modified = DateTime::try_from(Local::now().naive_local()).unwrap_or_default();
                zip.start_file(
                    name,
                    options
                        .large_file(data.len() as u64 >= 0xFFFF_FFFF)
                        .last_modified_time(modified),
                )?;
                zip.write_all(&data)?;
            }
        }
    }
    zip.finish()?.flush()
}

fn decoded_name(entry: &zip::read::ZipFileEntry<'_>) -> io::Result<String> {
    match std::str::from_utf8(entry.name_raw()) {
        Ok(name) => Ok(name.to_owned()),
        Err(_) => Ok(entry.name()?.into_owned()),
    }
}

pub fn list(archive: &Path) -> io::Result<Vec<String>> {
    let zip = ZipArchive::new(File::open(archive)?)?;
    let mut names = Vec::new();
    for index in 0..zip.len() {
        let entry = zip.by_index_data(index)?;
        if !entry.is_dir() {
            names.push(decoded_name(&entry)?);
        }
    }
    Ok(names)
}

pub fn extract(archive: &Path, names: &[String], into: &Path) -> io::Result<()> {
    let mut zip = ZipArchive::new(File::open(archive)?)?;
    let mut indices = HashMap::new();
    for index in 0..zip.len() {
        let entry = zip.by_index_data(index)?;
        if !entry.is_dir() {
            indices.insert(decoded_name(&entry)?, index);
        }
    }
    for name in names {
        validate_name(name, ErrorKind::InvalidData)?;
    }
    for name in names {
        let index = indices.get(name).ok_or_else(|| {
            io::Error::new(
                ErrorKind::NotFound,
                format!("ZIP entry not found: {name:?}"),
            )
        })?;
        let mut entry = zip.by_index(*index)?;
        let target = into.join(name);
        fs::create_dir_all(into)?;
        if let Some((parents, _)) = name.rsplit_once('/') {
            let ancestors: Vec<_> = Path::new(parents)
                .ancestors()
                .filter(|path| !path.as_os_str().is_empty())
                .collect();
            for ancestor in ancestors.into_iter().rev() {
                let parent = into.join(ancestor);
                match fs::create_dir(&parent) {
                    Ok(()) => (),
                    Err(error) if error.kind() == ErrorKind::AlreadyExists => {
                        if !fs::symlink_metadata(&parent)?.is_dir() {
                            return Err(io::Error::new(
                                ErrorKind::InvalidData,
                                format!("Invalid ZIP extraction directory: {}", parent.display()),
                            ));
                        }
                    }
                    Err(error) => return Err(error),
                }
            }
        }
        match fs::symlink_metadata(&target) {
            Ok(metadata) if metadata.is_symlink() => fs::remove_file(&target)?,
            Ok(_) => (),
            Err(error) if error.kind() == ErrorKind::NotFound => (),
            Err(error) => return Err(error),
        }
        let mut file = File::create(target)?;
        io::copy(&mut entry, &mut file)?;
        if let Some(modified) = entry
            .last_modified()
            .and_then(|time| NaiveDateTime::try_from(time).ok())
            .and_then(|time| Local.from_local_datetime(&time).earliest())
        {
            file.set_modified(modified.into())?;
        }
    }
    Ok(())
}
