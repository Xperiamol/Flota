use flota_core::memory::{
    decode_snapshot, latest_epoch, merge_records, merge_snapshots, parse_epoch, plan_sync, Epoch,
    Record, Records,
};

const WRITER: &str = "00000000-0000-0000-0000-000000000001";
const LIVE: &str = "00000000-0000-0000-0000-000000000003";
const DEAD: &str = "00000000-0000-0000-0000-000000000005";

fn sample_records() -> (Record, Record) {
    let snapshot = decode_snapshot(include_bytes!("fixtures/snapshot-v1.json"), WRITER).unwrap();
    (
        snapshot.records[LIVE].clone(),
        snapshot.records[DEAD].clone(),
    )
}

fn edit(mut record: Record, new_content: &str, new_revision: u64) -> Record {
    let Record::Live {
        content, revision, ..
    } = &mut record
    else {
        panic!("expected a live record");
    };
    *content = new_content.into();
    *revision = new_revision;
    record
}

#[test]
fn merge_is_commutative_associative_and_idempotent() {
    let (live, dead) = sample_records();
    let variants = [
        None,
        Some(live.clone()),
        Some(edit(live.clone(), "same version", 2)),
        Some(edit(live, "later revision", 3)),
        Some(dead),
    ];
    let sets: Vec<Records> = variants
        .iter()
        .flat_map(|first| {
            variants.iter().map(move |second| {
                [(LIVE, first), (DEAD, second)]
                    .into_iter()
                    .filter_map(|(uuid, record)| Some((uuid.into(), record.clone()?)))
                    .collect()
            })
        })
        .collect();
    for a in &sets {
        assert_eq!(merge_records(a, a), *a);
        for b in &sets {
            let ab = merge_records(a, b);
            assert_eq!(ab, merge_records(b, a));
            for c in &sets {
                assert_eq!(
                    merge_records(&ab, c),
                    merge_records(a, &merge_records(b, c))
                );
            }
        }
    }
}

#[test]
fn epochs_use_numeric_counter_then_ascii_uuid() {
    let nine = format!("9-{DEAD}");
    let ten = format!("10-{LIVE}");
    let ten_later = format!("10-{DEAD}/");
    let illegal = format!("01-{LIVE}");
    assert!(parse_epoch(&ten).unwrap() > parse_epoch(&nine).unwrap());
    assert!(parse_epoch(&ten_later).unwrap() > parse_epoch(&ten).unwrap());
    assert!(parse_epoch(&illegal).is_none());
    assert!(parse_epoch(&format!("1-{LIVE}//")).is_none());
    assert!(parse_epoch(&format!("+1-{LIVE}")).is_none());
    assert!(parse_epoch(&format!("9007199254740992-{LIVE}")).is_none());
    assert_eq!(
        latest_epoch([nine.as_str(), ten.as_str(), &illegal, &ten_later]).to_string(),
        ten_later.trim_end_matches('/')
    );
    assert_eq!(latest_epoch(["invalid", &illegal]), Epoch::initial());
}

#[test]
fn snapshots_only_merge_within_selected_epoch() {
    let snapshot = decode_snapshot(include_bytes!("fixtures/snapshot-v1.json"), WRITER).unwrap();
    let mut later = snapshot.clone();
    let epoch = parse_epoch(&format!("1-{LIVE}")).unwrap();
    later.epoch = epoch.to_string();
    later.records.remove(DEAD);
    assert_eq!(
        merge_snapshots(&[snapshot.clone(), later.clone()], &epoch),
        later.records
    );
    assert_eq!(
        merge_snapshots(&[snapshot.clone(), later], &Epoch::initial()),
        snapshot.records
    );
}

#[test]
fn sync_applies_additions_and_resolves_concurrent_edits() {
    let (live, _) = sample_records();
    let local = Records::from([(LIVE.into(), live.clone())]);
    let mut concurrent = edit(live.clone(), "edited on another device", 2);
    if let Record::Live { writer_id, .. } = &mut concurrent {
        *writer_id = DEAD.into();
    }
    let remote = Records::from([(LIVE.into(), concurrent), (DEAD.into(), live)]);
    let plan = plan_sync(&local, &remote, Some(&local));
    assert_eq!(plan.merged, remote);
    assert_eq!(plan.apply_local, remote);
    assert!(plan.publish);
    assert!(plan.collisions.is_empty());
}

#[test]
fn sync_tombstone_wins_and_unchanged_state_is_not_published() {
    let (live, dead) = sample_records();
    let local = Records::from([(LIVE.into(), edit(live, "late edit", 20))]);
    let remote = Records::from([(LIVE.into(), dead)]);
    let plan = plan_sync(&local, &remote, None);
    assert_eq!(plan.apply_local, remote);
    assert_eq!(plan.merged, remote);
    assert!(plan.publish);
    let plan = plan_sync(&remote, &local, Some(&remote));
    assert!(plan.apply_local.is_empty());
    assert!(!plan.publish);
    assert!(plan_sync(&remote, &local, None).publish);
}

#[test]
fn sync_preserves_local_collision_records_in_key_order() {
    let (live, dead) = sample_records();
    let mut conflicting_tombstone = dead.clone();
    if let Record::Tombstone { deleted_at, .. } = &mut conflicting_tombstone {
        *deleted_at += 1;
    }
    let local = Records::from([(LIVE.into(), live.clone()), (DEAD.into(), dead)]);
    let remote = Records::from([
        (DEAD.into(), conflicting_tombstone),
        (
            LIVE.into(),
            edit(live, "zz sorts after the local content", 2),
        ),
    ]);
    assert_ne!(merge_records(&local, &remote), local);
    let plan = plan_sync(&local, &remote, Some(&remote));
    assert_eq!(plan.merged, local);
    assert_eq!(plan.collisions, [LIVE, DEAD]);
    assert!(plan.apply_local.is_empty());
    assert!(plan.publish);
}
