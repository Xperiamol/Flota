use std::cmp::Ordering;

use super::{Epoch, Record, Records, Snapshot};

fn identity(record: &Record) -> (bool, u64, &str, &str) {
    match record {
        Record::Live {
            revision,
            writer_id,
            op_id,
            ..
        } => (false, *revision, writer_id, op_id),
        Record::Tombstone {
            revision,
            writer_id,
            op_id,
            ..
        } => (true, *revision, writer_id, op_id),
    }
}

pub fn compare_records(a: &Record, b: &Record) -> Ordering {
    identity(a).cmp(&identity(b)).then_with(|| match (a, b) {
        (
            Record::Live {
                content,
                category,
                layer,
                created_at,
                updated_at,
                ..
            },
            Record::Live {
                content: other_content,
                category: other_category,
                layer: other_layer,
                created_at: other_created_at,
                updated_at: other_updated_at,
                ..
            },
        ) => (content, category, layer, created_at, updated_at).cmp(&(
            other_content,
            other_category,
            other_layer,
            other_created_at,
            other_updated_at,
        )),
        (
            Record::Tombstone {
                updated_at,
                deleted_at,
                ..
            },
            Record::Tombstone {
                updated_at: other_updated_at,
                deleted_at: other_deleted_at,
                ..
            },
        ) => (updated_at, deleted_at).cmp(&(other_updated_at, other_deleted_at)),
        _ => Ordering::Equal,
    })
}

fn merge_into(merged: &mut Records, incoming: &Records) {
    for (uuid, record) in incoming {
        if merged
            .get(uuid)
            .is_none_or(|current| compare_records(record, current).is_gt())
        {
            merged.insert(uuid.clone(), record.clone());
        }
    }
}

pub fn merge_records(a: &Records, b: &Records) -> Records {
    let mut merged = a.clone();
    merge_into(&mut merged, b);
    merged
}

pub fn version_collisions(local: &Records, remote: &Records) -> Vec<String> {
    local
        .iter()
        .filter_map(|(uuid, record)| {
            let other = remote.get(uuid)?;
            (identity(record) == identity(other) && record != other).then(|| uuid.clone())
        })
        .collect()
}

pub fn merge_snapshots(snaps: &[Snapshot], epoch: &Epoch) -> Records {
    let name = epoch.to_string();
    let mut merged = Records::new();
    for snap in snaps.iter().filter(|snap| snap.epoch == name) {
        merge_into(&mut merged, &snap.records);
    }
    merged
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncPlan {
    pub merged: Records,
    pub apply_local: Records,
    pub publish: bool,
    pub collisions: Vec<String>,
}

pub fn plan_sync(local: &Records, remote: &Records, last_published: Option<&Records>) -> SyncPlan {
    let collisions = version_collisions(local, remote);
    let mut merged = merge_records(local, remote);
    for uuid in &collisions {
        merged.insert(uuid.clone(), local[uuid].clone());
    }
    let apply_local = merged
        .iter()
        .filter(|(uuid, record)| local.get(*uuid) != Some(*record))
        .map(|(uuid, record)| (uuid.clone(), record.clone()))
        .collect();
    let publish = last_published != Some(&merged);
    SyncPlan {
        merged,
        apply_local,
        publish,
        collisions,
    }
}
