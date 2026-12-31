//! Excel 数字格式 → 显示文字，逐条对应 SheetJS 的 SSF（18.8.30 numFmt）。
//! 少见写法不猜：返回 None，由调用方交回 SheetJS 处理。
use super::number::{
    is_int32, log10_floor, round, to_exponential, to_fixed, to_precision, to_text,
};
use chrono::{Datelike, Days, NaiveDate};
use regex::Regex;
use std::sync::LazyLock;

#[derive(Clone, Copy)]
pub enum Value<'a> {
    Number(f64),
    Text(&'a str),
}

macro_rules! pattern {
    ($name:ident, $text:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($text).unwrap());
    };
}

/// 内置格式编号对应的写法；没有列出的按常规显示
pub fn builtin(id: u32) -> &'static str {
    match id {
        1 | 59 => "0",
        2 | 60 => "0.00",
        3 | 61 => "#,##0",
        4 | 62 => "#,##0.00",
        5 | 63 => r##""$"#,##0_);\("$"#,##0\)"##,
        6 | 64 => r##""$"#,##0_);[Red]\("$"#,##0\)"##,
        7 | 65 => r##""$"#,##0.00_);\("$"#,##0.00\)"##,
        8 | 66 => r##""$"#,##0.00_);[Red]\("$"#,##0.00\)"##,
        9 | 67 => "0%",
        10 | 68 => "0.00%",
        11 => "0.00E+00",
        12 | 69 => "# ?/?",
        13 | 70 => "# ??/??",
        14 | 27..=31 | 36 | 50..=55 | 57 | 58 | 71 | 72 => "m/d/yy",
        15 | 73 => "d-mmm-yy",
        16 | 74 => "d-mmm",
        17 | 75 => "mmm-yy",
        18 => "h:mm AM/PM",
        19 => "h:mm:ss AM/PM",
        20 | 76 => "h:mm",
        21 | 32..=35 | 77 => "h:mm:ss",
        22 | 78 => "m/d/yy h:mm",
        37 => "#,##0 ;(#,##0)",
        38 => "#,##0 ;[Red](#,##0)",
        39 => "#,##0.00;(#,##0.00)",
        40 => "#,##0.00;[Red](#,##0.00)",
        41 => r##"_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)"##,
        42 => r##"_("$"* #,##0_);_("$"* (#,##0);_("$"* "-"_);_(@_)"##,
        43 => r##"_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)"##,
        44 => r##"_("$"* #,##0.00_);_("$"* (#,##0.00);_("$"* "-"??_);_(@_)"##,
        45 | 79 => "mm:ss",
        46 | 80 => "[h]:mm:ss",
        47 | 81 => "mmss.0",
        48 => "##0.0E+0",
        49 => "@",
        56 => r#""上午/下午 "hh"時"mm"分"ss"秒 ""#,
        _ => "General",
    }
}

fn is_general(format: &[char], at: usize) -> bool {
    format.get(at..at + 7).is_some_and(|word| {
        word.iter()
            .zip("general".chars())
            .all(|(a, b)| a.eq_ignore_ascii_case(&b))
    })
}

pub fn general(value: Value) -> String {
    let number = match value {
        Value::Text(text) => return text.to_owned(),
        Value::Number(number) if is_int32(number) => return to_text(number),
        Value::Number(number) => number,
    };
    let magnitude = log10_floor(number.abs());
    let widest = if number < 0.0 { 12 } else { 11 };
    let text = if (-4.0..=-1.0).contains(&magnitude) {
        to_precision(number, (10.0 + magnitude) as usize)
    } else if magnitude.abs() <= 9.0 {
        let fixed = strip_decimal(&to_fixed(number, 12));
        let precise = || to_precision(number, 10);
        if fixed.len() <= widest {
            fixed
        } else {
            Some(precise())
                .filter(|text| text.len() <= widest)
                .unwrap_or_else(|| to_exponential(number, 5))
        }
    } else if magnitude == 10.0 {
        to_fixed(number, 10).chars().take(12).collect()
    } else {
        let fixed = strip_decimal(&to_fixed(number, 11));
        if fixed.len() > widest || fixed == "0" || fixed == "-0" {
            to_precision(number, 6)
        } else {
            fixed
        }
    };
    strip_decimal(&normalize_exponent(&text.to_ascii_uppercase()))
}

/// 去掉小数末尾的 0
fn strip_decimal(text: &str) -> String {
    match text.split_once('.') {
        Some((whole, digits)) if digits.bytes().all(|byte| byte.is_ascii_digit()) => {
            let digits = digits.trim_end_matches('0');
            if digits.is_empty() {
                whole.to_owned()
            } else {
                format!("{whole}.{digits}")
            }
        }
        _ => text.to_owned(),
    }
}

fn normalize_exponent(text: &str) -> String {
    let Some((mantissa, exponent)) = text.split_once('E') else {
        return text.to_owned();
    };
    let (sign, digits) = exponent.split_at(1);
    format!("{}E{sign}{digits:0>2}", strip_decimal(mantissa))
}

/// 没有返回时表示 SheetJS 也会报错，或这里不处理的写法
pub fn format(format: &str, value: Value, date1904: bool) -> Option<String> {
    let chars: Vec<char> = format.chars().collect();
    if chars.iter().any(|&c| c > '\u{ffff}') {
        return None;
    }
    if is_general(&chars, 0) {
        return Some(general(value));
    }
    let (sections, section) = choose_section(&chars, value)?;
    if is_general(&section, 0) {
        return Some(general(value));
    }
    if let Value::Text(text) = value {
        if text.is_empty() {
            return Some(String::new());
        }
        if section.contains(&'0') {
            return None;
        }
    }
    evaluate(&section, value, sections, date1904)
}

