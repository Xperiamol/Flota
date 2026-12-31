use super::meta::{js_string, strictly_equal, truthy};
use crate::js::repair_surrogates;
use serde::{Deserialize, Serialize};
use serde_json::{value::RawValue, Value};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

/// 只带合并要看的字段，其余字段留在 JS 的原对象里
#[derive(Deserialize)]
pub struct Todo<'a> {
    /// JSON 原文：文字 "1" 和数字 1 是两个 id
    #[serde(borrow, default)]
    id: Option<&'a RawValue>,
    #[serde(borrow, default)]
    sync_id: Option<&'a RawValue>,
    /// 毫秒，JS 端已用 parseTimestamp 换算
    updated_at: f64,
    #[serde(default)]
    repeat_type: Value,
    #[serde(default)]
    is_deleted: Value,
    #[serde(default)]
    completions: Value,
}

#[derive(Deserialize)]
pub struct Lists<'a> {
    #[serde(borrow)]
    local: Vec<Todo<'a>>,
    #[serde(borrow)]
    remote: Vec<Todo<'a>>,
}

#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Merged {
    /// 合并后的顺序：本地条目是下标 n，远端条目是 -1 - n
    order: Vec<i64>,
    /// 并入了另一端完成记录的条目：（在 order 里的位置，新的 completions）
    completions: Vec<(usize, String)>,
}

struct Slot<'a> {
    source: i64,
    todo: &'a Todo<'a>,
    completions: Option<String>,
}

impl Slot<'_> {
    fn completions_text(&self) -> Cow<'_, str> {
        match (&self.completions, &self.todo.completions) {
            (Some(united), _) => united.into(),
            (None, Value::String(text)) => text.into(),
            (None, days @ Value::Array(_)) => days.to_string().into(),
            _ => "".into(),
        }
    }
}

impl Todo<'_> {
    fn repeats(&self) -> bool {
        truthy(&self.repeat_type) && self.repeat_type != "none"
    }
}

/// 逐条按 updated_at 取新的，时间相等留本地；重复待办的完成记录取两端并集
pub fn merge_todos(lists: &Lists) -> Merged {
    let mut slots: Vec<Slot> = Vec::with_capacity(lists.local.len());
    let mut by_id: HashMap<Option<&str>, usize> = HashMap::with_capacity(lists.local.len());
    for (index, todo) in lists.local.iter().enumerate() {
        let slot = Slot {
            source: index as i64,
            todo,
            completions: None,
        };
        let at = *by_id
            .entry(todo.id.map(RawValue::get))
            .or_insert(slots.len());
        // 同一个 id 出现多次时，位置按第一次，内容按最后一次
        if at < slots.len() {
            slots[at] = slot;
        } else {
            slots.push(slot);
        }
    }
    for (index, todo) in lists.remote.iter().enumerate() {
        let present = |id: Option<&'_ RawValue>| {
            id.is_some_and(|id| !matches!(id.get(), "\"\"" | "0" | "false"))
        };
        let id = if present(todo.id) {
            todo.id
        } else {
            todo.sync_id
        };
        if !present(id) {
            continue;
        }
        let incoming = Slot {
            source: -1 - index as i64,
            todo,
            completions: None,
        };
        let at = *by_id.entry(id.map(RawValue::get)).or_insert(slots.len());
        let Some(current) = slots.get_mut(at) else {
            slots.push(incoming);
            continue;
        };
        if todo.updated_at > current.todo.updated_at {
            let other = std::mem::replace(current, incoming);
            unite(current, &other);
        } else {
            unite(current, &incoming);
        }
    }
    Merged {
        order: slots.iter().map(|slot| slot.source).collect(),
        completions: slots
            .into_iter()
            .enumerate()
            .filter_map(|(at, slot)| Some((at, slot.completions?)))
            .collect(),
    }
}

/// 只按时间取整条会丢掉另一端勾过的日期
fn unite(winner: &mut Slot, other: &Slot) {
    if truthy(&winner.todo.is_deleted) || !(winner.todo.repeats() || other.todo.repeats()) {
        return;
    }
    let mine = winner.completions_text();
    let theirs = other.completions_text();
    let united = match (day_keys(&mine), day_keys(&theirs)) {
        (Some(mine), Some(theirs)) => unite_keys(mine, theirs),
        _ => unite_values(parse_completions(&mine), parse_completions(&theirs)),
    };
    if united.is_some() {
        winner.completions = united;
    }
}

/// 正常数据全是没有转义的日期文字，直接借用原文，不逐个分配
fn day_keys(text: &str) -> Option<Vec<&str>> {
    if text.is_empty() {
        return Some(Vec::new());
    }
    serde_json::from_str(text).ok()
}

