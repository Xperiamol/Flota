use super::format::{builtin, format, general, Value};
use super::tags::{unescape, Tag, Tags};
use super::{read_part, Cell, Range, Rows, Sheet, Stop, READ_ROWS};
use crate::documents::text::js_trim;
use crate::documents::xml::{posix_basename, posix_dirname, posix_join, ZipView};
use regex::Regex;
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;
use std::sync::LazyLock;

const WORKBOOK_TYPES: [&str; 4] = [
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
    "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
    "application/vnd.ms-excel.addin.macroEnabled.main+xml",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml",
];
const STRINGS_TYPE: &str =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml";
const STYLES_TYPE: &str = "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml";
const CONTENT_TYPES_NS: &str = "\"http://schemas.openxmlformats.org/package/2006/content-types\"";
/// SheetJS 只留到 392 号格式，更大的编号会往空位里挪；自定义格式多到可能挤满时不处理
const MAX_CUSTOM_FORMATS: usize = 300;

pub fn read(zip: &mut ZipView) -> Result<Vec<Sheet>, Stop> {
    if zip.contains("objectdata.xml") || zip.contains("Index/Document.iwa") {
        return Err(Stop::Unsupported);
    }
    let types = read_part(zip, "[Content_Types].xml")?;
    if !types.contains(CONTENT_TYPES_NS) {
        return Err(Stop::Unsupported);
    }
    let workbook_path = find_part(&types, &WORKBOOK_TYPES)?.ok_or(Stop::Unsupported)?;
    let strings = match find_part(&types, &[STRINGS_TYPE])? {
        Some(path) => parse_strings(&read_part(zip, path)?)?,
        None => Vec::new(),
    };
    let styles = match find_part(&types, &[STYLES_TYPE])? {
        Some(path) => parse_styles(&read_part(zip, path)?)?,
        None => Vec::new(),
    };
    let workbook = read_part(zip, workbook_path)?;
    let folder = posix_dirname(workbook_path);
    let relations = read_part(zip, &relations_path(workbook_path))?;
    let relations = parse_relations(&relations)?;

    let mut date1904 = false;
    let mut entries = Vec::new();
    let mut tags = Tags::new(&workbook);
    while let Some(tag) = tags.next()? {
        match tag.name() {
            // extLst 里还有同名的 x15:workbookPr，不带这个属性
            "workbookPr" if !tag.closing && tag.attr("date1904").is_some() => {
                date1904 = matches!(tag.attr("date1904"), Some("1" | "true"))
            }
            "sheet" if !tag.closing => entries.push(tag),
            _ => {}
        }
    }
    let book = Book {
        strings,
        styles,
        date1904,
    };
    entries
        .into_iter()
        .map(|entry| {
            let name = unescape(entry.attr("name").ok_or(Stop::Unsupported)?)?.into_owned();
            let relation = entry
                .attr("id")
                .and_then(|id| relations.get(id))
                .ok_or(Stop::Unsupported)?;
            // 图表页、宏表和对话框页的内容不在单元格里
            if !relation.kind.ends_with("/worksheet") || relation.target.ends_with(".bin") {
                return Err(Stop::Unsupported);
            }
            let path = match relation.target.strip_prefix('/') {
                Some(path) => path.to_owned(),
                None => posix_join(folder, relation.target),
            };
            let hidden = matches!(entry.attr("state"), Some("hidden" | "veryHidden"));
            let (range, rows) = book.read_sheet(&read_part(zip, &path)?)?;
            if zip.contains(&relations_path(&path)) {
                check_comments(zip, &path, range)?;
            }
            Ok(Sheet {
                name,
                hidden,
                range,
                rows,
            })
        })
        .collect()
}

fn find_part<'a>(types: &'a str, wanted: &[&str]) -> Result<Option<&'a str>, Stop> {
    let mut tags = Tags::new(types);
    while let Some(tag) = tags.next()? {
        if tag.name() == "Override"
            && tag
                .attr("ContentType")
                .is_some_and(|kind| wanted.contains(&kind))
        {
            return Ok(tag
                .attr("PartName")
                .map(|path| path.strip_prefix('/').unwrap_or(path)));
        }
    }
    Ok(None)
}

fn relations_path(path: &str) -> String {
    posix_join(
        posix_dirname(path),
        &format!("_rels/{}.rels", posix_basename(path)),
    )
}

struct Relation<'a> {
    kind: &'a str,
    target: &'a str,
}

