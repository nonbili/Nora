import type { WatchPost } from './types'

const normalize = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim()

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
const isWordChar = (char: string | undefined) =>
  char !== undefined && (/[\d_]/.test(char) || char.toLowerCase() !== char.toUpperCase())

const includesKeyword = (text: string, keyword: string) => {
  const boundBefore = isWordChar(keyword[0])
  const boundAfter = isWordChar(keyword[keyword.length - 1])
  for (let at = text.indexOf(keyword); at !== -1; at = text.indexOf(keyword, at + 1)) {
    if (boundBefore && isWordChar(text[at - 1])) continue
    if (boundAfter && isWordChar(text[at + keyword.length])) continue
    return true
  }
  return false
}

/** Tells whether a post, or the one it quotes, has one of the keywords: as whole words, in any case. */
export const keywordMatcher = (keywords: string[]) => {
  const wanted = keywords.map(normalize).filter(Boolean)
  return (post: Pick<WatchPost, 'text'> & { quote?: { text?: string } }) => {
    if (!wanted.length) return false
    const texts = [post.text, post.quote?.text].filter(Boolean).map((text) => normalize(text!))
    return wanted.some((keyword) => texts.some((text) => includesKeyword(text, keyword)))
  }
}
