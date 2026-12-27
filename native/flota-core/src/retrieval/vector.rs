//! 笔记向量索引：每个维度压成一个字节，两万个片段约 8 MB，扫一遍只要几毫秒。
use std::collections::HashMap;

/// 归一化后压成 -127..=127；全零或含非数字的向量没有方向，返回 None
pub fn quantize(vector: &[f32]) -> Option<Vec<i8>> {
    let length = vector
        .iter()
        .map(|&x| f64::from(x).powi(2))
        .sum::<f64>()
        .sqrt();
    if !length.is_finite() || length == 0.0 {
        return None;
    }
    let quantized: Vec<i8> = vector
        .iter()
        .map(|&x| (f64::from(x) / length * 127.0).round() as i8)
        .collect();
    quantized
        .iter()
        .any(|&value| value != 0)
        .then_some(quantized)
}

fn dot(a: &[i8], b: &[i8]) -> i64 {
    a.iter()
        .zip(b)
        .map(|(&x, &y)| i64::from(x) * i64::from(y))
        .sum()
}

fn length(vector: &[i8]) -> f64 {
    (dot(vector, vector) as f64).sqrt()
}

pub struct VectorIndex {
    dimensions: usize,
    ids: Vec<i64>,
    lengths: Vec<f64>,
    data: Vec<i8>,
    slots: HashMap<i64, usize>,
}

impl VectorIndex {
    pub fn new(dimensions: usize) -> Self {
        Self {
            dimensions,
            ids: Vec::new(),
            lengths: Vec::new(),
            data: Vec::new(),
            slots: HashMap::new(),
        }
    }

    pub fn len(&self) -> usize {
        self.ids.len()
    }

    pub fn is_empty(&self) -> bool {
        self.ids.is_empty()
    }

    /// 同一个编号再次写入会替换旧向量；维度不符或全零的不收
    pub fn insert(&mut self, id: i64, vector: &[i8]) -> bool {
        if vector.len() != self.dimensions {
            return false;
        }
        let size = length(vector);
        if size == 0.0 {
            return false;
        }
        match self.slots.get(&id) {
            Some(&slot) => {
                let start = slot * self.dimensions;
                self.data[start..start + self.dimensions].copy_from_slice(vector);
                self.lengths[slot] = size;
            }
            None => {
                self.slots.insert(id, self.ids.len());
                self.ids.push(id);
                self.lengths.push(size);
                self.data.extend_from_slice(vector);
            }
        }
        true
    }

    pub fn remove(&mut self, id: i64) -> bool {
        let Some(slot) = self.slots.remove(&id) else {
            return false;
        };
        let last = self.ids.len() - 1;
        self.ids.swap_remove(slot);
        self.lengths.swap_remove(slot);
        if slot != last {
            let from = last * self.dimensions;
            self.data
                .copy_within(from..from + self.dimensions, slot * self.dimensions);
            self.slots.insert(self.ids[slot], slot);
        }
        self.data.truncate(last * self.dimensions);
        true
    }

    /// 余弦相似度不低于 floor 的前 limit 个，从高到低；同分按编号排，结果稳定
    pub fn search(&self, query: &[f32], limit: usize, floor: f64) -> Vec<(i64, f64)> {
        if query.len() != self.dimensions {
            return Vec::new();
        }
        let Some(query) = quantize(query) else {
            return Vec::new();
        };
        let size = length(&query);
        let mut hits: Vec<_> = self
            .data
            .chunks_exact(self.dimensions.max(1))
            .zip(self.ids.iter().zip(&self.lengths))
            .map(|(vector, (&id, &other))| (id, dot(&query, vector) as f64 / (size * other)))
            .filter(|&(_, score)| score >= floor)
            .collect();
        hits.sort_unstable_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
        hits.truncate(limit);
        hits
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn index(rows: &[(i64, [f32; 3])]) -> VectorIndex {
        let mut index = VectorIndex::new(3);
        for (id, vector) in rows {
            assert!(index.insert(*id, &quantize(vector).unwrap()));
        }
        index
    }

    #[test]
    fn ranks_by_direction_and_applies_the_floor() {
        let index = index(&[
            (1, [1.0, 0.0, 0.0]),
            (2, [5.0, 5.0, 0.0]),
            (3, [0.0, 0.0, 2.0]),
            (4, [-1.0, 0.0, 0.0]),
        ]);
        let hits = index.search(&[10.0, 0.0, 0.0], 10, 0.3);
        assert_eq!(hits.iter().map(|hit| hit.0).collect::<Vec<_>>(), [1, 2]);
        assert!((hits[0].1 - 1.0).abs() < 0.01);
        assert!((hits[1].1 - 0.707).abs() < 0.01);
        assert_eq!(index.search(&[1.0, 0.0, 0.0], 1, 0.3).len(), 1);
    }

    #[test]
    fn equal_scores_are_ordered_by_id() {
        let index = index(&[(9, [1.0, 0.0, 0.0]), (2, [1.0, 0.0, 0.0])]);
        let hits = index.search(&[1.0, 0.0, 0.0], 5, 0.0);
        assert_eq!(hits.iter().map(|hit| hit.0).collect::<Vec<_>>(), [2, 9]);
    }

    #[test]
    fn replaces_and_removes_from_any_position() {
        let mut index = index(&[
            (1, [1.0, 0.0, 0.0]),
            (2, [0.0, 1.0, 0.0]),
            (3, [0.0, 0.0, 1.0]),
        ]);
        assert!(index.remove(1));
        assert!(!index.remove(1));
        assert_eq!(index.search(&[0.0, 0.0, 1.0], 5, 0.5)[0].0, 3);
        assert_eq!(index.search(&[0.0, 1.0, 0.0], 5, 0.5)[0].0, 2);
        assert!(index.insert(3, &quantize(&[1.0, 0.0, 0.0]).unwrap()));
        assert_eq!(index.len(), 2);
        assert_eq!(index.search(&[1.0, 0.0, 0.0], 5, 0.5)[0].0, 3);
        assert!(index.remove(3) && index.remove(2) && index.is_empty());
        assert!(index.search(&[1.0, 0.0, 0.0], 5, 0.0).is_empty());
    }

    #[test]
    fn rejects_unusable_vectors() {
        assert!(quantize(&[0.0, 0.0]).is_none());
        assert!(quantize(&[f32::NAN, 1.0]).is_none());
        assert!(quantize(&[]).is_none());
        let mut index = index(&[(1, [1.0, 0.0, 0.0])]);
        assert!(!index.insert(2, &[1, 2]));
        assert!(!index.insert(2, &[0, 0, 0]));
        assert!(index.search(&[1.0, 0.0], 5, 0.0).is_empty());
        assert!(index.search(&[0.0; 3], 5, 0.0).is_empty());
    }
}