fn parse_relations(xml: &str) -> Result<HashMap<&str, Relation<'_>>, Stop> {
    let mut relations = HashMap::new();
    let mut tags = Tags::new(xml);
    while let Some(tag) = tags.next()? {
        if tag.full_name != "Relationship" || tag.closing {
            continue;
        }
        let (Some(id), Some(kind), Some(target)) =
            (tag.attr("Id"), tag.attr("Type"), tag.attr("Target"))
        else {
            return Err(Stop::Unsupported);
        };
        relations.insert(id, Relation { kind, target });
    }
    Ok(relations)
}

/// 批注落在表格范围外时，SheetJS 会把范围撑大
fn check_comments(zip: &mut ZipView, sheet_path: &str, range: Option<Range>) -> Result<(), Stop> {
    let relations = read_part(zip, &relations_path(sheet_path))?;
    for relation in parse_relations(&relations)?.values() {
        if !(relation.kind.ends_with("/comments") || relation.kind.ends_with("/threadedComment")) {
            continue;
        }
        let path = match relation.target.strip_prefix('/') {
            Some(path) => path.to_owned(),
            None => posix_join(posix_dirname(sheet_path), relation.target),
        };
        let comments = read_part(zip, &path)?;
        let mut tags = Tags::new(&comments);
        while let Some(tag) = tags.next()? {
            if tag.closing || !matches!(tag.name(), "comment" | "threadedComment") {
                continue;
            }
            let (column, row) = tag
                .attr("ref")
                .and_then(parse_reference)
                .ok_or(Stop::Unsupported)?;
            let inside = range.is_some_and(|range| {
                (range.top..=range.bottom).contains(&row)
                    && (range.left..=range.right).contains(&column)
            });
            if !inside {
                return Err(Stop::Unsupported);
            }
        }
    }
    Ok(())
}

fn parse_strings(xml: &str) -> Result<Vec<Rc<str>>, Stop> {
    let mut strings = Vec::new();
    let mut tags = Tags::new(xml);
    while let Some(tag) = tags.next()? {
        if tag.name() == "si" {
            if !tag.opens("si") {
                return Err(Stop::Unsupported);
            }
            strings.push(rich_text(js_trim(tags.inner(&tag)?))?);
        }
    }
    // SheetJS 把最后一个 </si> 后面也算成一条空文字
    strings.push("".into());
    Ok(strings)
}

/// 纯文本或分段的富文本；注音（rPh）不算内容
fn rich_text(xml: &str) -> Result<Rc<str>, Stop> {
    if xml.is_empty() {
        return Ok("".into());
    }
    let mut tags = Tags::new(xml);
    let first = tags
        .next()?
        .filter(|tag| !tag.closing)
        .ok_or(Stop::Unsupported)?;
    if first.name() == "t" {
        if first.empty {
            return if first.end == xml.len() {
                Ok("".into())
            } else {
                Err(Stop::Unsupported)
            };
        }
        return Ok(normalize(tags.inner(&first)?)?.into());
    }
    let mut tags = Tags::new(xml);
    let mut text = String::new();
    let mut runs = false;
    while let Some(tag) = tags.next()? {
        if tag.opens("rPh") {
            tags.inner(&tag)?;
        } else if tag.opens("t") {
            text.push_str(tags.inner(&tag)?);
        } else if tag.opens("r") {
            runs = true;
        }
    }
    if !runs {
        return Err(Stop::Unsupported);
    }
    Ok(normalize(&text)?.into())
}

fn normalize(text: &str) -> Result<String, Stop> {
    Ok(unescape(text)?.replace("\r\n", "\n"))
}

/// 单元格样式编号 → 数字格式
fn parse_styles(xml: &str) -> Result<Vec<Rc<str>>, Stop> {
    let mut custom: HashMap<u32, Rc<str>> = HashMap::new();
    let mut styles = Vec::new();
    let mut section = "";
    let mut seen = Vec::new();
    let mut tags = Tags::new(xml);
    while let Some(tag) = tags.next()? {
        let name = tag.name();
        if matches!(name, "numFmts" | "cellXfs") && !tag.empty {
            if !tag.closing && seen.contains(&name) {
                return Err(Stop::Unsupported);
            }
            seen.push(name);
            section = if tag.closing { "" } else { name };
        } else if section == "numFmts" && name == "numFmt" && !tag.closing {
            let id = parse_id(tag.attr("numFmtId"))?;
            let code = unescape(tag.attr("formatCode").ok_or(Stop::Unsupported)?)?;
            // Google 表格会写出不合规范的 d.m
            let code = if code == "d.m" { "d\\.m" } else { &code };
            custom.insert(id, code.into());
        } else if section == "cellXfs" && name == "xf" && !tag.closing {
            styles.push(match tag.attr("numFmtId") {
                Some(id) => parse_id(Some(id))?,
                None => 0,
            });
        }
    }
    if custom.len() > MAX_CUSTOM_FORMATS {
        return Err(Stop::Unsupported);
    }
    Ok(styles
        .into_iter()
        .map(|id| match custom.get(&id) {
            Some(code) if id > 0 => code.clone(),
            _ => builtin(id).into(),
        })
        .collect())
}

