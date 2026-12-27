use super::text::{
    escape_inline, escape_line, join_lines, js_trim, markdown_table, mime_of_name, ImageBudget,
};
use super::xml::{posix_basename, posix_dirname, posix_join, XmlDoc, ZipView};
use super::ConvertedDocument;

struct Rel {
    id: String,
    rel_type: String,
    path: String,
}

fn relationships(zip: &mut ZipView<'_>, part_path: &str) -> Vec<Rel> {
    let dir = posix_dirname(part_path);
    let base = posix_basename(part_path);
    let rels_path = posix_join(&posix_join(dir, "_rels"), &format!("{base}.rels"));
    let Some(xml) = zip.text(&rels_path) else {
        return Vec::new();
    };
    let Ok(doc) = XmlDoc::parse(&xml) else {
        return Vec::new();
    };
    let mut rels = Vec::new();
    for rel in doc.descendants(doc.root, "Relationship") {
        let Some(target) = doc.attr(rel, "Target").filter(|s| !s.is_empty()) else {
            continue;
        };
        if doc.attr(rel, "TargetMode") == Some("External") {
            continue;
        }
        let resolved_path = if let Some(stripped) = target.strip_prefix('/') {
            stripped.to_owned()
        } else {
            posix_join(dir, target)
        };
        let id = doc.attr(rel, "Id").unwrap_or("").to_owned();
        let rel_type = doc.attr(rel, "Type").unwrap_or("").to_owned();
        // 保持 Map 语义：相同 Id 后者覆盖前者，首次插入位置不变
        if let Some(existing) = rels.iter_mut().find(|r: &&mut Rel| r.id == id) {
            existing.rel_type = rel_type;
            existing.path = resolved_path;
        } else {
            rels.push(Rel {
                id,
                rel_type,
                path: resolved_path,
            });
        }
    }
    rels
}

fn find_rel<'a>(rels: &'a [Rel], id: &str) -> Option<&'a Rel> {
    rels.iter().find(|r| r.id == id)
}

fn paragraph_text(doc: &XmlDoc, paragraph: usize) -> String {
    let mut out = String::new();
    for t in doc.descendants(paragraph, "t") {
        out.push_str(&doc.text_content(t));
    }
    out
}

fn attr_non_empty<'a>(
    doc: &'a XmlDoc,
    id: usize,
    primary: &str,
    fallback: &str,
) -> Option<&'a str> {
    doc.attr(id, primary)
        .filter(|s| !s.is_empty())
        .or_else(|| doc.attr(id, fallback).filter(|s| !s.is_empty()))
}

struct ShapeResult {
    is_title: bool,
    texts: Vec<String>,
    lines: Vec<String>,
}

fn parse_lvl(raw: Option<&str>) -> usize {
    let Some(s) = raw.filter(|s| !s.is_empty()) else {
        return 0;
    };
    // 兼容 JS Number(lvl || 0)，并设安全上限防止畸形文档 OOM
    let trimmed = js_trim(s);
    if trimmed.is_empty() {
        return 0;
    }
    match trimmed.parse::<f64>() {
        Ok(v) if v.is_finite() && v >= 0.0 => (v as usize).min(64),
        _ => 0,
    }
}

fn pptx_shape(doc: &XmlDoc, shape: usize) -> ShapeResult {
    let placeholder = doc.first_descendant(shape, "ph");
    let ph_type = placeholder
        .and_then(|ph| doc.attr(ph, "type"))
        .unwrap_or("");
    let is_title = ph_type.to_ascii_lowercase().contains("title");
    let paragraphs = doc.descendants(shape, "p");

    let mut texts = Vec::new();
    let mut lines = Vec::new();
    for paragraph in paragraphs {
        let raw = paragraph_text(doc, paragraph);
        let text = js_trim(&raw);
        if text.is_empty() {
            continue;
        }
        texts.push(text.to_owned());
        let level = doc
            .first_descendant(paragraph, "pPr")
            .map(|ppr| parse_lvl(doc.attr(ppr, "lvl")))
            .unwrap_or(0);
        let bullet = !is_title && placeholder.is_some();
        let line = if bullet {
            format!("{}- {}", "  ".repeat(level), escape_line(text))
        } else {
            escape_line(text)
        };
        lines.push(line);
    }

    ShapeResult {
        is_title,
        texts,
        lines,
    }
}

fn visit_sp_tree(
    doc: &XmlDoc,
    node: usize,
    zip: &mut ZipView<'_>,
    slide_rels: &[Rel],
    budget: &mut ImageBudget,
    title: &mut String,
    blocks: &mut Vec<String>,
) {
    for child in doc.element_children(node) {
        match doc.local_name(child) {
            "grpSp" => visit_sp_tree(doc, child, zip, slide_rels, budget, title, blocks),
            "sp" => {
                let shape = pptx_shape(doc, child);
                if shape.is_title && title.is_empty() {
                    *title = shape.texts.join(" ");
                } else if !shape.lines.is_empty() {
                    blocks.push(join_lines(&shape.lines));
                }
            }
            "pic" => {
                if let Some(blip) = doc.first_descendant(child, "blip") {
                    if let Some(rel_id) = attr_non_empty(doc, blip, "r:embed", "embed") {
                        if let Some(target) = find_rel(slide_rels, rel_id) {
                            if let Some(data) = zip.read(&target.path) {
                                if let Some(src) =
                                    budget.data_url(&data, mime_of_name(&target.path))
                                {
                                    blocks.push(format!("![]({src})"));
                                }
                            }
                        }
                    }
                }
            }
            "graphicFrame" => {
                if let Some(table) = doc.first_descendant(child, "tbl") {
                    let rows: Vec<Vec<String>> = doc
                        .descendants(table, "tr")
                        .into_iter()
                        .map(|row| {
                            doc.descendants(row, "tc")
                                .into_iter()
                                .map(|cell| {
                                    doc.descendants(cell, "p")
                                        .into_iter()
                                        .map(|p| paragraph_text(doc, p))
                                        .collect::<Vec<_>>()
                                        .join("\n")
                                })
                                .collect()
                        })
                        .collect();
                    blocks.push(markdown_table(&rows));
                }
            }
            _ => {}
        }
    }
}

