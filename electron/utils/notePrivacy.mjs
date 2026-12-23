export const vaultPrefix = 'FLOTA-LOCK-1:'

export const isLockedContent = content => typeof content === 'string' && content.startsWith(vaultPrefix)
export const isLockedNote = note => isLockedContent(note?.content)
export const unlockedNoteSqlFor = column => `substr(${column}, 1, ${vaultPrefix.length}) <> '${vaultPrefix}'`
export const unlockedNoteSql = unlockedNoteSqlFor('content')

export function redactLockedNoteLinks(text, isLockedReference) {
  if (typeof text !== 'string' || !text.includes('app://note/')) return text
  const locked = ref => {
    let id
    try { id = decodeURIComponent(ref) } catch { return false }
    return isLockedReference(id)
  }
  return text.replace(/\[(?:\\.|[^\]\\\n])*\]\((<?app:\/\/note\/([^\s)>]+)>?)\)/g,
    (match, href, ref) => locked(ref) ? `[来源笔记](${href})` : match)
    .replace(/(<a\b[^>]*?\bhref=["']app:\/\/note\/([^\s"'>]+)["'][^>]*>)[\s\S]*?(<\/a>)/gi,
      (match, start, ref, end) => locked(ref) ? `${start}来源笔记${end}` : match)
}
