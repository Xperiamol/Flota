// 笔记字数：中日韩按字算，西文按词算，不计 Markdown 记号
const getPlainTextForWordStats = (content = '') => String(content || '')
  // wiki link 按可见文本统计：[[Title|Alias]] 计 Alias，[[Title#A]] 计 Title。
  .replace(/!?\[\[([^\]\n]+?)\]\]/g, (_m, inner) => {
    const [targetPart, aliasPart] = String(inner || '').split('|')
    return ` ${String(aliasPart || targetPart || '').split('#')[0]} `
  })
  .replace(/```[^\n]*\n?/g, ' ')
  .replace(/```/g, ' ')
  .replace(/!\[[^\]]*]\([^)]+\)/g, ' ')
  .replace(/\[([^\]]+)]\([^)]+\)/g, ' $1 ')
  .replace(/<!--[\s\S]*?-->/g, ' ')
  // 只认真正的标签：正文里的「< 600ms」到后面引用块的「>」之间都是字
  .replace(/<\/?[a-zA-Z][^>\n]*>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&(?:amp|lt|gt|quot|#39);/g, ' ')
  .replace(/[#>*_`~|=\-[\](){},.:;!?，。！？、；：“”"'《》「」『』]/g, ' ')

export const countEditorWords = (content = '') => {
  const raw = String(content || '')
  const plain = getPlainTextForWordStats(raw)
  const latinWords = plain.match(/\p{Script=Latin}+(?:[-']\p{Script=Latin}+)*/gu) || []
  const digits = plain.match(/\p{Number}/gu) || []
  const cjkChars = plain.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []
  const emoji = plain.match(/\p{Extended_Pictographic}/gu) || []

  return {
    wordCount: latinWords.length + digits.length + cjkChars.length + emoji.length,
    charCount: Array.from(raw).length,
  }
}
