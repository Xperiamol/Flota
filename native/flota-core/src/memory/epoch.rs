use std::fmt;

use super::{is_uuid, MAX_SAFE_INTEGER};

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Epoch {
    pub counter: u64,
    pub event: String,
}

impl Epoch {
    pub fn initial() -> Self {
        Self {
            counter: 0,
            event: String::new(),
        }
    }
}

impl fmt::Display for Epoch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if self.counter == 0 {
            return f.write_str("0");
        }
        write!(f, "{}-{}", self.counter, self.event)
    }
}

pub fn parse_epoch(name: &str) -> Option<Epoch> {
    let name = name.strip_suffix('/').unwrap_or(name);
    if name == "0" {
        return Some(Epoch::initial());
    }
    let (counter, event) = name.split_once('-')?;
    if counter.starts_with('0')
        || !counter.bytes().all(|byte| byte.is_ascii_digit())
        || !is_uuid(event)
    {
        return None;
    }
    let counter = counter.parse().ok()?;
    if !(1..=MAX_SAFE_INTEGER).contains(&counter) {
        return None;
    }
    Some(Epoch {
        counter,
        event: event.to_owned(),
    })
}

pub fn latest_epoch<'a>(names: impl IntoIterator<Item = &'a str>) -> Epoch {
    names
        .into_iter()
        .filter_map(parse_epoch)
        .max()
        .unwrap_or_else(Epoch::initial)
}
