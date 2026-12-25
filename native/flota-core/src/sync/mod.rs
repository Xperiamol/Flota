mod decide;
mod meta;

pub use decide::{decide, Context, Decision, Entry, FileState};
pub use meta::{merge_meta, signature, Meta};
