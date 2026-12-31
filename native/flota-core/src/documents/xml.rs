use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;
use std::io::{Cursor, Read};
use zip::ZipArchive;

/// 单个条目解压后的上限，防止压缩炸弹吃光内存
const MAX_ENTRY_BYTES: u64 = 256 * 1024 * 1024;
/// 正常文档的嵌套远低于这个数；后面的遍历是递归的，太深会爆栈，而爆栈不能像 panic 那样被接住
const MAX_DEPTH: usize = 512;

/// 轻量只读 ZIP 视图：失败返回 None/Err，不因坏包 panic
pub struct ZipView<'a> {
    archive: ZipArchive<Cursor<&'a [u8]>>,
}

impl<'a> ZipView<'a> {
    pub fn open(bytes: &'a [u8]) -> Result<Self, String> {
        let archive = ZipArchive::new(Cursor::new(bytes))
            .map_err(|_| "压缩文档已损坏或格式无效".to_owned())?;
        Ok(Self { archive })
    }

    pub fn contains(&self, name: &str) -> bool {
        self.archive.index_for_name(name).is_some()
    }

    /// 没有这个文件或读不出来返回 None，解压后太大时报错
    pub fn load(&mut self, name: &str) -> Result<Option<Vec<u8>>, String> {
        let Ok(entry) = self.archive.by_name(name) else {
            return Ok(None);
        };
        let mut buf = Vec::with_capacity(entry.size().min(16 * 1024 * 1024) as usize);
        if entry
            .take(MAX_ENTRY_BYTES + 1)
            .read_to_end(&mut buf)
            .is_err()
        {
            return Ok(None);
        }
        if buf.len() as u64 > MAX_ENTRY_BYTES {
            return Err("文件解压后太大，无法打开".to_owned());
        }
        Ok(Some(buf))
    }

    pub fn read(&mut self, name: &str) -> Option<Vec<u8>> {
        self.load(name).ok().flatten()
    }

    pub fn text(&mut self, name: &str) -> Option<String> {
        let bytes = self.read(name)?;
        Some(String::from_utf8_lossy(&bytes).into_owned())
    }
}

/// 轻量 XML 节点树（仅保留元素名、属性与子节点顺序），与 linkedom 的 localName / attr / descendants 语义一致
#[derive(Debug)]
pub struct XmlDoc {
    pub nodes: Vec<XmlNode>,
    pub root: usize,
}

#[derive(Debug)]
pub enum XmlNode {
    Element {
        local_name: String,
        attrs: Vec<(String, String)>,
        children: Vec<usize>,
    },
    Text(String),
}

fn local_of(name: &str) -> &str {
    name.rsplit(':').next().unwrap_or(name)
}

fn resolve_entity(raw: &str) -> String {
    match raw {
        "amp" => "&".to_owned(),
        "lt" => "<".to_owned(),
        "gt" => ">".to_owned(),
        "quot" => "\"".to_owned(),
        "apos" => "'".to_owned(),
        _ if raw.starts_with('#') => {
            let code = if let Some(hex) = raw.strip_prefix("#x").or_else(|| raw.strip_prefix("#X"))
            {
                u32::from_str_radix(hex, 16).ok()
            } else {
                raw[1..].parse::<u32>().ok()
            };
            code.and_then(char::from_u32)
                .map(|ch| ch.to_string())
                .unwrap_or_else(|| format!("&{raw};"))
        }
        _ => format!("&{raw};"),
    }
}