fn split_sections(format: &[char]) -> Option<Vec<Vec<char>>> {
    let mut sections = vec![Vec::new()];
    let mut quoted = false;
    let mut chars = format.iter();
    while let Some(&c) = chars.next() {
        if c == ';' {
            // 引号里的分号也会切开，与 SheetJS 相同
            sections.push(Vec::new());
            continue;
        }
        let section = sections.last_mut()?;
        section.push(c);
        match c {
            '"' => quoted = !quoted,
            '_' | '*' | '\\' => section.extend(chars.next()),
            _ => {}
        }
    }
    (!quoted).then_some(sections)
}

pattern!(CONDITION, r"\[(=|>=?|<[>=]?)(-?[0-9]+(?:\.[0-9]*)?)\]");
pattern!(CONDITION_START, r"\[[=<>]");

fn choose_section(format: &[char], value: Value) -> Option<(usize, Vec<char>)> {
    let mut sections = split_sections(format)?;
    let mut count = sections.len();
    if count > 4 {
        return None;
    }
    let has_text = sections[count - 1].contains(&'@');
    let Value::Number(number) = value else {
        let text = if count == 4 || has_text {
            sections.pop()?
        } else {
            vec!['@']
        };
        return Some((4, text));
    };
    let last = count - 1;
    if count < 4 && has_text {
        count -= 1;
    }
    let general: Vec<char> = "General".chars().collect();
    let pick = |index: usize| sections[index].clone();
    let [positive, negative, zero] = match (last, has_text) {
        (0, true) => [general.clone(), general.clone(), general],
        (0, false) | (1, true) => [pick(0), pick(0), pick(0)],
        (1, false) | (2, true) => [pick(0), pick(1), pick(0)],
        _ => [pick(0), pick(1), pick(2)],
    };
    let text = |section: &[char]| section.iter().collect::<String>();
    let (first, second) = (text(&positive), text(&negative));
    if CONDITION_START.is_match(&first) || CONDITION_START.is_match(&second) {
        let test = |section: &str| {
            let found = CONDITION.captures(section)?;
            let limit: f64 = found[2].parse().ok()?;
            Some(match &found[1] {
                "=" => number == limit,
                ">" => number > limit,
                "<" => number < limit,
                "<>" => number != limit,
                ">=" => number >= limit,
                _ => number <= limit,
            })
        };
        let section = match (test(&first), test(&second)) {
            (Some(true), _) => positive,
            (_, Some(true)) => negative,
            (Some(_), Some(_)) => zero,
            _ => negative,
        };
        return Some((count, section));
    }
    let section = if number > 0.0 {
        positive
    } else if number < 0.0 {
        negative
    } else {
        zero
    };
    Some((count, section))
}

#[derive(Clone)]
struct DateParts {
    serial: f64,
    fraction: f64,
    year: i32,
    month: usize,
    day: u32,
    hour: i64,
    minute: i64,
    second: i64,
    weekday: usize,
}

fn parse_date(value: f64, date1904: bool) -> Option<DateParts> {
    if !(0.0..=2_958_465.0).contains(&value) {
        return None;
    }
    // Excel 只认 15 位有效数字
    let text = to_precision(value, 16);
    let value: f64 = match text.split_once('e') {
        Some((mantissa, exponent)) => format!("{}e{exponent}", &mantissa[..mantissa.len().min(16)]),
        None if text.contains('.') => {
            text[..text.len().min(if text.starts_with("0.") { 17 } else { 16 })].to_owned()
        }
        None => format!("{}{}", &text[..15], "0".repeat(text.len() - 15)),
    }
    .parse()
    .ok()?;
    let mut serial = value.trunc();
    let mut date = serial as u64;
    let mut time = (86400.0 * (value - serial)).floor();
    let mut fraction = 86400.0 * (value - serial) - time;
    if fraction.abs() < 1e-6 {
        fraction = 0.0;
    }
    if date1904 {
        date += 1462;
    }
    if fraction > 0.9999 {
        fraction = 0.0;
        time += 1.0;
        if time == 86400.0 {
            time = 0.0;
            date += 1;
            serial += 1.0;
        }
    }
    // Excel 把 1900 年当闰年：60 是不存在的 2 月 29 日，之前的星期差一天
    let (year, month, day, weekday) = match date {
        60 => (1900, 2, 29, 3),
        0 => (1900, 1, 0, 6),
        _ => {
            if date > 60 {
                date -= 1;
            }
            let day = NaiveDate::from_ymd_opt(1899, 12, 31)?.checked_add_days(Days::new(date))?;
            let weekday = day.weekday().num_days_from_sunday() as usize;
            let weekday = if date < 60 {
                (weekday + 6) % 7
            } else {
                weekday
            };
            (day.year(), day.month() as usize, day.day(), weekday)
        }
    };
    let time = time as i64;
    Some(DateParts {
        serial,
        fraction,
        year,
        month,
        day,
        hour: time / 3600,
        minute: time / 60 % 60,
        second: time % 60,
        weekday,
    })
}

const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];
const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

