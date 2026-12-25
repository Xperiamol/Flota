mod decide;
mod hash;
mod meta;

pub use decide::{decide, Context, Decision, Entry, FileState};
pub use hash::{matches_note, note_hash};
pub use meta::{merge_meta, signature, Meta};
