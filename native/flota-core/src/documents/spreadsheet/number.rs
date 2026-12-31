//! JS 的数字转文字。Rust 自带的格式化在正中间时取偶数，JS 取绝对值大的一边，这里补上差别

/// 等同 `'' + value`
pub fn to_text(value: f64) -> String {
    ryu_js::Buffer::new().format(value).to_owned()
}

/// 等同 `(value | 0) === value`
pub fn is_int32(value: f64) -> bool {
    value.fract() == 0.0 && (-2_147_483_648.0..=2_147_483_647.0).contains(&value)
}

pub fn round(value: f64) -> f64 {
    let floor = value.floor();
    if value - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    }
}

/// `Math.floor(Math.log(value) * Math.LOG10E)`；V8 用的也是 fdlibm 的 log，在 1000 这类整数上误差相同
pub fn log10_floor(value: f64) -> f64 {
    (libm::log(value) * std::f64::consts::LOG10_E).floor()
}

/// 四舍五入到 `count` 位有效数字，返回（数字串，十进制指数）。value 是正数
fn significant(value: f64, count: usize) -> (String, i32) {
    let split = |text: String| {
        let (mantissa, exponent) = text.split_once('e').expect("exponent format");
        (
            mantissa.replace('.', ""),
            exponent.parse::<i32>().expect("exponent digits"),
        )
    };
    let (longer, exponent) = split(format!("{value:.count$e}"));
    // 只有下一位是 5 时才可能在正中间；f64 的精确十进制展开不超过 800 位有效数字
    let half = longer.ends_with('5')
        && split(format!("{value:.800e}")).0[longer.len()..]
            .bytes()
            .all(|digit| digit == b'0');
    if !half {
        return split(format!("{value:.*e}", count - 1));
    }
    let mut digits = longer.into_bytes();
    digits.pop();
    let carried = increment(&mut digits);
    digits.truncate(count);
    (
        String::from_utf8(digits).expect("ASCII digits"),
        exponent + i32::from(carried),
    )
}

/// 数字串加一；多出一位时返回 true
fn increment(digits: &mut Vec<u8>) -> bool {
    for digit in digits.iter_mut().rev() {
        if *digit == b'9' {
            *digit = b'0';
        } else {
            *digit += 1;
            return false;
        }
    }
    digits.insert(0, b'1');
    true
}

fn exponential(digits: &str, exponent: i32) -> String {
    let point = if digits.len() > 1 { "." } else { "" };
    format!("{}{point}{}e{exponent:+}", &digits[..1], &digits[1..])
}

fn signed(value: f64, format: impl Fn(f64) -> String) -> String {
    if value < 0.0 {
        format!("-{}", format(-value))
    } else {
        format(value)
    }
}

pub fn to_precision(value: f64, count: usize) -> String {
    signed(value, |value| {
        let (digits, exponent) = if value == 0.0 {
            ("0".repeat(count), 0)
        } else {
            significant(value, count)
        };
        if exponent < -6 || exponent >= count as i32 {
            return exponential(&digits, exponent);
        }
        if exponent < 0 {
            return format!("0.{}{digits}", "0".repeat(-exponent as usize - 1));
        }
        let whole = exponent as usize + 1;
        if whole == count {
            digits
        } else {
            format!("{}.{}", &digits[..whole], &digits[whole..])
        }
    })
}

pub fn to_exponential(value: f64, decimals: usize) -> String {
    signed(value, |value| {
        let (digits, exponent) = if value == 0.0 {
            ("0".repeat(decimals + 1), 0)
        } else {
            significant(value, decimals + 1)
        };
        exponential(&digits, exponent)
    })
}

pub fn to_fixed(value: f64, decimals: usize) -> String {
    signed(value, |value| {
        if value >= 1e21 {
            return to_text(value);
        }
        // 乘 2 的幂没有误差：结果是整数，说明十进制展开到下一位就结束了
        let half = (value * 2f64.powi(decimals as i32 + 1)).fract() == 0.0;
        let longer = format!("{value:.*}", decimals + 1);
        if !half || !longer.ends_with('5') {
            return format!("{value:.decimals$}");
        }
        let mut digits: Vec<u8> = longer.bytes().filter(|byte| *byte != b'.').collect();
        digits.pop();
        increment(&mut digits);
        let mut text = String::from_utf8(digits).expect("ASCII digits");
        if decimals > 0 {
            text.insert(text.len() - decimals, '.');
        }
        text
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn halves_round_away_from_zero_like_js() {
        assert_eq!(to_fixed(0.5, 0), "1");
        assert_eq!(to_fixed(2.5, 0), "3");
        assert_eq!(to_fixed(-2.5, 0), "-3");
        assert_eq!(to_fixed(9.5, 0), "10");
        assert_eq!(to_fixed(1.005, 2), "1.00");
        assert_eq!(to_fixed(0.125, 2), "0.13");
        assert_eq!(to_fixed(1e21, 2), "1e+21");
        assert_eq!(to_precision(2.5, 1), "3");
        assert_eq!(to_precision(99.5, 2), "1.0e+2");
        assert_eq!(to_precision(0.000001234, 3), "0.00000123");
        assert_eq!(to_precision(0.0000001234, 3), "1.23e-7");
        assert_eq!(to_exponential(12345.0, 2), "1.23e+4");
        assert_eq!(to_exponential(0.0, 2), "0.00e+0");
    }
}
