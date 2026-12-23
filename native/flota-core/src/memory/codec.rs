use std::fmt;

use serde::de::{DeserializeSeed, MapAccess, SeqAccess, Visitor};
use serde::{de, Deserialize, Deserializer};
use serde_json::{json, Map, Value};

use super::{is_uuid, parse_epoch, Record, Records, Snapshot, MAX_SAFE_INTEGER};

pub const MAX_SNAPSHOT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DecodeError {
    TooLarge,
    Bom,
    InvalidUtf8,
    InvalidJson,
    DuplicateKey,
    UnsupportedVersion,
    InvalidField(String),
    WriterMismatch,
}

// Continue through the whole document after finding a duplicate so syntax
// errors still take precedence.
struct CheckedValue<'a>(&'a mut bool);

impl<'de> DeserializeSeed<'de> for CheckedValue<'_> {
    type Value = Value;

    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<Value, D::Error> {
        deserializer.deserialize_any(self)
    }
}

// serde_json visits arbitrary-precision numbers as a synthetic map. Real
// object keys honor the newtype request, while the synthetic key visits a str.
struct ObjectKey(Option<String>);

impl<'de> Deserialize<'de> for ObjectKey {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct KeyVisitor;

        impl<'de> Visitor<'de> for KeyVisitor {
            type Value = ObjectKey;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("an object key")
            }

            fn visit_newtype_struct<D: Deserializer<'de>>(
                self,
                key: D,
            ) -> Result<ObjectKey, D::Error> {
                String::deserialize(key).map(|key| ObjectKey(Some(key)))
            }

            fn visit_str<E: de::Error>(self, _: &str) -> Result<ObjectKey, E> {
                Ok(ObjectKey(None))
            }
        }

        deserializer.deserialize_newtype_struct("ObjectKey", KeyVisitor)
    }
}

