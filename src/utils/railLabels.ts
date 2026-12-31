const leadingDecoration = /^[^\p{L}\p{N}\p{Extended_Pictographic}\p{Emoji_Presentation}]+/u

export function railLabels(titles) {
  const characters = titles.map(title => Array.from(title.replace(leadingDecoration, '').trimEnd()))
  const groups = new Map()
  for (const chars of characters) {
    if (chars.length === 0) continue
    const group = groups.get(chars[0]) ?? []
    group.push(chars)
    groups.set(chars[0], group)
  }

  return characters.map(chars => {
    const first = chars[0]
    if (!first) return '·'

    const group = groups.get(first)
    if (group.length === 1) return first
    const title = chars.join('')
    const firstNonSpace = chars.find((char, index) => index > 0 && /\S/u.test(char))
    if (group.some(other => other !== chars && other.join('') === title)) {
      return first + (firstNonSpace ?? '')
    }

    // 三篇以上同组时，最早的分歧可能只能区分其中一部分。
    const distinct = chars.find((char, index) =>
      index > 0 && /\S/u.test(char) && group.every(other => other === chars || other[index] !== char)
    )
    const differing = distinct ?? chars.find((char, index) =>
      index > 0 && /\S/u.test(char) && group.some(other => other[index] !== char)
    )
    return first + (differing ?? firstNonSpace ?? '')
  })
}
