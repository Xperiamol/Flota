use crate::js::is_space;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;

const MAX_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_IMAGES_TOTAL: usize = 60 * 1024 * 1024;

pub fn js_trim(text: &str) -> &str {
    text.trim_matches(is_space)
}

pub fn mime_of_name(name: &str) -> Option<&'static str> {
    let ext = name.rsplit('.').next()?.to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        "avif" => Some("image/avif"),
        _ => None,
    }
}

#[derive(Default)]
pub struct ImageBudget {
    total: usize,
    pub skipped: u32,
}

impl ImageBudget {
    pub fn data_url(&mut self, bytes: &[u8], mime: Option<&str>) -> Option<String> {
        let mime = mime?;
        if bytes.is_empty() {
            return None;
        }
        if bytes.len() > MAX_IMAGE_BYTES
            || self.total.saturating_add(bytes.len()) > MAX_IMAGES_TOTAL
        {
            self.skipped = self.skipped.saturating_add(1);
            return None;
        }
        self.total += bytes.len();
        let encoded = STANDARD.encode(bytes);
        Some(format!("data:{mime};base64,{encoded}"))
    }
}

/// 行内只需转义反斜杠和尖括号（标题、表格单元等）
pub fn escape_inline(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '<' => out.push_str("\\<"),
            _ => out.push(ch),
        }
    }
    out
}

/// 与 textUtils.js 的 escapeLine 逐字节一致：
/// 1. escapeInline
/// 2. ^(\s*)(\d+)([.)])(?=\s|$) -> $1$2\$3
/// 3. ^(\s*)([#>+\-*=])(?=\s|$) -> $1\$2
/// 4. ^(\s*)([-*_]){3,}\s*$ -> 每个 [-*_] 前加反斜杠
pub fn escape_line(line: &str) -> String {
    let mut s = escape_inline(line);

    // Step 2: ^(\s*)(\d+)([.)])(?=\s|$)
    let lead_len = leading_js_space_bytes(&s);
    let rest = &s[lead_len..];
    let digits_len = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits_len > 0 {
        let after_digits = &rest[digits_len..];
        if let Some(punct) = after_digits.chars().next() {
            if matches!(punct, '.' | ')') {
                let after_punct = &after_digits[punct.len_utf8()..];
                if after_punct.is_empty() || after_punct.chars().next().is_some_and(is_space) {
                    let mut next = String::with_capacity(s.len() + 1);
                    next.push_str(&s[..lead_len + digits_len]);
                    next.push('\\');
                    next.push_str(after_digits);
                    s = next;
                }
            }
        }
    }

    // Step 3: ^(\s*)([#>+\-*=])(?=\s|$)
    let lead_len = leading_js_space_bytes(&s);
    let rest = &s[lead_len..];
    if let Some(ch) = rest.chars().next() {
        if matches!(ch, '#' | '>' | '+' | '-' | '*' | '=') {
            let after_ch = &rest[ch.len_utf8()..];
            if after_ch.is_empty() || after_ch.chars().next().is_some_and(is_space) {
                let mut next = String::with_capacity(s.len() + 1);
                next.push_str(&s[..lead_len]);
                next.push('\\');
                next.push_str(rest);
                s = next;
            }
        }
    }

    // Step 4: ^(\s*)([-*_]){3,}\s*$
    let lead_len = leading_js_space_bytes(&s);
    let rest = &s[lead_len..];
    let rule_len = rest
        .bytes()
        .take_while(|&b| matches!(b, b'-' | b'*' | b'_'))
        .count();
    if rule_len >= 3 && rest[rule_len..].chars().all(is_space) {
        let mut next = String::with_capacity(s.len() + rule_len);
        next.push_str(&s[..lead_len]);
        for ch in rest[..rule_len].chars() {
            next.push('\\');
            next.push(ch);
        }
        next.push_str(&rest[rule_len..]);
        s = next;
    }

    s
}