pub fn pptx_to_markdown(bytes: &[u8]) -> Result<ConvertedDocument, String> {
    let mut zip = ZipView::open(bytes).map_err(|_| "不是有效的 PowerPoint 文件".to_owned())?;
    let presentation = zip
        .text("ppt/presentation.xml")
        .ok_or_else(|| "不是有效的 PowerPoint 文件".to_owned())?;
    let pres_doc =
        XmlDoc::parse(&presentation).map_err(|_| "不是有效的 PowerPoint 文件".to_owned())?;
    let rels = relationships(&mut zip, "ppt/presentation.xml");

    let slide_paths: Vec<String> = pres_doc
        .descendants(pres_doc.root, "sldId")
        .into_iter()
        .filter_map(|node| {
            let id = attr_non_empty(&pres_doc, node, "r:id", "id")?;
            find_rel(&rels, id).map(|rel| rel.path.clone())
        })
        .collect();

    let mut budget = ImageBudget::default();
    let mut sections = Vec::with_capacity(slide_paths.len());

    for (index, slide_path) in slide_paths.iter().enumerate() {
        let Some(xml) = zip.text(slide_path) else {
            continue;
        };
        let Ok(slide_doc) = XmlDoc::parse(&xml) else {
            continue;
        };
        let slide_rels = relationships(&mut zip, slide_path);
        let mut title = String::new();
        let mut blocks = Vec::new();

        if let Some(tree) = slide_doc.first_descendant(slide_doc.root, "spTree") {
            visit_sp_tree(
                &slide_doc,
                tree,
                &mut zip,
                &slide_rels,
                &mut budget,
                &mut title,
                &mut blocks,
            );
        }

        if let Some(notes_rel) = slide_rels
            .iter()
            .find(|rel| rel.rel_type.ends_with("notesSlide"))
        {
            if let Some(notes_xml) = zip.text(&notes_rel.path) {
                if let Ok(notes_doc) = XmlDoc::parse(&notes_xml) {
                    let mut notes = Vec::new();
                    for shape in notes_doc.descendants(notes_doc.root, "sp") {
                        let is_body = notes_doc
                            .first_descendant(shape, "ph")
                            .and_then(|ph| notes_doc.attr(ph, "type"))
                            == Some("body");
                        if !is_body {
                            continue;
                        }
                        for p in notes_doc.descendants(shape, "p") {
                            let raw = paragraph_text(&notes_doc, p);
                            let trimmed = js_trim(&raw);
                            if !trimmed.is_empty() {
                                notes.push(format!("> {}", escape_line(trimmed)));
                            }
                        }
                    }
                    if !notes.is_empty() {
                        blocks.push(notes.join("\n>\n"));
                    }
                }
            }
        }

        let heading = if title.is_empty() {
            format!("## 第 {} 页", index + 1)
        } else {
            format!("## {}", escape_inline(&title))
        };
        let mut parts = Vec::with_capacity(1 + blocks.len());
        parts.push(heading);
        parts.extend(blocks);
        sections.push(parts.join("\n\n"));
    }

    if sections.is_empty() {
        return Err("演示文稿里没有幻灯片".to_owned());
    }

    Ok(ConvertedDocument {
        markdown: sections.join("\n\n"),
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
    fn corrupt_pptx_returns_error_without_panic() {
        assert!(pptx_to_markdown(b"").is_err());
        assert!(pptx_to_markdown(b"not a zip at all").is_err());
        let empty_zip = make_zip(&[("foo.txt", b"bar")]);
        assert_eq!(
            pptx_to_markdown(&empty_zip).unwrap_err(),
            "不是有效的 PowerPoint 文件"
        );
    }

    #[test]
    fn converts_slides_order_bullets_tables_notes() {
        let ns = r#"xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships""#;
        let pres = format!(
            r#"<?xml version="1.0"?><p:presentation {ns}><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>"#
        );
        let pres_rels = r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>"#;
        let slide1 = format!(
            r#"<?xml version="1.0"?><p:sld {ns}><p:cSld><p:spTree>
            <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>封面 &amp; &lt;标题&gt;</a:t></a:r></a:p></p:txBody></p:sp>
            <p:sp><p:nvSpPr><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:pPr lvl="0"/><a:r><a:t>要点</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:t>子要点</a:t></a:r></a:p></p:txBody></p:sp>
            </p:spTree></p:cSld></p:sld>"#
        );
        let data = make_zip(&[
            ("ppt/presentation.xml", pres.as_bytes()),
            ("ppt/_rels/presentation.xml.rels", pres_rels.as_bytes()),
            ("ppt/slides/slide1.xml", slide1.as_bytes()),
        ]);
        let res = pptx_to_markdown(&data).unwrap();
        assert_eq!(res.markdown, "## 封面 & \\<标题>\n\n- 要点\n  - 子要点");
        assert_eq!(res.skipped_images, 0);
    }
}
