use crate::js::is_space;
use chrono::{Datelike, NaiveDate, NaiveDateTime, TimeDelta};

/// 400 年的天数
const CYCLE_DAYS: i64 = 146_097;

fn weekday(token: &str) -> Option<u32> {
    let token = token.trim_matches(is_space);
    let token = token.strip_prefix('+').unwrap_or(token);
    let (digits, radix) = if let Some(hex) = token
        .strip_prefix("0x")
        .or_else(|| token.strip_prefix("0X"))
    {
        (hex, 16)
    } else {
        (token, 10)
    };
    let len = digits
        .find(|c: char| !c.is_digit(radix))
        .unwrap_or(digits.len());
    let day = u32::from_str_radix(&digits[..len], radix).ok()?;
    (1..=7).contains(&day).then_some(day % 7)
}

fn weekly_days(date: NaiveDate, days: &str, interval: f64) -> f64 {
    let current = date.weekday().num_days_from_sunday();
    let mut first = None;
    let mut next = None;
    for day in days.split(',').filter_map(weekday) {
        first = Some(first.map_or(day, |prior: u32| prior.min(day)));
        if day > current {
            next = Some(next.map_or(day, |prior: u32| prior.min(day)));
        }
    }
    if let Some(next) = next {
        return f64::from(next - current);
    }
    let Some(first) = first else {
        return interval * 7.0;
    };
    f64::from(7 - current + first)
        + if interval > 1.0 {
            (interval - 1.0) * 7.0
        } else {
            0.0
        }
}

pub struct Advance {
    pub date: String,
    /// 按月、按年推进时目标月份的最后一天，JS 用它判断要不要收到月底
    pub month_end: Option<String>,
}

fn wall_time(date: NaiveDateTime, shift: i64) -> String {
    let year = i64::from(date.year()) + shift;
    let year = if (0..=9999).contains(&year) {
        format!("{year:04}")
    } else {
        format!("{year:+07}")
    };
    format!("{year}{}", date.format("-%m-%dT%H:%M:%S"))
}

/// 按本地钟点推进，不管时区；落在夏令时空档里的时间由 JS 的 Date 换算
pub fn next_due_date(date: &str, repeat_type: &str, interval: f64, days: &str) -> Option<Advance> {
    let year_end = date.get(1..)?.find('-')? + 1;
    let year: i64 = date[..year_end].parse().ok()?;
    // 公历每 400 年一轮回，星期也一样；先换到 chrono 能表示的年份再算
    let base_year = 2000 + year.rem_euclid(400);
    let date = NaiveDateTime::parse_from_str(
        &format!("{base_year}{}", &date[year_end..]),
        "%Y-%m-%dT%H:%M:%S",
    )
    .ok()?;
    let (date, shift, month_end) = match repeat_type {
        "monthly" | "yearly" => {
            let months = if repeat_type == "yearly" {
                interval * 12.0
            } else {
                interval
            };
            if !(-7_000_000.0..=7_000_000.0).contains(&months) {
                return None;
            }
            if months == 0.0 {
                return Some(Advance {
                    date: wall_time(date, year - base_year),
                    month_end: None,
                });
            }
            let month = (f64::from(date.month0()) + months + 1.0).trunc() as i64 - 1;
            let target_year = base_year + month.div_euclid(12);
            let month = month.rem_euclid(12) as u32 + 1;
            let mapped_year = 2000 + target_year.rem_euclid(400);
            let end = NaiveDate::from_ymd_opt(mapped_year as i32, month, 1)?
                .checked_add_months(chrono::Months::new(1))?
                .pred_opt()?;
            let target = end
                .with_day(date.day().min(end.day()))?
                .and_time(date.time());
            let shift = year + target_year - base_year - mapped_year;
            let month_end = wall_time(end.and_time(date.time()), shift);
            (target, shift, Some(month_end))
        }
        "daily" | "custom" | "weekly" => {
            let amount = if repeat_type == "weekly" {
                weekly_days(date.date(), days, interval)
            } else {
                interval
            };
            if !(-201_000_000.0..=201_000_000.0).contains(&amount) {
                return None;
            }
            let offset = (f64::from(date.day()) + amount).trunc() as i64 - i64::from(date.day());
            let target = date.checked_add_signed(TimeDelta::days(offset.rem_euclid(CYCLE_DAYS)))?;
            (
                target,
                year - base_year + 400 * offset.div_euclid(CYCLE_DAYS),
                None,
            )
        }
        _ => return None,
    };
    Some(Advance {
        date: wall_time(date, shift),
        month_end,
    })
}