fn write_date(kind: char, text: &str, date: &DateParts, decimals: usize) -> Option<String> {
    let len = text.chars().count();
    let (value, width) = match (kind, len) {
        ('y' | 'b', _) => {
            let year = i64::from(date.year) + if kind == 'b' { 543 } else { 0 };
            if len <= 2 {
                (year % 100, 2)
            } else {
                (year % 10000, 4)
            }
        }
        ('m', 1 | 2) => (date.month as i64, len),
        ('m', _) => {
            let name = MONTHS[date.month - 1];
            return Some(
                name[..match len {
                    3 => 3,
                    5 => 1,
                    _ => name.len(),
                }]
                    .to_owned(),
            );
        }
        ('d', 1 | 2) => (i64::from(date.day), len),
        ('d', _) => {
            let name = DAYS[date.weekday];
            return Some(name[..if len == 3 { 3 } else { name.len() }].to_owned());
        }
        ('h', 1 | 2) => (1 + (date.hour + 11) % 12, len),
        ('H', 1 | 2) => (date.hour, len),
        ('M', 1 | 2) => (date.minute, len),
        ('s', _) => return write_seconds(text, date, decimals),
        ('Z', _) => {
            let hours = date.serial as i64 * 24 + date.hour;
            let minutes = hours * 60 + date.minute;
            let seconds = if decimals == 0 {
                round(date.second as f64 + date.fraction) as i64
            } else {
                date.second
            };
            let value = match text {
                "[h]" | "[hh]" => hours,
                "[m]" | "[mm]" => minutes,
                "[s]" | "[ss]" => minutes * 60 + seconds,
                _ => return None,
            };
            (value, len - 2)
        }
        ('e', _) => (i64::from(date.year), 1),
        _ => return None,
    };
    Some(format!("{value:0width$}"))
}

fn write_seconds(text: &str, date: &DateParts, decimals: usize) -> Option<String> {
    if !matches!(text, "s" | "ss" | ".0" | ".00" | ".000") {
        return None;
    }
    if date.fraction == 0.0 && !text.starts_with('.') {
        return Some(format!("{:0width$}", date.second, width = text.len()));
    }
    let scale = match decimals {
        0 => 1.0,
        1 => 10.0,
        3 => 1000.0,
        _ => 100.0,
    };
    let mut total = round(scale * (date.second as f64 + date.fraction));
    if total >= 60.0 * scale {
        total = 0.0;
    }
    if text == "s" {
        return Some(to_text(total / scale));
    }
    let padded = format!("{:0>width$}", to_text(total), width = 2 + decimals);
    Some(if text == "ss" {
        padded[..2].to_owned()
    } else {
        format!(
            ".{}",
            padded[2..].chars().take(text.len() - 1).collect::<String>()
        )
    })
}

fn is_duration(block: &str) -> bool {
    block
        .strip_prefix('[')
        .and_then(|rest| rest.strip_suffix(']'))
        .is_some_and(|inner| {
            inner.chars().all(|c| {
                matches!(
                    c,
                    'H' | 'h' | 'M' | 'm' | 'S' | 's' | '\u{e0a}' | '\u{e19}' | '\u{e17}'
                )
            })
        })
}

fn has_word(format: &[char], at: usize, word: &str) -> bool {
    word.chars().enumerate().all(|(offset, c)| {
        format
            .get(at + offset)
            .is_some_and(|f| f.to_ascii_uppercase() == c)
    })
}

/// `[…]` 从 at 开始，返回（整段，之后的位置）
fn read_block(format: &[char], at: usize) -> Option<(String, usize)> {
    let end = at + format[at..].iter().position(|&c| c == ']')?;
    let block: String = format[at..=end].iter().collect();
    // 套着的方括号写法不合规范
    (!block[1..].contains('[')).then_some((block, end + 1))
}

fn is_date_format(format: &[char]) -> Option<bool> {
    let mut at = 0;
    while let Some(&c) = format.get(at) {
        match c {
            'G' if is_general(format, at) => at += 7,
            '"' => at += 2 + format[at + 1..].iter().position(|&c| c == '"')?,
            '\\' | '_' => at += 2,
            'B' | 'b' | 'M' | 'D' | 'Y' | 'H' | 'S' | 'E' | 'm' | 'd' | 'y' | 'h' | 's' | 'e'
            | 'g' => return Some(true),
            'A' | 'a' | '上'
                if ["A/P", "AM/PM", "上午/下午"]
                    .iter()
                    .any(|word| has_word(format, at, word)) =>
            {
                return Some(true)
            }
            '[' => {
                let (block, next) = read_block(format, at)?;
                if is_duration(&block) {
                    return Some(true);
                }
                at = next;
            }
            '.' | '0' | '#' => {
                at += 1;
                while let Some(&c) = format.get(at) {
                    let escaped_dash = c == '\\'
                        && format.get(at + 1) == Some(&'-')
                        && matches!(format.get(at + 2), None | Some('0' | '#'));
                    if !"0#?.,E+-%".contains(c) && !escaped_dash {
                        break;
                    }
                    at += 1;
                }
            }
            '*' => at += 1 + usize::from(matches!(format.get(at + 1), Some(' ' | '*'))),
            _ => at += 1,
        }
    }
    Some(false)
}

struct Token {
    /// SSF 的记号类型：t 文字、T 文本占位、n 数字、? 占位、D 普通数字、; 已并入前面，其余是日期字段
    kind: char,
    text: String,
}

