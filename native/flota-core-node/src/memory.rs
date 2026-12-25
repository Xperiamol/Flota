use flota_core::memory::rank;
use napi::bindgen_prelude::{Buffer, Float32Array};
use napi::{Error, Result};
use napi_derive::napi;

#[napi(object)]
pub struct RankQuery {
    pub text: String,
    pub vector: Float32Array,
    pub floor: f64,
    pub vector_weight: f64,
}

#[napi(object)]
pub struct DuplicateMemory {
    pub index: u32,
    pub score: f64,
    pub exact: bool,
}

#[allow(unknown_lints, clippy::chunks_exact_to_as_chunks)]
fn decode_vector(buffer: Buffer) -> Option<Vec<f32>> {
    let chunks = buffer.chunks_exact(4);
    chunks.remainder().is_empty().then(|| {
        chunks
            .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
            .collect()
    })
}

#[napi(catch_unwind, js_name = "rankMemories")]
pub fn rank_memories(
    query: RankQuery,
    contents: Vec<String>,
    vectors: Vec<Option<Buffer>>,
) -> Result<Vec<f64>> {
    if contents.len() != vectors.len() {
        return Err(Error::from_reason(
            "contents and vectors must have equal lengths",
        ));
    }
    let query = rank::Query::new(
        &query.text,
        query.vector.to_vec(),
        query.floor,
        query.vector_weight,
    );

    Ok(contents
        .iter()
        .zip(vectors)
        .map(|(content, buffer)| {
            let vector = buffer.and_then(decode_vector);
            rank::relevance(&query, content, vector.as_deref())
        })
        .collect())
}

#[napi(
    catch_unwind,
    js_name = "findDuplicateMemory",
    ts_return_type = "DuplicateMemory | null"
)]
pub fn find_duplicate_memory(
    content: String,
    vector: Float32Array,
    contents: Vec<String>,
    vectors: Vec<Option<Buffer>>,
    vector_min: f64,
    bigram_min: f64,
) -> Result<Option<DuplicateMemory>> {
    if contents.len() != vectors.len() {
        return Err(Error::from_reason(
            "contents and vectors must have equal lengths",
        ));
    }
    let vectors: Vec<_> = vectors
        .into_iter()
        .map(|buffer| buffer.and_then(decode_vector))
        .collect();
    let rows = contents
        .iter()
        .zip(&vectors)
        .map(|(text, vector)| (text.as_str(), vector.as_deref()));

    Ok(
        rank::find_duplicate(&content, &vector, rows, vector_min, bigram_min).map(|found| {
            DuplicateMemory {
                index: found.index as u32,
                score: found.score,
                exact: found.exact,
            }
        }),
    )
}