fn unite_keys<'a>(mut days: Vec<&'a str>, other: Vec<&'a str>) -> Option<String> {
    if days == other {
        return None;
    }
    // JS 的 sort() 按 UTF-16 码元比较，只有 ASCII 时和字节序相同
    let sort = |days: &mut Vec<&str>| {
        days.sort_by(|a, b| {
            if a.is_ascii() && b.is_ascii() {
                a.cmp(b)
            } else {
                a.encode_utf16().cmp(b.encode_utf16())
            }
        });
        days.dedup();
    };
    sort(&mut days);
    let before = days.len();
    days.extend(other);
    sort(&mut days);
    (days.len() > before).then(|| serde_json::to_string(&days).expect("strings always serialize"))
}

/// 旧数据里可能混进数字、null 等，按 JS 的规则去重和排序
fn unite_values(mine: Vec<Value>, other: Vec<Value>) -> Option<String> {
    let mut days = unique(mine);
    let before = days.len();
    days.extend(other);
    let mut days = unique(days);
    if days.len() == before {
        return None;
    }
    days.sort_by_cached_key(|day| js_string(day).encode_utf16().collect::<Vec<_>>());
    Some(js_json(&Value::Array(days)))
}

fn parse_completions(text: &str) -> Vec<Value> {
    serde_json::from_str(&repair_surrogates(text)).unwrap_or_default()
}

/// 等同 `[...new Set(days)]`
fn unique(days: Vec<Value>) -> Vec<Value> {
    let mut texts = HashSet::new();
    let mut others: Vec<Value> = Vec::new();
    days.into_iter()
        .filter(|day| match day {
            Value::String(text) => texts.insert(text.clone()),
            other => {
                let fresh = !others.iter().any(|seen| strictly_equal(seen, other));
                if fresh {
                    others.push(other.clone());
                }
                fresh
            }
        })
        .collect()
}

/// 等同 JSON.stringify：serde 会把 1.0 写成 `1.0`，JS 写成 `1`
fn js_json(value: &Value) -> String {
    match value {
        Value::Array(items) => {
            let items: Vec<_> = items.iter().map(js_json).collect();
            format!("[{}]", items.join(","))
        }
        Value::Object(fields) => {
            let fields: Vec<_> = fields
                .iter()
                .map(|(key, value)| format!("{}:{}", Value::from(key.as_str()), js_json(value)))
                .collect();
            format!("{{{}}}", fields.join(","))
        }
        Value::Number(_) => js_string(value),
        _ => value.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn merge(json: &str) -> Merged {
        merge_todos(&serde_json::from_str(json).unwrap())
    }

    fn united(winner: &str, other: &str) -> Option<String> {
        let todo = |days: &str, at: u8| {
            format!(
                r#"{{"id":"a","updated_at":{at},"repeat_type":"daily","completions":{}}}"#,
                Value::from(days)
            )
        };
        let json = format!(
            r#"{{"local":[{}],"remote":[{}]}}"#,
            todo(winner, 2),
            todo(other, 1)
        );
        merge(&json).completions.pop().map(|(_, days)| days)
    }

    #[test]
    fn newer_wins_ties_stay_local_and_order_is_kept() {
        let merged = merge(
            r#"{"local":[{"id":"a","updated_at":1},{"id":"b","updated_at":5},{"id":"a","updated_at":5}],
                "remote":[{"id":"c","updated_at":0},{"id":"b","updated_at":6},{"id":"a","updated_at":5},
                          {"updated_at":9},{"id":"","sync_id":"d","updated_at":0},{"id":1,"updated_at":0},{"id":"1","updated_at":0}]}"#,
        );
        assert_eq!(merged.order, [2, -2, -1, -5, -6, -7]);
        assert!(merged.completions.is_empty());
    }

    #[test]
    fn completions_are_united_like_js() {
        let days = |text: &str| Some(text.to_owned());
        assert_eq!(united(r#"["b","a"]"#, r#"["a"]"#), None);
        assert_eq!(united(r#"["b","b"]"#, r#"["a"]"#), days(r#"["a","b"]"#));
        assert_eq!(united("not json", r#"["a"]"#), days(r#"["a"]"#));
        assert_eq!(united(r#"["a"]"#, r#"{"a":1}"#), None);
        assert_eq!(
            united(r#"["\uffff"]"#, r#"["𠀀"]"#),
            days("[\"𠀀\",\"\u{ffff}\"]")
        );
        assert_eq!(
            united(r#"[1.0,"1",null]"#, r#"[1,10,[2]]"#),
            days(r#"[1,"1",10,[2],null]"#)
        );
    }

    #[test]
    fn deleted_winner_and_plain_todos_are_left_alone() {
        for fields in [
            r#""repeat_type":"daily","is_deleted":1"#,
            r#""repeat_type":"none""#,
        ] {
            let merged = merge(&format!(
                r#"{{"local":[{{"id":"a","updated_at":2,{fields}}}],
                    "remote":[{{"id":"a","updated_at":1,"completions":"[\"a\"]"}}]}}"#
            ));
            assert_eq!(merged.order, [0]);
            assert!(merged.completions.is_empty());
        }
    }
}