fn parse_id(text: Option<&str>) -> Result<u32, Stop> {
    digits(text.ok_or(Stop::Unsupported)?)
}

fn digits(text: &str) -> Result<u32, Stop> {
    if text.is_empty() || !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(Stop::Unsupported);
    }
    text.parse().map_err(|_| Stop::Unsupported)
}

/// `B3` →（1, 2）
fn parse_reference(text: &str) -> Option<(u32, u32)> {
    let letters = text.bytes().take_while(u8::is_ascii_uppercase).count();
    if !(1..=3).contains(&letters) {
        return None;
    }
    let column = text[..letters].bytes().fold(0, |column, letter| {
        column * 26 + u32::from(letter - b'A' + 1)
    });
    let row = digits(&text[letters..])
        .ok()
        .filter(|row| (1..=1_048_576).contains(row))?;
    Some((column - 1, row - 1))
}

struct Book {
    strings: Vec<Rc<str>>,
    styles: Vec<Rc<str>>,
    date1904: bool,
}

impl Book {
    fn read_sheet(&self, xml: &str) -> Result<(Option<Range>, Vec<Rows>), Stop> {
        if xml.contains("<![CDATA[") {
            return Err(Stop::Unsupported);
        }
        let mut tags = Tags::new(xml);
        let mut declared = None;
        loop {
            let Some(tag) = tags.next()? else {
                return Ok((None, Vec::new()));
            };
            if tag.name() == "dimension" && !tag.closing && declared.is_none() {
                declared = declared_range(xml, tag.start)?;
            }
            if tag.opens("sheetData") {
                break;
            }
        }
        let mut rows: BTreeMap<u32, Vec<Cell>> = BTreeMap::new();
        let mut used = Range::EMPTY;
        let mut row = 0;
        let mut column = 0;
        let mut skipped = true;
        let mut array_formula = false;
        while let Some(tag) = tags.next()? {
            match tag.name() {
                "sheetData" => break,
                // 自闭合的空行不影响后面没写行号的行
                "row" if tag.empty || tag.closing => skipped = true,
                "row" => {
                    row = match tag.attr("r") {
                        Some(number) => digits(number)?,
                        None => row + 1,
                    };
                    if row == 0 {
                        return Err(Stop::Unsupported);
                    }
                    column = 0;
                    skipped = row > READ_ROWS;
                    if !skipped {
                        used.add_row(row - 1);
                    }
                }
                _ if skipped => {}
                "c" if !tag.closing => {
                    if let Some(reference) = tag.attr("r") {
                        let (at, cell_row) = parse_reference(reference).ok_or(Stop::Unsupported)?;
                        if cell_row != row - 1 {
                            return Err(Stop::Unsupported);
                        }
                        column = at;
                    }
                    if let Some(text) =
                        self.read_cell(&tag, &mut tags, &mut array_formula, &mut used, column)?
                    {
                        insert(
                            rows.entry(row - 1).or_default(),
                            Cell {
                                column,
                                repeat: 1,
                                text,
                            },
                        );
                    }
                    column += 1;
                }
                _ => return Err(Stop::Unsupported),
            }
        }
        let rows = rows
            .into_iter()
            .map(|(start, cells)| Rows {
                start,
                count: 1,
                cells,
            })
            .collect();
        Ok((clip(declared.unwrap_or(used), used), rows))
    }

