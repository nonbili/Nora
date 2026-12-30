import type { WatchPost } from './types'

const normalize = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    // Lowercasing the Turkish İ leaves its dot behind as a mark of its own.
    .replace(/i\u0307/g, 'i')
    // What NFC leaves apart from a Cyrillic letter is a stress mark, not another letter as in й or ќ.
    .replace(/(\p{Script=Cyrillic})[\u0300\u0301]/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** A keyword as it is kept: as typed, but for the space around and inside it. */
export const cleanKeyword = (value: string) => value.replace(/\s+/g, ' ').trim()

/** Adds a keyword, unless one that matches the same is there. */
export const addKeyword = (keywords: string[], value: string) => {
  const keyword = cleanKeyword(value)
  if (!keyword || keywords.some((current) => normalize(current) === normalize(keyword))) return keywords
  return [...keywords, keyword]
}

// Letters with a case, as Latin, Greek and Cyrillic ones, and digits make words set apart by
// spaces. Others, as in Chinese, Japanese or Thai, are written on without them.
// Symbols made of letters, as 🅱 and ℹ, are not part of a word.
const wordChar = /(?![\p{So}ℹ])[\p{Cased}\d_]/u
// Variation selectors and the keycap mark end an emoji or a symbol, and do not change a letter.
const mark = /(?![\ufe0e\ufe0f\u20e3])\p{M}/u

const charAt = (text: string, offset: number) => {
  const point = text.codePointAt(offset)
  return point === undefined ? '' : String.fromCodePoint(point)
}

const wordBefore = (text: string, end: number) => {
  while (end > 0) {
    const last = text.charCodeAt(--end)
    const first = text.charCodeAt(end - 1)
    if (last >= 0xdc00 && last <= 0xdfff && first >= 0xd800 && first <= 0xdbff) end--
    const char = charAt(text, end)
    if (!mark.test(char)) return wordChar.test(char)
  }
  return false
}

const includesKeyword = (text: string, keyword: string) => {
  const boundBefore = wordChar.test(charAt(keyword, 0))
  const boundAfter = wordBefore(keyword, keyword.length)
  for (let at = text.indexOf(keyword); at !== -1; at = text.indexOf(keyword, at + 1)) {
    if (boundBefore && wordBefore(text, at)) continue
    const next = charAt(text, at + keyword.length)
    if (boundAfter && (wordChar.test(next) || mark.test(next))) continue
    return true
  }
  return false
}

/** Tells whether a post, its title included, or the one it quotes, has one of the keywords: as whole words, in any case. */
export const keywordMatcher = (keywords: string[]) => {
  const wanted = keywords.map(normalize).filter(Boolean)
  return (post: Pick<WatchPost, 'text' | 'title'> & { quote?: { text?: string } }) => {
    if (!wanted.length) return false
    const texts = [post.title, post.text, post.quote?.text].filter(Boolean).map((text) => normalize(text!))
    return wanted.some((keyword) => texts.some((text) => includesKeyword(text, keyword)))
  }
}
