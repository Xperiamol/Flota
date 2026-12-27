use super::text::{escape_inline, escape_line, js_trim, markdown_table, mime_of_name, ImageBudget};
use super::xml::{XmlDoc, XmlNode, ZipView};
use super::ConvertedDocument;

fn parse_js_count(raw: Option<&str>, default: usize, cap: usize) -> usize {
    let Some(s) = raw.filter(|s| !s.is_empty()) else {
        return default;
    };
    let trimmed = js_trim(s);
    if trimmed.is_empty() {
        return 0;
    }
    match trimmed.parse::<f64>() {
        Ok(v) if v.is_finite() && v >= 0.0 => (v as usize).min(cap),
        _ => 0,
    }
}

fn odf_inline(doc: &XmlDoc, id: usize, out: &mut String) {
    for &child in doc.children(id) {
        match &doc.nodes[child] {
            XmlNode::Text(text) => out.push_str(text),
            XmlNode::Element { local_name, .. } => match local_name.as_str() {
                "s" => {
                    let count = parse_js_count(doc.attr(child, "c"), 1, 1024);
                    for _ in 0..count {
                        out.push(' ');
                    }
                }
                "tab" => out.push_str("    "),
                "line-break" => out.push('\n'),
                "note" | "annotation" => {}
                _ => odf_inline(doc, child, out),
            },
        }
    }
}

fn odf_inline_string(doc: &XmlDoc, id: usize) -> String {
    let mut out = String::new();
    odf_inline(doc, id, &mut out);
    out
}

fn odf_blocks(
    doc: &XmlDoc,
    node: usize,
    zip: &mut ZipView<'_>,
    budget: &mut ImageBudget,
    depth: usize,
) -> Vec<String> {
    let mut blocks = Vec::new();
    for child in doc.element_children(node) {
        match doc.local_name(child) {
            "h" => {
                let outline = parse_js_count(doc.attr(child, "outline-level"), 1, 6);
                let hashes = (outline + 1).min(6);
                let text = odf_inline_string(doc, child);
                blocks.push(format!(
                    "{} {}",
                    "#".repeat(hashes),
                    escape_inline(js_trim(&text))
                ));
            }
            "p" => {
                let mut images = Vec::new();
                for image in doc.descendants(child, "image") {
                    if let Some(href) = doc.attr(image, "href").filter(|s| !s.is_empty()) {
                        if let Some(data) = zip.read(href) {
                            if let Some(src) = budget.data_url(&data, mime_of_name(href)) {
                                images.push(format!("![]({src})"));
                            }
                        }
                    }
                }
                let raw = odf_inline_string(doc, child);
                let trimmed = js_trim(&raw);
                if !trimmed.is_empty() {
                    blocks.push(escape_line(trimmed));
                }
                blocks.extend(images);
            }
            "list" => {
                let indent = "  ".repeat(depth);
                let items: Vec<String> = doc
                    .element_children(child)
                    .filter(|&item| doc.local_name(item) == "list-item")
                    .map(|item| {
                        let item_blocks = odf_blocks(doc, item, zip, budget, depth + 1);
                        let first = item_blocks.first().map(String::as_str).unwrap_or("");
                        let mut parts = Vec::with_capacity(item_blocks.len().max(1));
                        parts.push(format!("{indent}- {first}"));
                        if item_blocks.len() > 1 {
                            parts.extend(item_blocks.into_iter().skip(1));
                        }
                        parts.join("\n")
                    })
                    .collect();
                blocks.push(items.join("\n"));
            }
            "table" => {
                let rows: Vec<Vec<String>> = doc
                    .descendants(child, "table-row")
                    .into_iter()
                    .map(|row| {
                        doc.descendants(row, "table-cell")
                            .into_iter()
                            .map(|cell| {
                                doc.descendants(cell, "p")
                                    .into_iter()
                                    .map(|p| odf_inline_string(doc, p))
                                    .collect::<Vec<_>>()
                                    .join("\n")
                            })
                            .collect()
                    })
                    .collect();
                blocks.push(markdown_table(&rows));
            }
            "page" => {
                let title = doc
                    .attr(child, "name")
                    .filter(|s| !s.is_empty())
                    .unwrap_or("幻灯片");
                blocks.push(format!("## {}", escape_inline(title)));
                blocks.extend(odf_blocks(doc, child, zip, budget, depth));
            }
            "section" | "frame" | "text-box" | "custom-shape" | "g" | "presentation" | "text"
            | "body" => {
                blocks.extend(odf_blocks(doc, child, zip, budget, depth));
            }
            _ => {}
        }
    }
    blocks
}

pub fn odf_to_markdown(bytes: &[u8]) -> Result<ConvertedDocument, String> {
    let mut zip = ZipView::open(bytes).map_err(|_| "不是有效的 OpenDocument 文件".to_owned())?;
    let content = zip
        .text("content.xml")
        .ok_or_else(|| "不是有效的 OpenDocument 文件".to_owned())?;
    let doc = XmlDoc::parse(&content).map_err(|_| "不是有效的 OpenDocument 文件".to_owned())?;
    let Some(body) = doc.first_descendant(doc.root, "body") else {
        return Err("文档里没有内容".to_owned());
    };
    let mut budget = ImageBudget::default();
    let blocks: Vec<String> = odf_blocks(&doc, body, &mut zip, &mut budget, 0)
        .into_iter()
        .filter(|b| !b.is_empty())
        .collect();
    if blocks.is_empty() {
        return Err("文档里没有内容".to_owned());
    }
    Ok(ConvertedDocument {
        markdown: blocks.join("\n\n"),
        skipped_images: budget.skipped,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;
    use zip::ZipWriter;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buf = Vec::new();
        {
            let mut writer = ZipWriter::new(std::io::Cursor::new(&mut buf));
            let opts = SimpleFileOptions::default();
            for (name, data) in entries {
                writer.start_file(*name, opts).unwrap();
                writer.write_all(data).unwrap();
            }
            writer.finish().unwrap();
        }
        buf
    }

    #[test]
    fn corrupt_odf_returns_error_without_panic() {
        assert!(odf_to_markdown(b"").is_err());
        assert!(odf_to_markdown(b"garbage").is_err());
        let empty = make_zip(&[("mimetype", b"application/vnd.oasis.opendocument.text")]);
        assert_eq!(
            odf_to_markdown(&empty).unwrap_err(),
            "不是有效的 OpenDocument 文件"
        );
    }

    #[test]
    fn converts_headings_spaces_lists_tables() {
        let xml = r#"<?xml version="1.0"?><office:document-content xmlns:office="o" xmlns:text="t"><office:body><office:text><text:h text:outline-level="1">总结</text:h><text:p>两个<text:s text:c="2"/>空格</text:p><text:list><text:list-item><text:p>事项</text:p></text:list-item></text:list></office:text></office:body></office:document-content>"#.as_bytes();
        let data = make_zip(&[
            ("mimetype", b"application/vnd.oasis.opendocument.text"),
            ("content.xml", xml),
        ]);
        let res = odf_to_markdown(&data).unwrap();
        assert_eq!(res.markdown, "## 总结\n\n两个  空格\n\n- 事项");
    }
}
