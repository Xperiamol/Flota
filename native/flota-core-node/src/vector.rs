use flota_core::retrieval::vector::{quantize, VectorIndex as Index};
use napi::bindgen_prelude::{Buffer, Float32Array};
use napi::{Error, Result};
use napi_derive::napi;

#[napi(catch_unwind, ts_return_type = "Buffer | null")]
pub fn quantize_vector(vector: Float32Array) -> Option<Buffer> {
    quantize(&vector).map(|bytes| {
        bytes
            .into_iter()
            .map(|byte| byte as u8)
            .collect::<Vec<_>>()
            .into()
    })
}

#[napi(object)]
pub struct VectorHit {
    pub id: i64,
    pub score: f64,
}

#[napi]
pub struct VectorIndex {
    dimensions: usize,
    index: Index,
}

#[napi]
impl VectorIndex {
    #[napi(constructor, catch_unwind)]
    pub fn new(dimensions: u32) -> Result<Self> {
        if dimensions == 0 {
            return Err(Error::from_reason("dimensions must be positive"));
        }
        let dimensions = dimensions as usize;
        Ok(Self {
            dimensions,
            index: Index::new(dimensions),
        })
    }

    #[napi(catch_unwind)]
    pub fn insert(&mut self, ids: Vec<i64>, vectors: Buffer) -> Result<()> {
        if ids.len().checked_mul(self.dimensions) != Some(vectors.len()) {
            return Err(Error::from_reason(
                "vector buffer length does not match IDs and dimensions",
            ));
        }
        let mut signed = Vec::with_capacity(self.dimensions);
        for (id, bytes) in ids.into_iter().zip(vectors.chunks_exact(self.dimensions)) {
            signed.clear();
            signed.extend(bytes.iter().map(|&byte| byte as i8));
            self.index.insert(id, &signed);
        }
        Ok(())
    }

    #[napi(catch_unwind)]
    pub fn remove(&mut self, ids: Vec<i64>) {
        for id in ids {
            self.index.remove(id);
        }
    }

    #[napi(getter, catch_unwind)]
    pub fn size(&self) -> u32 {
        self.index.len() as u32
    }

    #[napi(catch_unwind)]
    pub fn search(&self, vector: Float32Array, limit: u32, floor: f64) -> Vec<VectorHit> {
        self.index
            .search(&vector, limit as usize, floor)
            .into_iter()
            .map(|(id, score)| VectorHit { id, score })
            .collect()
    }
}