/// 与 linkedom 属性值解转义保持一致：还原 XML 实体和数字字符引用，保留 \r\n 与未知实体
fn unescape_attr_value(raw: &str) -> String {
    if !raw.contains('&') {
        return raw.to_owned();
    }
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after_amp = &rest[amp + 1..];
        if let Some(semi) = after_amp.find(';') {
            let candidate = &after_amp[..semi];
            if !candidate.is_empty()
                && candidate.len() <= 16
                && !candidate.contains(['&', '<', '>', ' ', '\t', '\r', '\n'])
            {
                out.push_str(&resolve_entity(candidate));
                rest = &after_amp[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after_amp;
    }
    out.push_str(rest);
    out
}

fn parse_attrs(start: &BytesStart<'_>) -> Vec<(String, String)> {
    let mut attrs = Vec::new();
    for attr in start.attributes().flatten() {
        let key = attr.key.as_ref().to_owned();
        let value = unescape_attr_value(attr.value.as_ref());
        attrs.push((key, value));
    }
    attrs
}

impl XmlDoc {
    pub fn parse(xml: &str) -> Result<Self, String> {
        let mut reader = Reader::from_str(xml);
        // 与 linkedom 一致：不对略微畸形的闭合标签直接崩溃
        reader.config_mut().check_end_names = false;

        let mut nodes = vec![XmlNode::Element {
            local_name: String::new(),
            attrs: Vec::new(),
            children: Vec::new(),
        }];
        let mut stack: Vec<usize> = vec![0];

        loop {
            match reader.read_event() {
                Ok(Event::Start(_)) if stack.len() > MAX_DEPTH => {
                    return Err("XML 嵌套过深".to_owned());
                }
                Ok(Event::Start(e)) => {
                    let local_name = local_of(e.name().as_ref()).to_owned();
                    let attrs = parse_attrs(&e);
                    let id = nodes.len();
                    nodes.push(XmlNode::Element {
                        local_name,
                        attrs,
                        children: Vec::new(),
                    });
                    if let Some(&parent) = stack.last() {
                        if let XmlNode::Element { children, .. } = &mut nodes[parent] {
                            children.push(id);
                        }
                    }
                    stack.push(id);
                }
                Ok(Event::Empty(e)) => {
                    let local_name = local_of(e.name().as_ref()).to_owned();
                    let attrs = parse_attrs(&e);
                    let id = nodes.len();
                    nodes.push(XmlNode::Element {
                        local_name,
                        attrs,
                        children: Vec::new(),
                    });
                    if let Some(&parent) = stack.last() {
                        if let XmlNode::Element { children, .. } = &mut nodes[parent] {
                            children.push(id);
                        }
                    }
                }
                Ok(Event::End(_)) => {
                    if stack.len() > 1 {
                        stack.pop();
                    }
                }
                Ok(Event::Text(t)) => {
                    push_text(&mut nodes, &stack, &t);
                }
                Ok(Event::CData(c)) => {
                    push_text(&mut nodes, &stack, &c);
                }
                Ok(Event::GeneralRef(r)) => {
                    let resolved = resolve_entity(&r);
                    push_text(&mut nodes, &stack, &resolved);
                }
                Ok(Event::Eof) => break,
                Ok(_) => {}
                Err(err) => return Err(format!("XML 解析失败: {err}")),
            }
        }

        Ok(Self { nodes, root: 0 })
    }

    pub fn local_name(&self, id: usize) -> &str {
        match &self.nodes[id] {
            XmlNode::Element { local_name, .. } => local_name.as_str(),
            XmlNode::Text(_) => "",
        }
    }

    pub fn children(&self, id: usize) -> &[usize] {
        match &self.nodes[id] {
            XmlNode::Element { children, .. } => children.as_slice(),
            XmlNode::Text(_) => &[],
        }
    }

    pub fn element_children(&self, id: usize) -> impl Iterator<Item = usize> + '_ {
        self.children(id)
            .iter()
            .copied()
            .filter(|&child| matches!(self.nodes[child], XmlNode::Element { .. }))
    }

    pub fn attr(&self, id: usize, name: &str) -> Option<&str> {
        let XmlNode::Element { attrs, .. } = &self.nodes[id] else {
            return None;
        };
        for (k, v) in attrs {
            if k == name || local_of(k) == name {
                return Some(v.as_str());
            }
        }
        None
    }

    pub fn descendants(&self, id: usize, name: &str) -> Vec<usize> {
        let mut found = Vec::new();
        self.collect_descendants(id, name, &mut found);
        found
    }

    fn collect_descendants(&self, id: usize, name: &str, found: &mut Vec<usize>) {
        for child in self.element_children(id) {
            if self.local_name(child) == name {
                found.push(child);
            }
            self.collect_descendants(child, name, found);
        }
    }

    pub fn first_descendant(&self, id: usize, name: &str) -> Option<usize> {
        for child in self.element_children(id) {
            if self.local_name(child) == name {
                return Some(child);
            }
            if let Some(found) = self.first_descendant(child, name) {
                return Some(found);
            }
        }
        None
    }

    pub fn text_content(&self, id: usize) -> String {
        let mut out = String::new();
        self.collect_text(id, &mut out);
        out
    }

    fn collect_text(&self, id: usize, out: &mut String) {
        match &self.nodes[id] {
            XmlNode::Text(s) => out.push_str(s),
            XmlNode::Element { children, .. } => {
                for &child in children {
                    self.collect_text(child, out);
                }
            }
        }
    }
}

fn push_text(nodes: &mut Vec<XmlNode>, stack: &[usize], text: &str) {
    if text.is_empty() {
        return;
    }
    let Some(&parent) = stack.last() else {
        return;
    };
    // 合并相邻文本节点（由 GeneralRef 切开时与 DOM 文本节点一致）
    if let XmlNode::Element { children, .. } = &nodes[parent] {
        if let Some(&last_child) = children.last() {
            if let XmlNode::Text(existing) = &mut nodes[last_child] {
                existing.push_str(text);
                return;
            }
        }
    }
    let id = nodes.len();
    nodes.push(XmlNode::Text(text.to_owned()));
    if let XmlNode::Element { children, .. } = &mut nodes[parent] {
        children.push(id);
    }
}

/// 与 Node path.posix.dirname / basename / normalize 保持一致，供 OOXML 关系路径解析使用
pub fn posix_dirname(p: &str) -> &str {
    match p.rfind('/') {
        None => ".",
        Some(0) => "/",
        Some(idx) => &p[..idx],
    }
}

pub fn posix_basename(p: &str) -> &str {
    match p.rfind('/') {
        None => p,
        Some(idx) => &p[idx + 1..],
    }
}

pub fn posix_normalize(p: &str) -> String {
    let absolute = p.starts_with('/');
    let trailing_slash = p.ends_with('/') && p.len() > 1;
    let mut parts: Vec<&str> = Vec::new();
    for seg in p.split('/') {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            if let Some(&last) = parts.last() {
                if last != ".." {
                    parts.pop();
                    continue;
                }
            }
            if !absolute {
                parts.push("..");
            }
        } else {
            parts.push(seg);
        }
    }
    let mut out = parts.join("/");
    if absolute {
        out.insert(0, '/');
    } else if out.is_empty() {
        out.push('.');
    }
    if trailing_slash && !out.ends_with('/') {
        out.push('/');
    }
    out
}

pub fn posix_join(a: &str, b: &str) -> String {
    if a.is_empty() {
        return posix_normalize(b);
    }
    if b.is_empty() {
        return posix_normalize(a);
    }
    posix_normalize(&format!("{a}/{b}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deep_nesting_is_rejected_instead_of_overflowing_the_stack() {
        let nested = |depth: usize| format!("{}x{}", "<g>".repeat(depth), "</g>".repeat(depth));
        assert!(XmlDoc::parse(&nested(200_000)).is_err());
        let doc = XmlDoc::parse(&nested(MAX_DEPTH)).unwrap();
        assert_eq!(doc.text_content(doc.root), "x");
        assert_eq!(doc.descendants(doc.root, "g").len(), MAX_DEPTH);
    }
}
