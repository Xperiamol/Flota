use flota_core::repeat;
use napi_derive::napi;

#[napi(object, object_from_js = false)]
pub struct RepeatAdvance {
    pub date: String,
    pub month_end: Option<String>,
}

#[napi(catch_unwind, js_name = "nextRepeatDueDate")]
pub fn next_repeat_due_date(
    date: String,
    repeat_type: String,
    interval: f64,
    days: String,
) -> Option<RepeatAdvance> {
    repeat::next_due_date(&date, &repeat_type, interval, &days).map(|next| RepeatAdvance {
        date: next.date,
        month_end: next.month_end,
    })
}