fn evaluate(format: &[char], value: Value, sections: usize, date1904: bool) -> Option<String> {
    let mut date: Option<DateParts> = None;
    let number = match value {
        Value::Number(number) => Some(number),
        Value::Text(_) => None,
    };
    let mut tokens: Vec<Token> = Vec::new();
    let mut hour_kind = 'H';
    let mut last = 't';
    let mut at = 0;
    while let Some(&c) = format.get(at) {
        let mut push = |kind: char, text: String| tokens.push(Token { kind, text });
        // 从 at 起连续满足条件的字符
        let run = |keep: &dyn Fn(char) -> bool| -> String {
            format[at..]
                .iter()
                .copied()
                .take_while(|&c| keep(c))
                .collect()
        };
        // 日期不合法时整格留空（外层 None 是交回 JS，内层是留空）
        macro_rules! need_date {
            () => {
                if date.is_none() {
                    date = parse_date(number?, date1904);
                    if date.is_none() {
                        return Some(String::new());
                    }
                }
            };
        }
        match c {
            'G' => {
                if !is_general(format, at) {
                    return None;
                }
                push('G', String::new());
                at += 7;
            }
            '"' => {
                let end = at + 1 + format[at + 1..].iter().position(|&c| c == '"')?;
                push('t', format[at + 1..end].iter().collect());
                at = end + 1;
            }
            '\\' => {
                let next = format.get(at + 1)?;
                push(
                    if matches!(next, '(' | ')') {
                        *next
                    } else {
                        't'
                    },
                    next.to_string(),
                );
                at += 2;
            }
            '_' => {
                push('t', " ".into());
                at += 2;
            }
            '@' => {
                push('T', general_text(value));
                at += 1;
            }
            'B' | 'b' if format.get(at + 1) == Some(&'2') => return None,
            'B' | 'b' if format.get(at + 1) == Some(&'1') => {
                need_date!();
                push('X', String::new());
                last = c;
                at += 2;
            }
            'B' | 'b' | 'M' | 'D' | 'Y' | 'H' | 'S' | 'E' | 'm' | 'd' | 'y' | 'h' | 's' | 'e'
            | 'g' => {
                if number? < 0.0 {
                    return Some(String::new());
                }
                need_date!();
                let lower = c.to_ascii_lowercase();
                let text = run(&|next| next.to_ascii_lowercase() == lower).to_ascii_lowercase();
                at += text.len();
                let kind = match lower {
                    'm' if last.eq_ignore_ascii_case(&'h') => 'M',
                    'h' => hour_kind,
                    _ => lower,
                };
                push(kind, text);
                last = kind;
            }
            'A' | 'a' | '上' => {
                if date.is_none() {
                    date = parse_date(number?, date1904);
                }
                let afternoon = date.as_ref().is_some_and(|date| date.hour >= 12);
                let (text, len) = if has_word(format, at, "A/P") {
                    (if afternoon { format[at + 2] } else { c }.to_string(), 3)
                } else if has_word(format, at, "AM/PM") {
                    (if afternoon { "PM" } else { "AM" }.to_owned(), 5)
                } else if has_word(format, at, "上午/下午") {
                    (if afternoon { "下午" } else { "上午" }.to_owned(), 5)
                } else {
                    (c.to_string(), 1)
                };
                if len > 1 {
                    if date.is_none() {
                        return Some(String::new());
                    }
                    hour_kind = 'h';
                }
                push(if len > 1 { 'T' } else { 't' }, text);
                last = c;
                at += len;
            }
            '[' => {
                let (block, next) = read_block(format, at)?;
                at = next;
                if is_duration(&block) {
                    need_date!();
                    last = block.chars().nth(1)?;
                    push('Z', block.to_lowercase());
                } else if let Some((_, symbol)) = block.split_once('$') {
                    // 货币符号；[$-804] 这类只写了地区的显示成 $
                    let symbol = symbol
                        .split(['-', ']'])
                        .next()
                        .filter(|symbol| !symbol.is_empty())
                        .unwrap_or("$");
                    if !is_date_format(format)? {
                        push('t', symbol.to_owned());
                    }
                }
            }
            '.' if date.is_some() => {
                let zeros = format[at + 1..].iter().take_while(|&&c| c == '0').count();
                push('s', format!(".{}", "0".repeat(zeros)));
                at += 1 + zeros;
            }
            '.' | '0' | '#' => {
                let text = run(&|next| "0#?.,E+-%".contains(next));
                at += text.len();
                push('n', text);
            }
            '?' => {
                let text = run(&|next| next == '?');
                at += text.len();
                push('?', text);
                last = '?';
            }
            '*' => at += 1 + usize::from(matches!(format.get(at + 1), Some(' ' | '*'))),
            '(' | ')' => {
                push(if sections == 1 { 't' } else { c }, c.to_string());
                at += 1;
            }
            '1'..='9' => {
                let text = run(&|next| next.is_ascii_digit());
                at += text.len();
                push('D', text);
            }
            ' ' => {
                push(' ', " ".into());
                at += 1;
            }
            _ => {
                if !",$-+/():!^&'~{}<>=€acfijklopqrtuvwxzP".contains(c) {
                    return None;
                }
                push('t', c.to_string());
                at += 1;
            }
        }
    }
    let decimals = settle_time(&mut tokens, hour_kind, date.as_mut())?;
    fill_tokens(tokens, value, sections, date.as_ref(), decimals)
}

fn general_text(value: Value) -> String {
    match value {
        Value::Number(number) => to_text(number),
        Value::Text(text) => text.to_owned(),
    }
}

