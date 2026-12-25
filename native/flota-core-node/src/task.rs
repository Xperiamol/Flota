use napi::bindgen_prelude::*;

/// 在后台线程执行一次的任务，不占用主线程；panic 会变成被拒绝的 Promise
pub struct Background<T>(Option<Box<dyn FnOnce() -> Result<T> + Send>>);

impl<T> Background<T> {
    pub fn new(run: impl FnOnce() -> Result<T> + Send + 'static) -> AsyncTask<Self>
    where
        Self: napi::Task,
    {
        AsyncTask::new(Self(Some(Box::new(run))))
    }
}

impl<T: Send + ToNapiValue + TypeName + 'static> napi::Task for Background<T> {
    type Output = T;
    type JsValue = T;

    fn compute(&mut self) -> Result<T> {
        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let run = self
                .0
                .take()
                .ok_or_else(|| Error::from_reason("Task already ran"))?;
            run()
        }))
        .map_err(|_| Error::from_reason("Native task failed"))?
    }

    fn resolve(&mut self, _env: Env, output: T) -> Result<T> {
        Ok(output)
    }
}
