use serde_json::Value;

pub type Meta = Value;

const FIELDS: [&str; 6] = [
    "title",
    "tags",
    "category",
    "is_pinned",
    "is_favorite",
    "note_type",
];

pub(super) fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(value) => *value,
        Value::Number(value) => value.as_f64() != Some(0.0),
        Value::String(value) => !value.is_empty(),
        _ => true,
    }
}

fn field<'a>(meta: &'a Meta, key: &str) -> &'a Value {
    static EMPTY: Value = Value::String(String::new());
    static ZERO: std::sync::LazyLock<Value> = std::sync::LazyLock::new(|| Value::from(0));
    let default = if matches!(key, "is_pinned" | "is_favorite") {
        &*ZERO
    } else {
        &EMPTY
    };
    meta.get(key)
        .filter(|value| truthy(value))
        .unwrap_or(default)
}

pub(super) fn strictly_equal(left: &Value, right: &Value) -> bool {
    match (left, right) {
        // 分别从两端读取的对象和数组没有相同的 JS 引用。
        (Value::Array(_) | Value::Object(_), _) => false,
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        _ => left == right,
    }
}

pub fn merge_meta(local: &Meta, remote: &Meta, base: &Meta, prefer_local: bool) -> Meta {
    // note_type 参与签名，但不能通过元数据合并改变笔记类型。
    let fields = FIELDS[..5].iter().map(|&key| {
        let local = field(local, key);
        let base = field(base, key);
        let remote = field(remote, key);
        let use_local =
            !strictly_equal(local, base) && (prefer_local || strictly_equal(remote, base));
        let selected = if use_local { local } else { remote };
        (key.to_owned(), selected.clone())
    });
    Value::Object(fields.collect())
}

pub(super) fn js_string(value: &Value) -> String {
    match value {
        Value::String(value) => value.clone(),
        Value::Object(_) => "[object Object]".into(),
        Value::Array(values) => values
            .iter()
            .map(|value| {
                if value.is_null() {
                    String::new()
                } else {
                    js_string(value)
                }
            })
            .collect::<Vec<_>>()
            .join(","),
        Value::Number(value) => ryu_js::Buffer::new()
            .format(value.as_f64().unwrap())
            .to_owned(),
        _ => value.to_string(),
    }
}

pub fn signature(meta: &Meta) -> String {
    signature_with(meta, None)
}

pub(super) fn signature_with(meta: &Meta, merged: Option<&Meta>) -> String {
    if !truthy(meta) && merged.is_none() {
        return String::new();
    }
    FIELDS
        .iter()
        .map(|&key| {
            let source = merged.filter(|m| m.get(key).is_some()).unwrap_or(meta);
            js_string(field(source, key))
        })
        .collect::<Vec<_>>()
        .join("|")
}
