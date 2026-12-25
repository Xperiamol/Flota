"""Rebuild the pinned retrieval tables with Python's Unicode 13.0.0 data."""
import json
from pathlib import Path
import unicodedata as u

assert u.unidata_version == "13.0.0"
decomposition, folding, combining, composition = {}, {}, {}, {}
ranges = []
for cp in range(0x110000):
    char = chr(cp)
    category = u.category(char)
    if category in ("Cn", "Cs"):
        continue
    if not 0xAC00 <= cp <= 0xD7A3:  # Hangul decomposes algorithmically.
        expanded = u.normalize("NFKD", char)
        if expanded != char:
            decomposition[cp] = expanded
    folded = char.casefold()
    if folded != char:
        folding[cp] = folded
    if u.combining(char):
        combining[cp] = u.combining(char)
    canonical = u.decomposition(char).split()
    if len(canonical) == 2 and not canonical[0].startswith("<"):
        first, second = (int(part, 16) for part in canonical)
        if u.normalize("NFC", chr(first) + chr(second)) == char:
            composition[f"{first},{second}"] = cp
    name = u.name(char, "")
    if (name.startswith(("CJK UNIFIED IDEOGRAPH", "CJK COMPATIBILITY IDEOGRAPH",
                         "HIRAGANA LETTER", "KATAKANA LETTER"))
            or cp in (0x3005, 0x3007, 0x303B, 0x309D, 0x309E,
                      0x30FC, 0x30FD, 0x30FE) or 0x31F0 <= cp <= 0x31FF):
        kind = "cjk"
    elif category.startswith("L") or category == "Nd":
        kind = "word"
    elif category.startswith("M"):
        kind = "mark"
    else:
        continue
    if ranges and ranges[-1][2] == kind and ranges[-1][1] + 1 == cp:
        ranges[-1][1] = cp
    else:
        ranges.append([cp, cp, kind])

tables = dict(version=u.unidata_version, decomposition=decomposition, folding=folding,
              combining=combining, composition=composition, ranges=ranges)
target = Path(__file__).resolve().parents[2] / "native/flota-core/src/retrieval/unicode-13.json"
target.write_text(json.dumps(tables, ensure_ascii=True, separators=(",", ":")) + "\n")
