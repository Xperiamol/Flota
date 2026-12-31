use super::tags::{unescape, Tag, Tags};
use super::{read_part, Cell, Range, Rows, Sheet, Stop, READ_ROWS};
use crate::documents::text::js_trim;
use crate::documents::xml::ZipView;
use regex::Regex;
use std::sync::LazyLock;

const ODS_TYPE: &str = "application/vnd.oasis.opendocument.spreadsheet";
/// SheetJS 认得的错误文字，显示为空
const ERRORS: [&str; 9] = [
    "#NULL!",
    "#DIV/0!",
    "#VALUE!",
    "#REF!",
    "#NAME?",
    "#NUM!",
    "#N/A",
    "#GETTING_DATA",
    "#WTF?",
];

pub fn read(zip: &mut ZipView) -> Result<Vec<Sheet>, Stop> {
    let manifest = read_part(zip, "META-INF/manifest.xml")?;
    let mut tags = Tags::new(&manifest);
    while let Some(tag) = tags.next()? {
        let wrong_type =
            tag.attr("full-path") == Some("/") && tag.attr("media-type") != Some(ODS_TYPE);
        if tag.name() == "encryption-data" || wrong_type {
            return Err(Stop::Unsupported);
        }
    }
    let content = read_part(zip, "content.xml")?;
    if content.starts_with('\u{feff}') {
        return Err(Stop::Unsupported);
    }
    let mut reader = Reader {
        content: &content,
        ..Reader::default()
    };
    let mut tags = Tags::new(&content);
    while let Some(tag) = tags.next()? {
        reader.visit(&tag)?;
    }
    Ok(reader.sheets)
}

#[derive(Default)]
struct Reader<'a> {
    content: &'a str,
    sheets: Vec<Sheet>,
    /// 当前工作表的名字
    table: Option<&'a str>,
    range: Option<Range>,
    rows: Vec<Rows>,
    row: u32,
    row_repeat: u32,
    row_cells: Vec<Cell>,
    /// 下一格的列号
    column: u32,
    cell: Option<Tag<'a>>,
    text: Text,
    /// 批注开始前的单元格文字
    outer_text: Option<Text>,
}

#[derive(Default)]
struct Text {
    text: String,
    /// 最近一个段落的开头；None 表示单元格里没有段落
    paragraph: Option<usize>,
}

fn count(tag: &Tag, name: &str) -> Result<u32, Stop> {
    match tag.attr(name) {
        None => Ok(1),
        Some(text) => text
            .parse()
            .ok()
            .filter(|count| (1..=1_048_576).contains(count))
            .ok_or(Stop::Unsupported),
    }
}

impl<'a> Reader<'a> {
    fn visit(&mut self, tag: &Tag<'a>) -> Result<(), Stop> {
        match tag.name() {
            "table" if tag.empty => {}
            "table" if tag.closing => self.finish_table()?,
            "table" => {
                if self.table.is_some() {
                    return Err(Stop::Unsupported);
                }
                self.table = Some(tag.attr("name").ok_or(Stop::Unsupported)?);
                self.range = Some(Range::EMPTY);
                self.row = 0;
                self.column = 0;
            }
            "table-row" if tag.closing => {
                let cells = std::mem::take(&mut self.row_cells);
                if !cells.is_empty() {
                    self.rows.push(Rows {
                        start: self.row,
                        count: self.row_repeat,
                        cells,
                    });
                }
                self.row = self
                    .row
                    .checked_add(self.row_repeat)
                    .ok_or(Stop::Unsupported)?;
                self.row_repeat = 1;
            }
            "table-row" => {
                // 自闭合的行在 SheetJS 里不占行号
                self.row_repeat = count(tag, "number-rows-repeated")?;
                self.column = 0;
            }
            "covered-table-cell" => {
                if !tag.closing {
                    self.cell = Some(*tag);
                    self.advance(count(tag, "number-columns-repeated")?)?;
                }
                self.text = Text::default();
            }
            "table-cell" if tag.empty => {
                self.cell = Some(*tag);
                let column = self.column;
                self.advance(count(tag, "number-columns-repeated")?)?;
                if value_type(tag) == Some("string") {
                    let text = unescape(tag.attr("string-value").unwrap_or_default())?;
                    self.push(column, 1, &text);
                }
            }
            "table-cell" if tag.closing => self.finish_cell()?,
            "table-cell" => {
                self.cell = Some(*tag);
                self.text = Text::default();
                if let Some(range) = &mut self.range {
                    range.add_column(self.column);
                    range.add_row(self.row);
                    range.bottom = range
                        .bottom
                        .max(self.row.saturating_add(self.row_repeat - 1));
                }
                if let Some(text) = tag
                    .attr("string-value")
                    .filter(|_| is_text(value_type(tag)))
                {
                    self.text.text = unescape(text)?.into_owned();
                }
            }
            "p" => self.visit_paragraph(tag)?,
            "annotation" if tag.closing => {
                self.text = self.outer_text.take().ok_or(Stop::Unsupported)?;
            }
            "annotation" if !tag.empty => self.outer_text = Some(std::mem::take(&mut self.text)),
            "meta"
            | "settings"
            | "config-item-set"
            | "config-item-map-indexed"
            | "config-item-map-entry"
            | "config-item-map-named"
            | "shapes"
            | "frame"
            | "text-box"
            | "image"
            | "data-pilot-tables"
            | "list-style"
            | "form"
            | "dde-links"
            | "event-listeners"
            | "chart" => self.text = Text::default(),
            name if name.contains('_') || !name.is_ascii() => return Err(Stop::Unsupported),
            _ => {}
        }
        Ok(())
    }

