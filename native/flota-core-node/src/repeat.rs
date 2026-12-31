use napi_derive::napi;

#[napi(catch_unwind, js_name = "nextRepeatDueDate")]
pub fn next_repeat_due_date(
    date: String,
    repeat_type: String,
    interval: i64,
    days: String,
) -> Option<String> {
    flota_core::repeat::next_due_date(&date, &repeat_type, interval, &days)
}
