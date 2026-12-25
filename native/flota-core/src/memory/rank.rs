use regex::Regex;
use std::collections::HashSet;
use std::sync::LazyLock;

static LATIN: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[a-z0-9][a-z0-9_.-]+").unwrap());
static CJK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\u{3400}-\u{9fff}\u{f900}-\u{faff}]+").unwrap());
// ECMAScript \s includes the BOM and excludes U+0085.
static IGNORED: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\t-\r\p{Zs}\u{2028}\u{2029}\u{feff}\p{P}\p{S}]+").unwrap());

pub fn keyword_terms(text: &str) -> Vec<String> {
    let lower = text.to_lowercase();
    let latin = LATIN.find_iter(&lower).map(|word| word.as_str());
    let cjk = CJK.find_iter(&lower).flat_map(|run| bigrams(run.as_str()));

    let mut seen = HashSet::new();
    latin
        .chain(cjk)
        .filter(|term| seen.insert(*term))
        .take(48)
        .map(str::to_owned)
        .collect()
}

fn norm(vector: &[f32]) -> f64 {
    vector
        .iter()
        .map(|&value| f64::from(value).powi(2))
        .sum::<f64>()
        .sqrt()
}

fn cosine(vector: &[f32], vector_norm: f64, other: &[f32]) -> f64 {
    let denominator = vector_norm * norm(other);
    if denominator == 0.0 {
        return 0.0;
    }
    let dot: f64 = vector
        .iter()
        .zip(other)
        .map(|(&a, &b)| f64::from(a) * f64::from(b))
        .sum();
    dot / denominator
}

pub struct Query {
    terms: Vec<String>,
    vector: Vec<f32>,
    floor: f64,
    vector_weight: f64,
    vector_norm: f64,
}

impl Query {
    pub fn new(text: &str, vector: Vec<f32>, floor: f64, vector_weight: f64) -> Self {
        let vector_norm = norm(&vector);
        Self {
            terms: keyword_terms(text),
            vector,
            floor,
            vector_weight,
            vector_norm,
        }
    }
}

pub fn relevance(query: &Query, content: &str, vector: Option<&[f32]>) -> f64 {
    let vec_rel = vector
        .filter(|vector| vector.len() == query.vector.len())
        .map_or(0.0, |vector| {
            let cos = cosine(&query.vector, query.vector_norm, vector);
            ((cos - query.floor) / (1.0 - query.floor)).clamp(0.0, 1.0) * query.vector_weight
        });
    if vec_rel.is_nan() {
        return vec_rel;
    }

    let kw_rel = if query.terms.is_empty() {
        0.0
    } else {
        let lower = content.to_lowercase();
        let hits = query
            .terms
            .iter()
            .filter(|term| lower.contains(term.as_str()))
            .count();
        hits as f64 / query.terms.len() as f64
    };
    (vec_rel.max(kw_rel) + 0.2 * vec_rel.min(kw_rel)).min(1.0)
}

fn normalize(text: &str) -> String {
    IGNORED.replace_all(&text.to_lowercase(), "").into_owned()
}

fn bigrams(text: &str) -> impl Iterator<Item = &str> {
    let ends = text
        .char_indices()
        .skip(1)
        .map(|(start, c)| start + c.len_utf8());
    let singleton = text
        .chars()
        .next()
        .filter(|c| c.len_utf8() == text.len())
        .map(char::len_utf8);
    text.char_indices()
        .zip(ends.chain(singleton))
        .map(|((start, _), end)| &text[start..end])
}

fn jaccard(a: &HashSet<&str>, b: &HashSet<&str>) -> f64 {
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    let intersection = a.intersection(b).count();
    intersection as f64 / (a.len() + b.len() - intersection) as f64
}

#[derive(Debug, PartialEq)]
pub struct Duplicate {
    pub index: usize,
    pub score: f64,
    pub exact: bool,
}

pub fn find_duplicate<'a>(
    content: &str,
    vector: &[f32],
    rows: impl Iterator<Item = (&'a str, Option<&'a [f32]>)>,
    vector_min: f64,
    bigram_min: f64,
) -> Option<Duplicate> {
    let normalized = normalize(content);
    let grams = bigrams(&normalized).collect();
    let vector_norm = norm(vector);

    for (index, (text, other)) in rows.enumerate() {
        let text = normalize(text);
        if text == normalized {
            return Some(Duplicate {
                index,
                score: 1.0,
                exact: true,
            });
        }

        if let Some(other) = other.filter(|other| other.len() == vector.len()) {
            let score = cosine(vector, vector_norm, other);
            if score >= vector_min && jaccard(&grams, &bigrams(&text).collect()) >= bigram_min {
                return Some(Duplicate {
                    index,
                    score,
                    exact: false,
                });
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chinese_bigrams_overlap_and_keep_compatibility_characters() {
        assert_eq!(keyword_terms("茶葉茶葉 豈㐀"), ["茶葉", "葉茶", "豈㐀"]);
    }

    #[test]
    fn mixed_terms_put_ascii_runs_first() {
        assert_eq!(
            keyword_terms("中文 A _API.v2 api.V2 x 42- test_case"),
            ["api.v2", "42-", "test_case", "中文",]
        );
    }

    #[test]
    fn single_cjk_characters_are_terms() {
        assert_eq!(keyword_terms("a 茶。茶、水"), ["茶", "水"]);
    }

    #[test]
    fn caps_unique_terms_at_48() {
        let text = (0..52)
            .map(|i| format!("term{i}"))
            .collect::<Vec<_>>()
            .join(" ");
        let terms = keyword_terms(&format!("term0 {text} 咖啡"));
        assert_eq!(terms.len(), 48);
        assert_eq!(terms[47], "term47");
    }

    #[test]
    fn relevance_combines_cosine_and_shared_terms() {
        let query = Query::new("coffee beans", vec![1.0, 0.0], 0.5, 0.5);
        assert_eq!(relevance(&query, "COFFEE", Some(&[1.0, 0.0])), 0.6);
    }

    #[test]
    fn zero_vector_has_zero_cosine() {
        let query = Query::new("", vec![0.0, 0.0], 0.5, 1.0);
        assert_eq!(relevance(&query, "anything", Some(&[1.0, 0.0])), 0.0);
    }

    #[test]
    fn mismatched_lengths_do_not_affect_keyword_relevance() {
        let query = Query::new("green tea", vec![1.0, 0.0], 0.5, 1.0);
        assert_eq!(relevance(&query, "Tea", Some(&[1.0])), 0.5);
        assert_eq!(relevance(&query, "Tea", Some(&[1.0, 0.0, 0.0])), 0.5);
    }

    #[test]
    fn exact_duplicates_ignore_case_symbols_punctuation_and_js_whitespace() {
        let rows = [("  CAFÉ–茶 +\u{feff}", None)];
        assert_eq!(
            find_duplicate("café茶", &[], rows.into_iter(), 0.9, 0.6),
            Some(Duplicate {
                index: 0,
                score: 1.0,
                exact: true
            }),
        );
    }

    #[test]
    fn earlier_near_match_wins_and_different_facts_are_skipped() {
        let vector = [1.0];
        let rows = ["我喜歡跑步", "我喜歡喝無糖冰咖啡呢", "我喜歡喝無糖冰咖啡"];
        let rows = rows.into_iter().map(|text| (text, Some(vector.as_slice())));
        assert_eq!(
            find_duplicate("我喜歡喝無糖冰咖啡", &vector, rows, 0.9, 0.6),
            Some(Duplicate {
                index: 1,
                score: 1.0,
                exact: false
            }),
        );
    }
}