impl<'de> Visitor<'de> for CheckedValue<'_> {
    type Value = Value;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a JSON value")
    }

    fn visit_unit<E: de::Error>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }

    fn visit_bool<E: de::Error>(self, value: bool) -> Result<Value, E> {
        Ok(Value::Bool(value))
    }

    fn visit_i64<E: de::Error>(self, value: i64) -> Result<Value, E> {
        Ok(value.into())
    }

    fn visit_u64<E: de::Error>(self, value: u64) -> Result<Value, E> {
        Ok(value.into())
    }

    fn visit_f64<E: de::Error>(self, value: f64) -> Result<Value, E> {
        Ok(value.into())
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<Value, E> {
        Ok(value.into())
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Value, A::Error> {
        let mut values = Vec::new();
        while let Some(value) = seq.next_element_seed(CheckedValue(self.0))? {
            values.push(value);
        }
        Ok(Value::Array(values))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
        let mut values = Map::new();
        while let Some(ObjectKey(key)) = map.next_key()? {
            let Some(key) = key else {
                let number = map
                    .next_value::<String>()?
                    .parse()
                    .map_err(de::Error::custom)?;
                return Ok(Value::Number(number));
            };
            let value = map.next_value_seed(CheckedValue(self.0))?;
            if values.insert(key, value).is_some() {
                *self.0 = true;
            }
        }
        Ok(Value::Object(values))
    }
}

fn invalid(field: &str) -> DecodeError {
    DecodeError::InvalidField(field.to_owned())
}

fn object(value: Value, field: &str) -> Result<Map<String, Value>, DecodeError> {
    match value {
        Value::Object(map) => Ok(map),
        _ => Err(invalid(field)),
    }
}

fn take(fields: &mut Map<String, Value>, field: &str) -> Result<Value, DecodeError> {
    fields.remove(field).ok_or_else(|| invalid(field))
}

fn string(fields: &mut Map<String, Value>, field: &str) -> Result<String, DecodeError> {
    match take(fields, field)? {
        Value::String(value) => Ok(value),
        _ => Err(invalid(field)),
    }
}

fn uuid(fields: &mut Map<String, Value>, field: &str) -> Result<String, DecodeError> {
    let value = string(fields, field)?;
    is_uuid(&value)
        .then_some(value)
        .ok_or_else(|| invalid(field))
}

fn integer(fields: &mut Map<String, Value>, field: &str, min: u64) -> Result<u64, DecodeError> {
    take(fields, field)?
        .as_u64()
        .filter(|value| (min..=MAX_SAFE_INTEGER).contains(value))
        .ok_or_else(|| invalid(field))
}

fn nonempty(fields: &mut Map<String, Value>, field: &str) -> Result<String, DecodeError> {
    let value = string(fields, field)?;
    (!value.is_empty())
        .then_some(value)
        .ok_or_else(|| invalid(field))
}

fn reject_unknown(fields: &Map<String, Value>) -> Result<(), DecodeError> {
    match fields.keys().next() {
        Some(field) => Err(invalid(field)),
        None => Ok(()),
    }
}

fn decode_record(value: Value) -> Result<Record, DecodeError> {
    let mut fields = object(value, "record")?;
    let deleted = take(&mut fields, "deleted")?
        .as_bool()
        .ok_or_else(|| invalid("deleted"))?;
    let updated_at = integer(&mut fields, "updatedAt", 0)?;
    let revision = integer(&mut fields, "revision", 1)?;
    let writer_id = uuid(&mut fields, "writerId")?;
    let op_id = uuid(&mut fields, "opId")?;
    let record = if deleted {
        Record::Tombstone {
            updated_at,
            revision,
            writer_id,
            op_id,
            deleted_at: integer(&mut fields, "deletedAt", 0)?,
        }
    } else {
        Record::Live {
            updated_at,
            revision,
            writer_id,
            op_id,
            content: string(&mut fields, "content")?,
            category: nonempty(&mut fields, "category")?,
            layer: nonempty(&mut fields, "layer")?,
            created_at: integer(&mut fields, "createdAt", 0)?,
        }
    };
    reject_unknown(&fields)?;
    Ok(record)
}

pub fn decode_snapshot(bytes: &[u8], expected_writer_id: &str) -> Result<Snapshot, DecodeError> {
    if bytes.len() > MAX_SNAPSHOT_BYTES {
        return Err(DecodeError::TooLarge);
    }
    if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        return Err(DecodeError::Bom);
    }
    let source = std::str::from_utf8(bytes).map_err(|_| DecodeError::InvalidUtf8)?;
    let mut duplicate = false;
    let mut deserializer = serde_json::Deserializer::from_str(source);
    let value = CheckedValue(&mut duplicate)
        .deserialize(&mut deserializer)
        .map_err(|_| DecodeError::InvalidJson)?;
    deserializer.end().map_err(|_| DecodeError::InvalidJson)?;
    if duplicate {
        return Err(DecodeError::DuplicateKey);
    }

    let mut fields = object(value, "snapshot")?;
    if integer(&mut fields, "version", 0)? != 1 {
        return Err(DecodeError::UnsupportedVersion);
    }
    let epoch = string(&mut fields, "epoch")?;
    if epoch.ends_with('/') || parse_epoch(&epoch).is_none() {
        return Err(invalid("epoch"));
    }
    let writer_id = uuid(&mut fields, "writerId")?;
    let snapshot_id = uuid(&mut fields, "snapshotId")?;
    let mut records = Records::new();
    for (id, value) in object(take(&mut fields, "records")?, "records")? {
        if !is_uuid(&id) {
            return Err(invalid("records"));
        }
        records.insert(id, decode_record(value)?);
    }
    reject_unknown(&fields)?;
    if writer_id != expected_writer_id {
        return Err(DecodeError::WriterMismatch);
    }
    Ok(Snapshot {
        epoch,
        writer_id,
        snapshot_id,
        records,
    })
}

pub fn encode_snapshot(snapshot: &Snapshot) -> Vec<u8> {
    let records: Map<String, Value> = snapshot
        .records
        .iter()
        .map(|(uuid, record)| {
            let value = match record {
                Record::Live {
                    content,
                    category,
                    layer,
                    created_at,
                    updated_at,
                    revision,
                    writer_id,
                    op_id,
                } => json!({
                    "content": content, "category": category, "layer": layer,
                    "createdAt": created_at, "updatedAt": updated_at, "revision": revision,
                    "writerId": writer_id, "opId": op_id, "deleted": false,
                }),
                Record::Tombstone {
                    updated_at,
                    deleted_at,
                    revision,
                    writer_id,
                    op_id,
                } => json!({
                    "updatedAt": updated_at, "deletedAt": deleted_at, "revision": revision,
                    "writerId": writer_id, "opId": op_id, "deleted": true,
                }),
            };
            (uuid.clone(), value)
        })
        .collect();
    json!({
        "version": 1, "epoch": snapshot.epoch, "writerId": snapshot.writer_id,
        "snapshotId": snapshot.snapshot_id, "records": records,
    })
    .to_string()
    .into_bytes()
}