    fn advance(&mut self, columns: u32) -> Result<(), Stop> {
        self.column = self.column.checked_add(columns).ok_or(Stop::Unsupported)?;
        Ok(())
    }

    fn push(&mut self, column: u32, repeat: u32, text: &str) {
        if self.row < READ_ROWS {
            self.row_cells.push(Cell {
                column,
                repeat,
                text: text.into(),
            });
        }
    }

    fn visit_paragraph(&mut self, tag: &Tag<'a>) -> Result<(), Stop> {
        // 单元格自带 string-value 时不看段落
        let fixed = self.cell.is_some_and(|cell| {
            cell.attr("string-value")
                .is_some_and(|text| !text.is_empty())
        });
        if tag.closing && !fixed {
            let start = self.text.paragraph.ok_or(Stop::Unsupported)?;
            let paragraph = paragraph_text(&self.content[start..tag.start])?;
            if !self.text.text.is_empty() {
                self.text.text.push('\n');
            }
            self.text.text.push_str(&paragraph);
        } else if tag.empty {
            self.text.text.push('\n');
        } else {
            self.text.paragraph = Some(tag.end);
        }
        Ok(())
    }

    fn finish_cell(&mut self) -> Result<(), Stop> {
        let cell = self.cell.ok_or(Stop::Unsupported)?;
        let repeat = count(&cell, "number-columns-repeated")?;
        let column = self.column;
        self.advance(repeat)?;
        let Text { text, paragraph } = std::mem::take(&mut self.text);
        let error = cell
            .attrs()
            .any(|pair| pair == ("calcext:value-type", "error"))
            && ERRORS.contains(&&*text);
        let kind = value_type(&cell);
        // 没有段落的文字格是空格子；错误值显示为空
        if error || is_text(kind) && paragraph.is_none() {
            return Ok(());
        }
        let known = match kind {
            _ if is_text(kind) => true,
            // 没有现成的显示文字时要按样式格式化
            _ if text.is_empty() => false,
            Some("boolean" | "float" | "percentage" | "currency") => true,
            Some("date") => cell.attr("date-value").is_some(),
            Some("time") => cell.attr("time-value").is_some_and(is_duration),
            _ => false,
        };
        if !known {
            return Err(Stop::Unsupported);
        }
        self.push(column, repeat, &text);
        Ok(())
    }

    fn finish_table(&mut self) -> Result<(), Stop> {
        let name = self.table.take().ok_or(Stop::Unsupported)?;
        let mut range = self.range.take().filter(Range::exists).unwrap_or(Range {
            top: 0,
            left: 0,
            bottom: 0,
            right: 0,
        });
        range.bottom = range.bottom.min(READ_ROWS - 1);
        self.sheets.push(Sheet {
            name: name.to_owned(),
            hidden: false,
            range: Some(range).filter(Range::exists),
            rows: std::mem::take(&mut self.rows),
        });
        Ok(())
    }
}

/// 先认 office: 的类型；calcext: 是 LibreOffice 的扩展，只在没有前者时才用
fn value_type<'a>(tag: &Tag<'a>) -> Option<&'a str> {
    let types = || {
        tag.attrs()
            .filter(|(name, _)| name.ends_with(":value-type"))
    };
    types()
        .find(|(name, _)| *name == "office:value-type")
        .or_else(|| types().next())
        .map(|(_, kind)| kind)
}

fn is_text(kind: Option<&str>) -> bool {
    matches!(kind, None | Some("" | "string" | "text"))
}

fn is_duration(text: &str) -> bool {
    static DURATION: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^P([0-9.]+D)?T([0-9.]+H)?([0-9.]+M)?([0-9.]+S)?$").unwrap());
    DURATION.is_match(text)
}

fn paragraph_text(xml: &str) -> Result<String, Stop> {
    static SPACES: LazyLock<Regex> = LazyLock::new(|| Regex::new(" +").unwrap());
    static SPACE_TAG: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r#"<text:s(?: text:c="([0-9]+)")?/>"#).unwrap());
    static TAB_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new("<text:tab[^<>]*/>").unwrap());
    static ANY_TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new("<[^<>]*>").unwrap());
    let text = xml.replace(['\t', '\r', '\n'], " ");
    let text = js_trim(&text);
    if !text.contains(['<', '&', '_']) && !text.contains("  ") {
        return Ok(text.to_owned());
    }
    let text = SPACES.replace_all(text, " ");
    let mut too_long = false;
    let text = SPACE_TAG.replace_all(&text, |found: &regex::Captures| {
        let count = found
            .get(1)
            .map_or(Ok(1), |count| count.as_str().parse::<usize>());
        let count = count.ok().filter(|count| *count <= 1024);
        too_long |= count.is_none();
        " ".repeat(count.unwrap_or(0))
    });
    if too_long {
        return Err(Stop::Unsupported);
    }
    let text = TAB_TAG
        .replace_all(&text, "\t")
        .replace("<text:line-break/>", "\n");
    Ok(unescape(&ANY_TAG.replace_all(&text, ""))?.into_owned())
}
