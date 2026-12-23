use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};

use unicode_normalization::UnicodeNormalization;

use super::{Record, Records};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LegacyRecord {
    pub local_id: i64,
    pub uuid: String,
    pub category: String,
    pub layer: String,
    pub content: String,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Binding {
    pub uuid: String,
    pub keep_local_id: i64,
    pub merged_local_ids: Vec<i64>,
    pub adopt_remote: bool,
}

pub fn normalize_content(s: &str) -> String {
    s.replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim_matches([' ', '\t', '\n'])
        .nfc()
        .collect()
}

pub fn bind_first_sync(locals: &[LegacyRecord], remote: &Records) -> Vec<Binding> {
    let mut bindings = Vec::new();
    let mut occupied = BTreeSet::new();
    let mut local_groups = BTreeMap::<_, Vec<_>>::new();

    for local in locals {
        if remote.contains_key(&local.uuid) {
            occupied.insert(&local.uuid);
            bindings.push(Binding {
                uuid: local.uuid.clone(),
                keep_local_id: local.local_id,
                merged_local_ids: Vec::new(),
                adopt_remote: true,
            });
        } else {
            let key = (
                local.category.as_str(),
                local.layer.as_str(),
                normalize_content(&local.content),
            );
            local_groups.entry(key).or_default().push(local);
        }
    }

    let mut remote_matches = BTreeMap::new();
    for (uuid, record) in remote {
        if let Record::Live {
            category,
            layer,
            content,
            ..
        } = record
        {
            let key = (
                category.as_str(),
                layer.as_str(),
                normalize_content(content),
            );
            remote_matches
                .entry(key)
                .and_modify(|value| *value = None)
                .or_insert(Some(uuid));
        }
    }

    for (key, group) in local_groups {
        let survivor = group
            .iter()
            .min_by_key(|local| {
                (
                    Reverse(local.updated_at),
                    local.created_at == 0,
                    local.created_at,
                    &local.uuid,
                    local.local_id,
                )
            })
            .expect("each group contains at least one local record");
        let matched = remote_matches
            .get(&key)
            .copied()
            .flatten()
            .filter(|uuid| !occupied.contains(uuid));
        let mut merged_local_ids: Vec<_> = group
            .iter()
            .filter(|local| local.local_id != survivor.local_id)
            .map(|local| local.local_id)
            .collect();
        merged_local_ids.sort_unstable();
        bindings.push(Binding {
            uuid: matched.unwrap_or(&survivor.uuid).clone(),
            keep_local_id: survivor.local_id,
            merged_local_ids,
            adopt_remote: matched.is_some(),
        });
    }

    bindings.sort_unstable_by_key(|binding| binding.keep_local_id);
    bindings
}
