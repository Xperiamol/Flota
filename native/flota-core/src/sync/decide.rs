use super::meta::{merge_meta, signature, signature_with, truthy, Meta};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// 清单里的一条记录。清单来自云端和旧版本，残缺的字段当作没有，不能让一条坏记录中断整次同步。
#[derive(Debug, Deserialize)]
#[serde(from = "Value")]
pub struct Entry {
    pub h: Option<String>,
    pub t: f64,
    pub deleted: bool,
    pub ext: Option<String>,
    pub dev: Option<String>,
    pub meta: Meta,
}

impl From<Value> for Entry {
    fn from(entry: Value) -> Self {
        let text = |key| entry.get(key).and_then(Value::as_str).map(str::to_owned);
        let number = |key| entry.get(key).and_then(Value::as_f64);
        Self {
            h: text("h"),
            // NaN 和 JS 的 undefined 一样，任何大小比较都为假
            t: number("t").unwrap_or(f64::NAN),
            deleted: number("d") == Some(1.0),
            ext: text("ext"),
            dev: text("dev"),
            meta: entry.get("meta").cloned().unwrap_or_default(),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct FileState {
    pub id: String,
    pub remote: Option<Entry>,
    pub local: Option<Entry>,
    pub cached: Option<Entry>,
    #[serde(default)]
    pub purged: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Context {
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub reset_remote_settings: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Decision {
    pub op: &'static str,
    pub reason: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_ext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merged_meta: Option<Meta>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub adopt_remote_meta: Option<Meta>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub keep_local_meta: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub purged: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub conflict: bool,
}

impl Decision {
    fn new(op: &'static str, reason: &'static str) -> Self {
        Self {
            op,
            reason,
            ..Self::default()
        }
    }
}

impl Entry {
    fn ext(&self) -> Option<&str> {
        self.ext.as_deref().filter(|ext| !ext.is_empty())
    }
}

pub fn decide(file: &FileState, context: &Context) -> Option<Decision> {
    let (remote, local, cached) = (
        file.remote.as_ref(),
        file.local.as_ref(),
        file.cached.as_ref(),
    );
    let ext = remote
        .and_then(Entry::ext)
        .or_else(|| local.and_then(Entry::ext));
    let on_path = |mut decision: Decision| {
        decision.ext = ext.map(str::to_owned);
        decision
    };
    let decision = match (remote, local) {
        (None, None) => return None,
        (Some(remote), None) => on_path(remote_only(remote, cached, file.purged)),
        (None, Some(local)) if local.deleted => on_path(Decision::new("skip", "local-deleted")),
        (None, Some(_)) => on_path(Decision::new("upload", "local-only")),
        (Some(remote), Some(local)) => {
            let settings = file.id == "global_settings";
            let todos = file.id == "global_todos";
            let note = !settings && !todos;
            if settings && context.reset_remote_settings {
                return Some(on_path(Decision::new("upload", "reset-settings")));
            }
            if let Some(decision) = deletion(local, remote, cached) {
                return Some(on_path(decision));
            }
            if note {
                if let Some(decision) = type_change(local, remote, cached) {
                    return Some(decision);
                }
            }
            let remote_dev = remote.dev.as_deref().unwrap_or("");
            let remote_wins = remote.t > local.t
                || (remote.t == local.t
                    && remote_dev
                        .encode_utf16()
                        .gt(context.device_id.encode_utf16()));
            let merged = cached
                .filter(|base| {
                    note && truthy(&local.meta)
                        && truthy(&remote.meta)
                        && truthy(&base.meta)
                        && local.ext == remote.ext
                        && (local.ext() == Some(".md") || local.h == remote.h)
                })
                .map(|base| merge_meta(&local.meta, &remote.meta, &base.meta, !remote_wins));
            if local.h == remote.h {
                return Some(same_hash(local, remote, cached, note, merged, ext));
            }
            on_path(different_hash(
                local,
                remote,
                cached,
                &file.id,
                merged,
                remote_wins,
            ))
        }
    };
    Some(decision)
}

fn remote_only(remote: &Entry, cached: Option<&Entry>, purged: bool) -> Decision {
    if remote.deleted {
        return Decision::new("skip", "remote-deleted");
    }
    if purged {
        let mut decision = if cached.is_none_or(|base| base.h == remote.h) {
            Decision::new("upload-delete", "purged-unchanged")
        } else {
            Decision::new("download", "purged-edited")
        };
        decision.purged = true;
        return decision;
    }
    Decision::new("download", "remote-only")
}

fn deletion(local: &Entry, remote: &Entry, cached: Option<&Entry>) -> Option<Decision> {
    Some(match (local.deleted, remote.deleted) {
        (false, false) => return None,
        (true, true) => Decision::new("skip", "both-deleted"),
        (false, true) => {
            // 已同步的删除需要比云端和缓存都更新的恢复时间。
            if cached.is_some_and(|base| local.t > remote.t && (!base.deleted || local.t > base.t))
            {
                Decision::new("upload", "local-restore")
            } else {
                Decision::new("delete-local", "remote-delete")
            }
        }
        (true, false) => {
            if cached.is_none_or(|base| !base.deleted) || local.t >= remote.t {
                Decision::new("upload-delete", "local-delete")
            } else {
                Decision::new("download", "remote-restore")
            }
        }
    })
}

fn type_change(local: &Entry, remote: &Entry, cached: Option<&Entry>) -> Option<Decision> {
    let local_ext = local.ext()?;
    let (old_ext, reason) = if let Some(remote_ext) = remote.ext().filter(|&ext| ext != local_ext) {
        if local.t <= remote.t {
            return Some(Decision {
                ext: Some(remote_ext.into()),
                ..Decision::new("download", "remote-type-wins")
            });
        }
        (remote_ext, "local-type-newer")
    } else {
        (
            cached?.ext().filter(|&ext| ext != local_ext)?,
            "local-type-change",
        )
    };
    Some(Decision {
        ext: Some(local_ext.into()),
        old_ext: Some(old_ext.into()),
        ..Decision::new("upload", reason)
    })
}

fn changed_meta(merged: Option<Meta>, entry: &Entry) -> Option<Meta> {
    merged.filter(|meta| signature_with(&entry.meta, Some(meta)) != signature(&entry.meta))
}

fn same_hash(
    local: &Entry,
    remote: &Entry,
    cached: Option<&Entry>,
    note: bool,
    merged: Option<Meta>,
    ext: Option<&str>,
) -> Decision {
    let mut decision = Decision::new("skip", "same-hash");
    if note {
        let (left, right) = (signature(&local.meta), signature(&remote.meta));
        if left != right {
            decision = if let Some(merged) = merged {
                if signature_with(&remote.meta, Some(&merged)) == right {
                    Decision::new("download", "merged-meta-remote")
                } else {
                    Decision {
                        adopt_remote_meta: changed_meta(Some(merged), local),
                        ..Decision::new("upload", "merged-meta-upload")
                    }
                }
            } else {
                let base = cached.map(|base| signature(&base.meta));
                match base.as_ref() {
                    Some(base) if *base == right => Decision::new("upload", "local-meta-only"),
                    Some(base) if *base == left => Decision::new("download", "remote-meta-only"),
                    _ if remote.t > local.t => Decision::new("download", "meta-remote-newer"),
                    _ => Decision::new("upload", "meta-local-wins"),
                }
            };
        }
    }
    decision.ext = if decision.op == "upload" {
        local.ext()
    } else {
        ext
    }
    .map(str::to_owned);
    decision
}

fn different_hash(
    local: &Entry,
    remote: &Entry,
    cached: Option<&Entry>,
    id: &str,
    merged: Option<Meta>,
    remote_wins: bool,
) -> Decision {
    let local_changed = cached.is_none_or(|base| base.h != local.h);
    let remote_changed = cached.is_none_or(|base| base.h != remote.h);
    if id == "global_todos" {
        return match (local_changed, remote_changed) {
            (true, false) => Decision::new("upload", "local-todos-only"),
            (false, true) => Decision::new("download", "remote-todos-only"),
            _ => Decision::new("merge-todos", "merge-todos"),
        };
    }
    let note = id != "global_settings";
    let base = cached.filter(|_| note && local_changed != remote_changed);
    let remote_wins = base.map_or(remote_wins, |_| remote_changed);
    let mut decision = match (remote_wins, base.is_some()) {
        (true, true) => Decision::new("download", "remote-content-only"),
        (false, true) => Decision::new("upload", "local-content-only"),
        (true, false) => Decision::new("download", "remote-wins"),
        (false, false) => Decision::new("upload", "local-wins"),
    };
    decision.conflict = note && local_changed && remote_changed;
    if merged.is_some() {
        if remote_wins {
            decision.merged_meta = changed_meta(merged, remote);
        } else {
            decision.adopt_remote_meta = changed_meta(merged, local);
        }
    } else if let Some(base) = base {
        let base_sig = signature(&base.meta);
        let local_meta_changed = signature(&local.meta) != base_sig;
        let remote_meta_changed = signature(&remote.meta) != base_sig;
        decision.keep_local_meta = remote_wins && local_meta_changed && !remote_meta_changed;
        if !remote_wins && !local_meta_changed && remote_meta_changed {
            decision.adopt_remote_meta = Some(remote.meta.clone());
        }
    }
    decision
}