fn leading_js_space_bytes(s: &str) -> usize {
    let mut len = 0;
    for ch in s.chars() {
        if is_space(ch) {
            len += ch.len_utf8();
        } else {
            break;
        }
    }
    len
}

fn is_bullet_line(line: &str) -> bool {
    let rest = &line[leading_js_space_bytes(line)..];
    rest.starts_with("- ")
}

/// 同一页的多行：连续列表项用单换行，其他行之间空一行
pub fn join_lines(lines: &[String]) -> String {
    let mut out = String::new();
    for (index, line) in lines.iter().enumerate() {
        if index > 0 {
            if is_bullet_line(line) && is_bullet_line(&lines[index - 1]) {
                out.push('\n');
            } else {
                out.push_str("\n\n");
            }
        }
        out.push_str(line);
    }
    out
}

pub fn cell_text(value: &str) -> String {
    // .replace(/\r\n?|\n/g, '<br>').replace(/\|/g, '\\|').trim()
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '\r' => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                }
                out.push_str("<br>");
            }
            '\n' => out.push_str("<br>"),
            '|' => out.push_str("\\|"),
            _ => out.push(ch),
        }
    }
    js_trim(&out).to_owned()
}

/// 二维数组 → GFM 表格；首行作表头，去掉全空的尾列
pub fn markdown_table(rows: &[Vec<String>]) -> String {
    let clean: Vec<&Vec<String>> = rows
        .iter()
        .filter(|row| row.iter().any(|cell| !js_trim(cell).is_empty()))
        .collect();
    if clean.is_empty() {
        return String::new();
    }
    let mut width = clean.iter().map(|row| row.len()).max().unwrap_or(0);
    while width > 1
        && clean.iter().all(|row| {
            row.get(width - 1)
                .map(|cell| js_trim(cell).is_empty())
                .unwrap_or(true)
        })
    {
        width -= 1;
    }

    let format_row = |row: &[String]| -> String {
        let mut line = String::from("| ");
        for i in 0..width {
            if i > 0 {
                line.push_str(" | ");
            }
            let raw = row.get(i).map(String::as_str).unwrap_or("");
            let cell = cell_text(raw);
            if cell.is_empty() {
                line.push(' ');
            } else {
                line.push_str(&cell);
            }
        }
        line.push_str(" |");
        line
    };

    let mut lines = Vec::with_capacity(clean.len() + 1);
    lines.push(format_row(clean[0]));
    let mut sep = String::from("| ");
    for i in 0..width {
        if i > 0 {
            sep.push_str(" | ");
        }
        sep.push_str("---");
    }
    sep.push_str(" |");
    lines.push(sep);
    for row in &clean[1..] {
        lines.push(format_row(row));
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escape_line_matches_js_rules() {
        assert_eq!(escape_line("1. item"), "1\\. item");
        assert_eq!(escape_line("  23) item"), "  23\\) item");
        assert_eq!(escape_line("1.item"), "1.item");
        assert_eq!(escape_line("# heading"), "\\# heading");
        assert_eq!(escape_line("#tag"), "#tag");
        assert_eq!(escape_line("---"), "\\-\\-\\-");
        assert_eq!(escape_line("  ***  "), "  \\*\\*\\*  ");
        assert_eq!(escape_line("- - -"), "\\- - -");
        assert_eq!(escape_line("a\\b<c>"), "a\\\\b\\<c>");
    }

    #[test]
    fn markdown_table_trims_empty_rows_and_trailing_cols() {
        let rows = vec![
            vec!["A".into(), "B".into(), "".into()],
            vec!["".into(), " ".into(), "".into()],
            vec!["x|y".into(), "1\r\n2\n3\r4".into(), "  ".into()],
        ];
        assert_eq!(
            markdown_table(&rows),
            "| A | B |\n| --- | --- |\n| x\\|y | 1<br>2<br>3<br>4 |"
        );
    }
}
