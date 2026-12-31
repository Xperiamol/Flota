//! 表格文件（xlsx / xlsm / ods）→ Markdown，结果与 SheetJS 逐字一致。
//! 遇到没有对照过的写法一律返回 Unsupported，由 JS 端交给 SheetJS（.xls 等旧格式本来就要用它）。
mod format;
mod number;
mod ods;
mod tags;
mod xlsx;

use super::text::{escape_inline, markdown_table};
use super::xml::ZipView;
use std::collections::HashSet;
use std::rc::Rc;

const MAX_ROWS: usize = 5000;
const MAX_CELLS: usize = 200_000;
/// 多读一行，才知道有没有被截断
const READ_ROWS: u32 = MAX_ROWS as u32 + 1;

pub enum Stop {
    Unsupported,
    Failed(String),
}

#[derive(Clone, Copy)]
struct Range {
    top: u32,
    left: u32,
    bottom: u32,
    right: u32,
}

impl Range {
    /// 还没有任何单元格
    const EMPTY: Self = Self {
        top: u32::MAX,
        left: u32::MAX,
        bottom: 0,
        right: 0,
    };

    fn exists(&self) -> bool {
        self.top <= self.bottom && self.left <= self.right
    }

    fn add_row(&mut self, row: u32) {
        self.top = self.top.min(row);
        self.bottom = self.bottom.max(row);
    }

    fn add_column(&mut self, column: u32) {
        self.left = self.left.min(column);
        self.right = self.right.max(column);
    }
}

/// 有内容的单元格（文字可以为空）；错误值显示为空，不算内容
struct Cell {
    column: u32,
    /// 向右重复的列数
    repeat: u32,
    text: Rc<str>,
}

/// 内容相同的连续行
struct Rows {
    start: u32,
    count: u32,
    cells: Vec<Cell>,
}

struct Sheet {
    name: String,
    hidden: bool,
    /// None 表示空表
    range: Option<Range>,
    rows: Vec<Rows>,
}

/// None 表示交给 SheetJS
pub fn spreadsheet_to_markdown(bytes: &[u8]) -> Result<Option<String>, String> {
    let read = || {
        let mut zip = ZipView::open(bytes).map_err(|_| Stop::Unsupported)?;
        let sheets = if zip.contains("META-INF/manifest.xml") {
            ods::read(&mut zip)?
        } else {
            xlsx::read(&mut zip)?
        };
        // SheetJS 按名字存放工作表，重名时会互相覆盖
        let names: HashSet<&str> = sheets.iter().map(|sheet| sheet.name.as_str()).collect();
        if names.len() != sheets.len() {
            return Err(Stop::Unsupported);
        }
        to_markdown(&sheets)
    };
    match read() {
        Ok(markdown) => Ok(Some(markdown)),
        Err(Stop::Unsupported) => Ok(None),
        Err(Stop::Failed(message)) => Err(message),
    }
}

/// 读压缩包里的一个文件；不是 UTF-8 的交回 SheetJS
fn read_part(zip: &mut ZipView, name: &str) -> Result<String, Stop> {
    let bytes = zip
        .load(name)
        .map_err(Stop::Failed)?
        .ok_or(Stop::Unsupported)?;
    String::from_utf8(bytes).map_err(|_| Stop::Unsupported)
}

fn to_markdown(sheets: &[Sheet]) -> Result<String, Stop> {
    let mut sections = Vec::new();
    let mut notes = Vec::new();
    let mut cells = 0;
    for sheet in sheets {
        if sheet.hidden {
            notes.push(format!("> 隐藏工作表「{}」未显示", sheet.name));
            continue;
        }
        let Some(range) = sheet.range else { continue };
        let visible = |rows: &Rows| {
            let from = rows.start.max(range.top);
            let to = (rows.start + rows.count).min(range.bottom + 1);
            let filled = rows
                .cells
                .iter()
                .any(|cell| cell.column <= range.right && cell.column + cell.repeat > range.left);
            if filled {
                to.saturating_sub(from) as usize
            } else {
                0
            }
        };
        let total: usize = sheet.rows.iter().map(visible).sum();
        if total == 0 {
            continue;
        }
        let width = (range.right - range.left + 1) as usize;
        let mut shown = total.min(MAX_ROWS);
        if cells + shown * width > MAX_CELLS {
            shown = shown.min((MAX_CELLS.saturating_sub(cells) / width).max(1));
        }
        cells += shown * width;
        let rows: Vec<Vec<String>> = sheet
            .rows
            .iter()
            .flat_map(|rows| std::iter::repeat_n(rows, visible(rows)))
            .take(shown)
            .map(|rows| lay_out(&rows.cells, range))
            .collect();
        let table = markdown_table(&rows);
        if table.is_empty() {
            continue;
        }
        let mut section = String::new();
        if sheets.len() > 1 {
            section = format!("## {}\n\n", escape_inline(&sheet.name));
        }
        section.push_str(&table);
        if shown < total {
            section.push_str(&format!("\n\n> 共 {total} 行，只显示前 {shown} 行"));
        }
        sections.push(section);
    }
    if sections.is_empty() {
        return Err(Stop::Failed("表格里没有内容".into()));
    }
    sections.extend(notes);
    Ok(sections.join("\n\n"))
}

fn lay_out(cells: &[Cell], range: Range) -> Vec<String> {
    let mut row = Vec::new();
    for cell in cells {
        let from = cell.column.max(range.left);
        let to = (cell.column + cell.repeat).min(range.right + 1);
        for column in from..to {
            let at = (column - range.left) as usize;
            if row.len() <= at {
                row.resize(at + 1, String::new());
            }
            row[at] = cell.text.to_string();
        }
    }
    row
}