/// 分清 m 是月还是分，并按最小的时间单位进位。返回秒的小数位数
fn settle_time(
    tokens: &mut [Token],
    hour_kind: char,
    date: Option<&mut DateParts>,
) -> Option<usize> {
    let mut unit = 0;
    let mut decimals = 0;
    let mut last = 't';
    for token in tokens.iter_mut().rev() {
        match token.kind {
            'h' | 'H' => {
                token.kind = hour_kind;
                last = 'h';
                unit = unit.max(1);
            }
            's' => {
                last = 's';
                unit = unit.max(3);
                if token.text.len() > 1 && token.text.starts_with('.') {
                    decimals = decimals.max(token.text.len() - 1);
                    unit = 4;
                }
            }
            'd' | 'y' | 'e' => last = token.kind,
            'M' => {
                last = 'M';
                unit = unit.max(2);
            }
            'm' if last == 's' => {
                token.kind = 'M';
                unit = unit.max(2);
            }
            'Z' => {
                unit = unit.max(match token.text.chars().nth(1) {
                    Some('h') => 1,
                    Some('m') => 2,
                    Some('s') => 3,
                    _ => 0,
                })
            }
            _ => {}
        }
    }
    if unit == 0 {
        return Some(decimals);
    }
    let date = date?;
    let carry = if unit < 4 {
        date.fraction >= 0.5
    } else {
        let scale = [1.0, 10.0, 100.0, 1000.0]
            .get(decimals)
            .copied()
            .unwrap_or(1.0);
        if scale > 1.0 {
            date.fraction = round(date.fraction * scale) / scale;
        }
        date.fraction >= 1.0
    };
    if carry {
        date.fraction = 0.0;
        date.second += 1;
    }
    if date.second >= 60 {
        date.second = 0;
        date.minute += 1;
    }
    if date.minute >= 60 {
        date.minute = 0;
        date.hour += 1;
    }
    if date.hour >= 24 {
        // SheetJS 重算日期时不带 1904 选项
        let next = parse_date(date.serial + 1.0, false)?;
        *date = DateParts {
            fraction: date.fraction,
            hour: 0,
            minute: date.minute,
            second: date.second,
            ..next
        };
    }
    Some(decimals)
}

fn fill_tokens(
    mut tokens: Vec<Token>,
    value: Value,
    sections: usize,
    date: Option<&DateParts>,
    decimals: usize,
) -> Option<String> {
    // 相邻的数字占位合成一段，整体算一次再分回各处
    let mut combined = String::new();
    let mut at = 0;
    while at < tokens.len() {
        match tokens[at].kind {
            'X' => tokens[at].kind = ';',
            'd' | 'm' | 'y' | 'h' | 'H' | 'M' | 's' | 'e' | 'b' | 'Z' => {
                tokens[at].text = write_date(tokens[at].kind, &tokens[at].text, date?, decimals)?;
                tokens[at].kind = 't';
            }
            'n' | '?' => {
                let mut next = at + 1;
                while next < tokens.len() {
                    let token = &tokens[next];
                    let after = tokens.get(next + 1);
                    let joins = match token.kind {
                        '?' | 'D' => true,
                        ' ' => after.is_some_and(|after| {
                            after.kind == '?' || after.kind == 't' && after.text == "/"
                        }),
                        't' => {
                            token.text == "/"
                                || after.is_some_and(|after| {
                                    after.kind == '?' || after.kind == 't' && after.text == "/"
                                })
                        }
                        _ => false,
                    };
                    if !joins {
                        break;
                    }
                    let text = std::mem::take(&mut tokens[next].text);
                    tokens[at].text.push_str(&text);
                    tokens[next].kind = ';';
                    next += 1;
                }
                combined.push_str(&tokens[at].text);
                at = next - 1;
            }
            'G' => {
                tokens[at].text = general(value);
                tokens[at].kind = 't';
            }
            _ => {}
        }
        at += 1;
    }
    if !combined.is_empty() {
        let Value::Number(number) = value else {
            return None;
        };
        if !combined.is_ascii() || tokens.iter().any(|token| token.kind == 'T') {
            return None;
        }
        let shown = if number < 0.0 && sections > 1 {
            -number
        } else {
            number
        };
        let mut digits = write_number(&combined, shown)?;
        if shown < 0.0 && tokens[0].kind == 't' {
            digits.remove(0);
            tokens[0].text.insert(0, '-');
        }
        spread_digits(&mut tokens, &digits);
        for at in 0..tokens.len() {
            if matches!(tokens[at].kind, 'n' | '?') {
                let negate = sections > 1 && number < 0.0 && at > 0 && tokens[at - 1].text == "-";
                tokens[at].text =
                    write_number(&tokens[at].text, if negate { -number } else { number })?;
            }
        }
    }
    Some(tokens.into_iter().map(|token| token.text).collect())
}

