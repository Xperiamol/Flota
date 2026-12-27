pub mod chunk;
pub mod lexical;
pub mod query;
mod structure;
pub mod vector;

const JS_SPACE: &str = "\t \u{a0}\u{1680}\u{2000}\u{2001}\u{2002}\u{2003}\u{2004}\u{2005}\u{2006}\u{2007}\u{2008}\u{2009}\u{200a}\u{202f}\u{205f}\u{3000}\n\r\u{b}\u{c}\u{2028}\u{2029}\u{feff}";

fn js_space(c: char) -> bool {
    JS_SPACE.contains(c)
}

macro_rules! pattern {
    ($expr:expr) => {{
        static PATTERN: std::sync::OnceLock<regex::Regex> = std::sync::OnceLock::new();
        PATTERN.get_or_init(|| regex::Regex::new($expr).expect("valid retrieval pattern"))
    }};
}
use pattern;