    /// 显示文字；没有内容或是错误值时返回 None
    fn read_cell(
        &self,
        cell: &Tag,
        tags: &mut Tags,
        array_formula: &mut bool,
        used: &mut Range,
        column: u32,
    ) -> Result<Option<Rc<str>>, Stop> {
        let kind = cell.attr("t");
        let mut value = None;
        let mut inline = None;
        let mut formula = None;
        let mut open = !cell.empty;
        while open {
            let tag = tags.next()?.ok_or(Stop::Unsupported)?;
            if tag.closes("c") {
                open = false;
                continue;
            }
            if !matches!(tag.name(), "v" | "f" | "is") || tag.closing {
                return Err(Stop::Unsupported);
            }
            let inner = if tag.empty { "" } else { tags.inner(&tag)? };
            match tag.name() {
                "f" => {
                    *array_formula |= tag.attr("t") == Some("array");
                    // 共享公式、数组公式要展开后才知道这一格有没有公式
                    formula = Some(!inner.is_empty() && tag.attr("t").is_none());
                }
                "v" if !inner.is_empty() => value = value.or(Some(inner)),
                "is" => inline = Some(inner),
                _ => {}
            }
        }
        if kind.is_none() && value.is_none() {
            match formula {
                // 没有缓存值的公式显示为空，但算在用到的范围里
                Some(true) => {
                    used.add_column(column);
                    return Ok(None);
                }
                Some(false) => return Err(Stop::Unsupported),
                None if *array_formula => return Err(Stop::Unsupported),
                None => return Ok(None),
            }
        }
        used.add_column(column);
        let style = match cell.attr("s") {
            Some(style) => self
                .styles
                .get(digits(style)? as usize)
                .map(|style| &**style),
            None => None,
        };
        let text: Rc<str> = match (kind.unwrap_or("n"), value) {
            ("n" | "s", None) | ("e", _) => return Ok(None),
            ("n", Some(value)) => return self.show(Value::Number(number(value)?), style).map(Some),
            ("s", Some(value)) => self
                .strings
                .get(digits(value)? as usize)
                .ok_or(Stop::Unsupported)?
                .clone(),
            ("str", value) => double_unescape(value.unwrap_or_default())?.into(),
            ("inlineStr", _) => rich_text(inline.unwrap_or_default())?,
            ("b", value) => {
                let yes = matches!(
                    value.map(unescape).transpose()?.as_deref(),
                    Some("1" | "true")
                );
                if yes {
                    "TRUE".into()
                } else {
                    "FALSE".into()
                }
            }
            _ => return Err(Stop::Unsupported),
        };
        // 除了文字格式，数字格式不改变文字
        if style.is_none_or(|style| !style.contains('@')) || text.is_empty() {
            return Ok(Some(text));
        }
        self.show(Value::Text(&text), style).map(Some)
    }

    fn show(&self, value: Value, style: Option<&str>) -> Result<Rc<str>, Stop> {
        match style {
            Some(style) => format(style, value, self.date1904)
                .ok_or(Stop::Unsupported)
                .map(Into::into),
            None => Ok(general(value).into()),
        }
    }
}

/// 同一格写了两次时以后面为准
fn insert(cells: &mut Vec<Cell>, cell: Cell) {
    match cells.binary_search_by_key(&cell.column, |cell| cell.column) {
        Ok(at) => cells[at] = cell,
        Err(at) => cells.insert(at, cell),
    }
}

fn number(text: &str) -> Result<f64, Stop> {
    let plain = text
        .bytes()
        .all(|byte| matches!(byte, b'0'..=b'9' | b'+' | b'-' | b'.' | b'e' | b'E'));
    text.parse()
        .ok()
        .filter(|value: &f64| plain && value.is_finite())
        .ok_or(Stop::Unsupported)
}

/// 公式的文字结果，SheetJS 会解两次转义。第一次在字节串上做，解出非 ASCII 字符会变乱码
fn double_unescape(text: &str) -> Result<String, Stop> {
    let once = unescape(text)?;
    if once.len() != text.len()
        && once
            .chars()
            .filter(|c| !c.is_ascii())
            .ne(text.chars().filter(|c| !c.is_ascii()))
    {
        return Err(Stop::Unsupported);
    }
    normalize(&once)
}

/// 文件自己写的范围，优先于实际用到的范围
fn declared_range(xml: &str, start: usize) -> Result<Option<Range>, Stop> {
    static REFERENCE: LazyLock<regex::bytes::Regex> =
        LazyLock::new(|| regex::bytes::Regex::new(r#"(?-u)"(\w*:\w*)""#).unwrap());
    static CELLS: LazyLock<Regex> =
        LazyLock::new(|| Regex::new("^([A-Z]+[0-9]+):([A-Z]+[0-9]+)$").unwrap());
    // SheetJS 只看标签开头的 50 个字节
    let bytes = xml.as_bytes();
    let window = &bytes[start..(start + 50).min(bytes.len())];
    let Some(found) = REFERENCE.captures(window) else {
        return Ok(None);
    };
    let text = std::str::from_utf8(&found[1]).map_err(|_| Stop::Unsupported)?;
    let found = CELLS.captures(text).ok_or(Stop::Unsupported)?;
    let corner = |index: usize| parse_reference(found.get(index)?.as_str());
    let ((left, top), (right, bottom)) = corner(1).zip(corner(2)).ok_or(Stop::Unsupported)?;
    Ok(Some(Range {
        top,
        left,
        bottom,
        right,
    })
    .filter(Range::exists))
}

fn clip(mut range: Range, used: Range) -> Option<Range> {
    if !range.exists() {
        return None;
    }
    if range.bottom >= READ_ROWS {
        range.bottom = (READ_ROWS - 1).min(used.bottom);
        range.top = range.top.min(range.bottom);
        range.right = range.right.min(used.right);
        range.left = range.left.min(range.right);
    }
    Some(range)
}