/// 把算好的数字分回各个占位；带指数的不分，由调用方逐段计算
fn spread_digits(tokens: &mut [Token], digits: &str) {
    if digits.contains('E') {
        return;
    }
    let digits: Vec<char> = digits.chars().collect();
    let slot = |token: &Token| matches!(token.kind, 'n' | '?');
    let point = tokens
        .iter()
        .position(|token| token.kind != 't' && token.text.contains('.'));
    let whole = digits.iter().position(|&c| c == '.');
    // 还没放出去的整数位个数
    let mut left = if point.is_some() {
        whole.unwrap_or(0)
    } else {
        digits.len()
    };
    let mut first = None;
    for at in (0..point.map_or(tokens.len(), |point| point + 1)).rev() {
        let token = &mut tokens[at];
        if !slot(token) {
            continue;
        }
        if point.is_none() {
            let take = left.min(token.text.len());
            token.text = digits[left - take..left].iter().collect();
            left -= take;
        } else {
            let split = token
                .text
                .find('.')
                .filter(|_| Some(at) == point)
                .unwrap_or(token.text.len());
            let mut text: Vec<char> = Vec::new();
            for c in token.text[..split].chars().rev() {
                if left > 0 && matches!(c, '0' | '#') {
                    left -= 1;
                    text.push(digits[left]);
                }
            }
            token.text = text
                .into_iter()
                .rev()
                .chain(token.text[split..].chars())
                .collect();
        }
        token.kind = 't';
        first = Some(at);
    }
    if let Some(first) = first {
        tokens[first]
            .text
            .insert_str(0, &digits[..left].iter().collect::<String>());
    }
    let Some(point) = point else { return };
    let mut decimals = digits.iter().skip(whole.map_or(0, |whole| whole + 1));
    for (at, token) in tokens.iter_mut().enumerate().skip(point) {
        if at != point && !matches!(token.kind, 'n' | '?' | '(') {
            continue;
        }
        let keep = if at == point {
            token.text.find('.').map_or(0, |dot| dot + 1)
        } else {
            0
        };
        let places = token.text.len() - keep;
        token.text.truncate(keep);
        token.text.extend(decimals.by_ref().take(places));
        token.kind = 't';
    }
}

fn commaify(digits: &str) -> String {
    let mut text = String::with_capacity(digits.len() * 4 / 3);
    for (at, c) in digits.chars().enumerate() {
        if at > 0 && (digits.len() - at).is_multiple_of(3) {
            text.push(',');
        }
        text.push(c);
    }
    text
}

/// 没有数字可填的占位：0 显示 0，? 显示空格，# 不显示
fn placeholders(format: &str) -> String {
    format
        .chars()
        .filter(|&c| c != '#')
        .map(|c| if c == '?' { ' ' } else { c })
        .collect()
}

fn zero_pad(text: String, width: usize) -> String {
    format!("{text:0>width$}")
}

/// JS 的 substr：start 可以是负数（从末尾数），越界取空
fn substr(text: &str, start: isize, len: isize) -> &str {
    let size = text.len() as isize;
    let start = if start < 0 {
        (size + start).max(0)
    } else {
        start.min(size)
    };
    let end = (start + len.max(0)).min(size);
    &text[start as usize..end as usize]
}

pattern!(ZEROS, "^00+$");
pattern!(HASHES, "^[#?]+$");
pattern!(FIXED_FRACTION, r"# (\?+)( ?)/( ?)([0-9]+)");
pattern!(HASHES_ZEROS, "^#+0+$");
pattern!(DECIMALS, r"^#*0*\.([0#]+)");
pattern!(LEADING_HASHES, "^#+([0.])");
pattern!(BARE_POINT, r"^(0*)\.(#*)$");
pattern!(THOUSANDS, r"^#{1,3},##0(\.?)$");
pattern!(THOUSANDS_DECIMALS, r"^#,##0\.([#0]*0)$");
pattern!(NESTED_THOUSANDS, "^#,#*,#0");
pattern!(NESTED_PREFIX, "^#,#*,");
pattern!(DASHED, r"^([0#]+)(\\?-([0#]+))+$");
pattern!(PHONE, r"\(###\) ###\\?-####");
pattern!(FRACTION, "^([#0?]+)( ?)/( ?)([#0?]+)");
pattern!(MIXED_FRACTION, "^# ([#0?]+)( ?)/( ?)([#0?]+)");
pattern!(DIGITS, "^[#0?]+$");
pattern!(FLOAT_DECIMALS, r"^([#0?]+)\.([#0]+)$");
pattern!(INT_DECIMALS, r"^([#0]+)\.([#0]+)$");
pattern!(PADDED_THOUSANDS, r"^00,000\.([#0]*0)$");
pattern!(TRAILING_DECIMALS, r"\.[0#?]*$");
pattern!(ENGINEERING, r"^#+0\.0E\+0$");

