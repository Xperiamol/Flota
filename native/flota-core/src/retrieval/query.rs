use super::{
    js_space,
    lexical::{encode, lex, normalize},
    pattern,
};
use serde::Serialize;

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Query {
    pub literal: String,
    #[serde(rename = "match")]
    pub matches: String,
    pub terms: Vec<String>,
    pub phrases: Vec<String>,
    pub loose_terms: Vec<String>,
    pub exact: Vec<String>,
    pub fallback: Vec<String>,
}

fn insert<T: PartialEq>(items: &mut Vec<T>, item: T) {
    if !items.contains(&item) {
        items.push(item);
    }
}

impl Query {
    fn add(&mut self, tokens: Vec<String>, clauses: &mut Vec<String>) -> bool {
        let mut next = self.terms.clone();
        let clause = format!(
            "\"{}\"",
            tokens
                .iter()
                .map(|token| encode(token))
                .collect::<Vec<_>>()
                .join(" ")
        );
        for token in tokens {
            insert(&mut next, token);
        }
        if next.len() > 64 {
            return false;
        }
        self.terms = next;
        insert(clauses, clause);
        true
    }

    fn collect_phrases(&mut self, literal: &str, clauses: &mut Vec<String>) -> Vec<String> {
        let mut loose = Vec::new();
        for part in
            pattern!(r#""([^"]+)"|“([^”]+)”|「([^」]+)」|[^"“”「」]+"#).captures_iter(literal)
        {
            if let Some(phrase) = (1..=3).find_map(|i| part.get(i)) {
                let phrase = phrase.as_str();
                insert(&mut self.exact, phrase.into());
                self.phrases.push(phrase.into());
                let tokens = lex(phrase);
                if !tokens.is_empty() && tokens.iter().all(Option::is_some) {
                    self.add(tokens.into_iter().flatten().collect(), clauses);
                } else {
                    insert(&mut self.fallback, phrase.into());
                }
            } else {
                loose.extend(lex(&part[0]).into_iter().flatten());
            }
        }
        loose
    }
}

pub fn build_query(text: &str) -> Query {
    let literal: String = normalize(&text.chars().take(256).collect::<String>())
        .chars()
        .take(256)
        .collect();
    let literal = literal.trim_matches(js_space);
    let mut query = Query {
        literal: literal.into(),
        ..Query::default()
    };
    let mut clauses = Vec::new();
    let loose = query.collect_phrases(literal, &mut clauses);
    for token in &loose {
        if token.bytes().any(|b| b.is_ascii_digit())
            && token
                .bytes()
                .any(|b| matches!(b, b'a'..=b'z' | b'.' | b'_' | b'-'))
        {
            insert(&mut query.exact, token.clone());
        }
    }
    let short = literal.chars().count() <= 2;
    let filtered = |token: &str| {
        short
            || !matches!(
                token,
                "怎么" | "什么" | "如何" | "哪里" | "哪些" | "哪儿" | "是否" | "请问" | "怎样"
            )
    };
    let any_filtered = loose.iter().any(|token| filtered(token));
    for token in loose
        .into_iter()
        .filter(|token| !any_filtered || filtered(token))
    {
        if query.add(vec![token.clone()], &mut clauses) {
            insert(&mut query.loose_terms, encode(&token));
        }
    }
    if short && !literal.is_empty() {
        insert(&mut query.exact, literal.into());
    }
    if !literal.is_empty()
        && (clauses.is_empty()
            || literal.chars().count() == 1
            || pattern!(r"^[a-z0-9._-]{1,2}$").is_match(literal))
    {
        insert(&mut query.fallback, literal.into());
    }
    query.matches = clauses.join(" OR ");
    query
}
