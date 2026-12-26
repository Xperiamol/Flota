//! 从 CSV 导入笔记。引号里的换行、逗号属于内容，`""` 是一个引号（RFC 4180）
use crate::js::is_space;

#[derive(Debug, PartialEq, Eq)]
pub struct CsvNote {
    pub title: String,
    pub content: String,
    pub tags: String,
    pub category: String,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum CsvError {
    /// 没有表头，或表头下面没有内容
    Empty,
    /// 从这一行开始的引号没有闭合
    UnclosedQuote { line: usize },
}

pub fn read_notes(text: &str) -> Result<Vec<CsvNote>, CsvError> {
    let mut rows = read_rows(text)?.into_iter();
    let headers: Vec<String> = rows
        .next()
        .ok_or(CsvError::Empty)?
        .iter()
        .map(|name| name.trim_matches(is_space).to_lowercase())
        .collect();
    let notes: Vec<CsvNote> = rows
        .enumerate()
        .map(|(index, mut row)| {
            // 中英文表头都认；同名的列以最后一列为准
            let mut take = |names: [&str; 2]| {
                names.into_iter().find_map(|name| {
                    let column = headers.iter().rposition(|header| header == name)?;
                    let value = std::mem::take(row.get_mut(column)?);
                    (!value.is_empty()).then_some(value)
                })
            };
            CsvNote {
                title: take(["title", "标题"]).unwrap_or_else(|| format!("导入笔记 {}", index + 1)),
                content: take(["content", "内容"]).unwrap_or_default(),
                tags: take(["tags", "标签"]).unwrap_or_default(),
                category: take(["category", "分类"]).unwrap_or_else(|| "default".into()),
                created_at: take(["created_at", "创建时间"]),
                updated_at: take(["updated_at", "更新时间"]),
            }
        })
        .collect();
    if notes.is_empty() {
        return Err(CsvError::Empty);
    }
    Ok(notes)
}

/// 空行跳过。没加引号的值去掉首尾空白，加了引号的原样保留
fn read_rows(text: &str) -> Result<Vec<Vec<String>>, CsvError> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut rest = text;
    loop {
        let (value, quoted, after) = read_field(rest).ok_or_else(|| CsvError::UnclosedQuote {
            line: text[..text.len() - rest.len()].matches('\n').count() + 1,
        })?;
        let blank = row.is_empty() && !quoted && value.is_empty();
        row.push(value);
        if let Some(next) = after.strip_prefix(',') {
            rest = next;
            continue;
        }
        let row = std::mem::take(&mut row);
        if !blank {
            rows.push(row);
        }
        match after.strip_prefix('\n') {
            Some(next) => rest = next,
            None => return Ok(rows),
        }
    }
}

/// 读一个值，返回（值，有没有引号，剩下的文字）。剩下的文字以逗号或换行开头，或者为空；引号没闭合时返回 None
fn read_field(text: &str) -> Option<(String, bool, &str)> {
    let lead = text.trim_start_matches(|c| c != '\n' && is_space(c));
    let Some(mut rest) = lead.strip_prefix('"') else {
        let end = text.find([',', '\n']).unwrap_or(text.len());
        let value = text[..end].trim_matches(is_space).to_string();
        return Some((value, false, &text[end..]));
    };
    let mut value = String::new();
    loop {
        let quote = rest.find('"')?;
        value.push_str(&rest[..quote]);
        rest = &rest[quote + 1..];
        match rest.strip_prefix('"') {
            Some(next) => {
                value.push('"');
                rest = next;
            }
            None => break,
        }
    }
    // 引号闭合后还有字：文件不规范，但不丢内容
    let end = rest.find([',', '\n']).unwrap_or(rest.len());
    value.push_str(rest[..end].trim_matches(is_space));
    Some((value, true, &rest[end..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rows(text: &str) -> Vec<Vec<String>> {
        read_rows(text).unwrap()
    }

    #[test]
    fn quoted_values_keep_newlines_commas_and_quotes() {
        assert_eq!(
            rows("\"a\nb\r\n c \",\"x,y\",\"说 \"\"好\"\"\"\r\nd, e ,"),
            [vec!["a\nb\r\n c ", "x,y", "说 \"好\""], vec!["d", "e", ""]]
        );
    }

    #[test]
    fn loose_files_are_read_without_losing_text() {
        assert_eq!(rows("\u{feff}\"a\" ,b"), [["a", "b"]]);
        assert_eq!(rows("5\" 屏,  \"x\"尾"), [["5\" 屏", "x尾"]]);
        assert_eq!(rows("a\n\n  \r\nb\n"), [["a"], ["b"]]);
        assert_eq!(rows("\"\"\n,"), [vec![""], vec!["", ""]]);
        assert!(rows("").is_empty());
    }

    #[test]
    fn unclosed_quotes_report_the_line_they_start_on() {
        assert_eq!(
            read_notes("title\n\"a\nb\"\n\"c\nd"),
            Err(CsvError::UnclosedQuote { line: 4 })
        );
    }

    #[test]
    fn columns_are_found_by_name() {
        let notes = read_notes("标题,Content,创建时间,其他\n甲,乙,2026-01-01,丙\n,丁").unwrap();
        assert_eq!(notes[0].title, "甲");
        assert_eq!(notes[0].content, "乙");
        assert_eq!(notes[0].category, "default");
        assert_eq!(notes[0].created_at.as_deref(), Some("2026-01-01"));
        assert_eq!(notes[1].title, "导入笔记 2");
        assert_eq!(notes[1].created_at, None);
        assert_eq!(read_notes("title,content\n"), Err(CsvError::Empty));
        assert_eq!(read_notes(""), Err(CsvError::Empty));
    }
}