fn write_number(format: &str, value: f64) -> Option<String> {
    if format.ends_with(',') {
        let kept = format.trim_end_matches(',');
        if kept.is_empty() {
            return None;
        }
        return write_number(
            kept,
            value / 10f64.powi(3 * (format.len() - kept.len()) as i32),
        );
    }
    if format.contains('%') {
        let kept = format.replace('%', "");
        let count = format.len() - kept.len();
        return Some(
            write_number(&kept, value * 10f64.powi(2 * count as i32))? + &"%".repeat(count),
        );
    }
    if format.contains('E') {
        return write_exponential(format, value);
    }
    if let Some(rest) = format.strip_prefix('$') {
        return Some(format!(
            "${}",
            write_number(rest.strip_prefix(' ').unwrap_or(rest), value)?
        ));
    }
    let int = is_int32(value);
    let magnitude = value.abs();
    let sign = if value < 0.0 { "-" } else { "" };
    let rounded = |value: f64| to_text(round(value));
    if ZEROS.is_match(format) {
        return Some(sign.to_owned() + &zero_pad(rounded(magnitude), format.len()));
    }
    if HASHES.is_match(format) {
        let digits = rounded(value);
        let digits = if digits == "0" { "" } else { &digits };
        return Some(pad_placeholders(format, digits));
    }
    if let Some(found) = FIXED_FRACTION.captures(format) {
        return Some(fixed_fraction(&found, magnitude, sign, int));
    }
    if HASHES_ZEROS.is_match(format) {
        return Some(
            sign.to_owned() + &zero_pad(rounded(magnitude), format.len() - format.find('0')?),
        );
    }
    if let Some(found) = DECIMALS.captures(format) {
        let zeros = placeholders(&found[1]);
        let mut text = if int {
            to_text(value)
        } else {
            round_places(value, found[1].len())
        };
        if !text.contains('.') {
            text.push('.');
            text.push_str(&zeros);
        }
        let places = text.len() - text.find('.')? - 1;
        if text
            .bytes()
            .rev()
            .take(places)
            .all(|byte| byte.is_ascii_digit())
        {
            text.push_str(&"0".repeat(zeros.len().saturating_sub(places)));
        }
        return Some(if format.contains("0.") {
            text
        } else {
            drop_leading_zero(text)
        });
    }
    let format = &*LEADING_HASHES.replace(format, "$1");
    if let Some(found) = BARE_POINT.captures(format) {
        // 走到这里小数点后面没有占位
        let mut text = if int {
            to_text(magnitude)
        } else {
            round_places(magnitude, 0)
        };
        if text.bytes().all(|byte| byte.is_ascii_digit()) {
            text.push('.');
        }
        return Some(
            sign.to_owned()
                + &if found[1].is_empty() {
                    drop_leading_zero(text)
                } else {
                    text
                },
        );
    }
    if THOUSANDS.is_match(format) {
        return Some(sign.to_owned() + &commaify(&rounded(magnitude)));
    }
    if let Some(found) = THOUSANDS_DECIMALS.captures(format) {
        let places = found[1].len();
        if value < 0.0 {
            return Some(format!("-{}", write_number(format, -value)?));
        }
        let (whole, decimals) = split_places(value, places);
        return Some(format!(
            "{}.{}",
            commaify(&to_text(whole)),
            zero_pad(to_text(decimals), places)
        ));
    }
    if NESTED_THOUSANDS.is_match(format) {
        return write_number(&NESTED_PREFIX.replace(format, ""), value);
    }
    if DASHED.is_match(format) {
        let digits = write_number(&format.replace(['\\', '-'], ""), value)?;
        let mut digits = digits.chars().rev();
        let text: Vec<char> = format
            .replace('\\', "")
            .chars()
            .rev()
            .filter_map(|c| match c {
                '0' => Some(digits.next().unwrap_or('0')),
                '#' => digits.next(),
                _ => Some(c),
            })
            .collect();
        return Some(text.into_iter().rev().collect());
    }
    if PHONE.is_match(format) {
        let digits = write_number("##########", value)?;
        return Some(format!(
            "({}) {}-{}",
            substr(&digits, 0, 3),
            substr(&digits, 3, 3),
            substr(&digits, 6, 99)
        ));
    }
    if let Some(found) = FRACTION.captures(format) {
        let width = found[4].len().min(7);
        let (_, top, bottom) = fraction(magnitude, 10f64.powi(width as i32) - 1.0, false);
        let mut top = write_number(&found[1], top)?;
        if top.ends_with(' ') {
            top.pop();
            top.push('0');
        }
        let bottom = format!("{:<width$}", to_text(bottom));
        let lead = if bottom.len() < found[4].len() {
            placeholders(&found[4][found[4].len() - bottom.len()..])
        } else {
            String::new()
        };
        return Some(format!(
            "{sign}{top}{}/{}{lead}{bottom}",
            &found[2], &found[3]
        ));
    }
    if let Some(found) = MIXED_FRACTION.captures(format) {
        let width = found[1].len().max(found[4].len()).min(7);
        let (whole, top, bottom) = fraction(magnitude, 10f64.powi(width as i32) - 1.0, true);
        let whole = match (whole == 0.0, top == 0.0) {
            (false, _) => to_text(whole),
            (true, true) => "0".into(),
            (true, false) => String::new(),
        };
        let rest = if top == 0.0 {
            " ".repeat(2 * width + 1 + found[2].len() + found[3].len())
        } else {
            format!(
                "{:>width$}{}/{}{:<width$}",
                to_text(top),
                &found[2],
                &found[3],
                to_text(bottom)
            )
        };
        return Some(format!("{sign}{whole} {rest}"));
    }
    if DIGITS.is_match(format) {
        return Some(pad_placeholders(format, &rounded(value)));
    }
    if let Some(found) = if int { &INT_DECIMALS } else { &FLOAT_DECIMALS }.captures(format) {
        let mut text = to_fixed(value, found[2].len().min(10));
        // 去掉末尾的 0，但至少留一位非 0 字符后的内容（"1.50" → "1.5"，"2.0" → "2."）
        let kept = text.trim_end_matches('0').len();
        if kept > 0 {
            text.truncate(kept);
        }
        let point = text.find('.').map_or(-1, |at| at as isize);
        let lead = format.find('.')? as isize - point;
        let size = format.len() as isize;
        let tail = size - text.len() as isize - lead;
        let tail = substr(format, size - tail, size);
        return Some(placeholders(&format!(
            "{}{text}{tail}",
            substr(format, 0, lead)
        )));
    }
    if let Some(found) = PADDED_THOUSANDS.captures(format) {
        let places = found[1].len();
        if value < 0.0 {
            return Some(format!("-{}", write_number(format, -value)?));
        }
        let decimals = if int {
            0.0
        } else {
            split_places(value, places).1
        };
        let whole = to_text(value.floor());
        let whole = match whole.len() {
            0..=3 => format!("00,{whole:0>3}"),
            4 => format!("0{}", commaify(&whole)),
            _ => commaify(&whole),
        };
        return Some(format!("{whole}.{}", zero_pad(to_text(decimals), places)));
    }
    let thousands = |value: f64| commaify(&rounded(value));
    match format {
        "###,###" | "##,###" | "#,###" => {
            let text = thousands(magnitude);
            Some(if text == "0" {
                String::new()
            } else {
                sign.to_owned() + &text
            })
        }
        _ if int => {
            let point = TRAILING_DECIMALS.find(format)?.start();
            Some(write_number(&format[..point], value)? + &placeholders(&format[point..]))
        }
        "###,##0.00" => write_number("#,##0.00", value),
        "###,###.00" | "#,###.00" => write_number("#,##0.00", value).map(drop_leading_zero),
        _ => None,
    }
}

