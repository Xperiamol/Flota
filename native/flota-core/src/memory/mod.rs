pub mod bind;
pub mod codec;
pub mod epoch;
pub mod merge;
pub mod model;
pub mod rank;

pub use bind::{bind_first_sync, normalize_content, Binding, LegacyRecord};
pub use codec::{decode_snapshot, encode_snapshot, DecodeError, MAX_SNAPSHOT_BYTES};
pub use epoch::{latest_epoch, parse_epoch, Epoch};
pub use merge::{
    compare_records, merge_records, merge_snapshots, plan_sync, version_collisions, SyncPlan,
};
pub use model::{Record, Records, Snapshot};

const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

fn is_uuid(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(index, byte)| match index {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => matches!(byte, b'0'..=b'9' | b'a'..=b'f'),
        })
}
