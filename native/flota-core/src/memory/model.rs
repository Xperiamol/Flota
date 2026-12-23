use std::collections::BTreeMap;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Record {
    Live {
        content: String,
        category: String,
        layer: String,
        created_at: u64,
        updated_at: u64,
        revision: u64,
        writer_id: String,
        op_id: String,
    },
    Tombstone {
        updated_at: u64,
        deleted_at: u64,
        revision: u64,
        writer_id: String,
        op_id: String,
    },
}

pub type Records = BTreeMap<String, Record>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Snapshot {
    pub epoch: String,
    pub writer_id: String,
    pub snapshot_id: String,
    pub records: Records,
}