fn pad_placeholders(format: &str, digits: &str) -> String {
    placeholders(&format[..format.len().saturating_sub(digits.len())]) + digits
}

fn drop_leading_zero(text: String) -> String {
    match text.strip_prefix("0.") {
        Some(rest) => format!(".{rest}"),
        None => text,
    }
}

/// 保留 places 位小数，末尾的 0 不写
fn round_places(value: f64, places: usize) -> String {
    let scale = 10f64.powi(places as i32);
    to_text(round(value * scale) / scale)
}

/// 拆成整数和小数两部分，小数进位时整数加一。value 不是负数
fn split_places(value: f64, places: usize) -> (f64, f64) {
    let decimals = round((value - value.floor()) * 10f64.powi(places as i32));
    if to_text(decimals).len() > places {
        (value.floor() + 1.0, 0.0)
    } else {
        (value.floor(), decimals)
    }
}

/// 分母写死的分数，如 `# ??/16`
fn fixed_fraction(found: &regex::Captures, value: f64, sign: &str, int: bool) -> String {
    let (top, bottom) = (&found[1], &found[4]);
    if int {
        let whole = if value == 0.0 {
            String::new()
        } else {
            to_text(value)
        };
        return format!("{sign}{whole}{}", " ".repeat(top.len() + 2 + bottom.len()));
    }
    let base: f64 = bottom.parse().unwrap_or(f64::NAN);
    let parts = round(value * base);
    let whole = (parts / base).floor();
    let rest = parts - whole * base;
    let whole = if whole == 0.0 {
        String::new()
    } else {
        to_text(whole)
    };
    let rest = if rest == 0.0 {
        " ".repeat(top.len() + 1 + bottom.len())
    } else {
        let width = top.len();
        format!(
            "{:>width$}{}/{}{}",
            to_text(rest),
            &found[2],
            &found[3],
            zero_pad(to_text(base), bottom.len())
        )
    };
    format!("{sign}{whole} {rest}")
}

/// 用连分数找分母不超过 limit 的最接近的分数，返回（整数，分子，分母）。value 不是负数
fn fraction(value: f64, limit: f64, mixed: bool) -> (f64, f64, f64) {
    let mut rest = value;
    let (mut p2, mut p1, mut p) = (0.0, 1.0, 0.0);
    let (mut q2, mut q1, mut q) = (1.0, 0.0, 0.0);
    while q1 < limit {
        let whole = rest.floor();
        p = whole * p1 + p2;
        q = whole * q1 + q2;
        if rest - whole < 0.00000005 {
            break;
        }
        rest = 1.0 / (rest - whole);
        (p2, p1) = (p1, p);
        (q2, q1) = (q1, q);
    }
    if q > limit {
        if q1 > limit {
            (p, q) = (p2, q2);
        } else {
            (p, q) = (p1, q1);
        }
    }
    if !mixed {
        return (0.0, p, q);
    }
    let whole = (p / q).floor();
    (whole, p - whole * q, q)
}

fn write_exponential(format: &str, value: f64) -> Option<String> {
    let point = format.find('.').map_or(-1, |at| at as isize);
    let places = format.find('E')? as isize - point - 1;
    let mut text = if ENGINEERING.is_match(format) {
        if value == 0.0 {
            return Some("0.0E+0".into());
        }
        if value < 0.0 {
            return Some(format!("-{}", write_exponential(format, -value)?));
        }
        engineering(point, places, value)?
    } else {
        to_exponential(
            value,
            usize::try_from(places)
                .ok()
                .filter(|places| *places <= 100)?,
        )
    };
    let short_exponent = text.len() >= 3 && {
        let tail = &text.as_bytes()[text.len() - 3..];
        tail[0] == b'e' && matches!(tail[1], b'+' | b'-') && tail[2].is_ascii_digit()
    };
    if format.ends_with("E+00") && short_exponent {
        text.insert(text.len() - 1, '0');
    }
    if format.contains("E-") {
        text = text.replacen("e+", "e", 1);
    }
    Some(text.replacen('e', "E", 1))
}

/// `##0.0E+0`：指数取整数位数的倍数
fn engineering(period: isize, places: isize, value: f64) -> Option<String> {
    let exponent = log10_floor(value);
    let mut shift = exponent % period as f64;
    if shift < 0.0 {
        shift += period as f64;
    }
    let digits = places + 1 + (period + shift as isize) % period;
    let text = to_precision(
        value / 10f64.powi(shift as i32),
        usize::try_from(digits).ok()?,
    );
    // 只处理整数部分有数字的普通情形
    if text.contains('e') || text.starts_with("0.") {
        return None;
    }
    let (whole, decimals) = text.split_once('.')?;
    let shift = shift as usize;
    let moved = decimals.get(..shift)?;
    Some(format!(
        "{whole}{moved}.{}E{:+}",
        &decimals[shift..],
        exponent - shift as f64
    ))
}
