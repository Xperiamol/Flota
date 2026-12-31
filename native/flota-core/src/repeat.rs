//! 重复待办推进到下一次的日期。

use chrono::{Datelike, Months, NaiveDate, NaiveDateTime, TimeDelta};

const FORMAT: &str = "%Y-%m-%dT%H:%M:%S";

fn add_months(date: NaiveDateTime, months: i64) -> Option<NaiveDateTime> {
    // 31 号推进到小月时收到月底
    let step = Months::new(u32::try_from(months.unsigned_abs()).ok()?);
    if months < 0 {
        date.checked_sub_months(step)
    } else {
        date.checked_add_months(step)
    }
}

/// `days` 形如 "1,3,7"（1 是周一，7 是周日）：先找本周剩下的日子，没有就到下个周期的第一天
fn weekly_offset(date: NaiveDate, days: &str, interval: i64) -> i64 {
    let today = i64::from(date.weekday().num_days_from_sunday());
    let days: Vec<i64> = days
        .split(',')
        .filter_map(|day| day.trim().parse::<i64>().ok())
        .filter(|day| (1..=7).contains(day))
        .map(|day| day % 7)
        .collect();
    let Some(first) = days.iter().min() else {
        return interval.saturating_mul(7);
    };
    match days.iter().filter(|day| **day > today).min() {
        Some(next) => next - today,
        None => 7 - today + first + (interval.max(1) - 1).saturating_mul(7),
    }
}

/// 按本地钟点推进，不管时区；落在夏令时空档里的时间由调用方换算
pub fn next_due_date(date: &str, repeat_type: &str, interval: i64, days: &str) -> Option<String> {
    let date = NaiveDateTime::parse_from_str(date, FORMAT).ok()?;
    let next = match repeat_type {
        "monthly" => add_months(date, interval)?,
        "yearly" => add_months(date, interval.checked_mul(12)?)?,
        "daily" | "custom" | "weekly" => {
            let offset = if repeat_type == "weekly" {
                weekly_offset(date.date(), days, interval)
            } else {
                interval
            };
            date.checked_add_signed(TimeDelta::try_days(offset)?)?
        }
        _ => return None,
    };
    (1..=9999)
        .contains(&next.year())
        .then(|| next.format(FORMAT).to_string())
}

#[cfg(test)]
mod tests {
    use super::next_due_date;

    #[test]
    fn advances_by_rule() {
        let next =
            |kind, interval, days| next_due_date("2026-01-31T09:30:00", kind, interval, days);
        assert_eq!(next("daily", 1, "").as_deref(), Some("2026-02-01T09:30:00"));
        assert_eq!(
            next("monthly", 1, "").as_deref(),
            Some("2026-02-28T09:30:00")
        );
        assert_eq!(
            next("yearly", 2, "").as_deref(),
            Some("2028-01-31T09:30:00")
        );
        // 2026-01-31 是周六
        assert_eq!(
            next("weekly", 1, "1,3").as_deref(),
            Some("2026-02-02T09:30:00")
        );
        assert_eq!(
            next("weekly", 2, "1,3").as_deref(),
            Some("2026-02-09T09:30:00")
        );
        assert_eq!(
            next("weekly", 1, "").as_deref(),
            Some("2026-02-07T09:30:00")
        );
        assert_eq!(next("none", 1, ""), None);
        assert_eq!(next("daily", i64::MAX, ""), None);
    }
}
