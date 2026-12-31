export interface TextPart {
  text: string
  // The address the text links to, when it is one.
  url?: string
}

// An address ends at a space, and at what is written right after it without one: Chinese, Japanese
// or Korean text, an emoji, a dash, an invisible mark, or the "…" of a text cut short.
const LINK =
  /(?<![a-z0-9_@./])(?:https?:\/\/|www\.)[^\s<>"“”«»…—\u200b-\u200f\u2060-\u206f\ufe0f\u{1f1e6}-\u{1f1ff}\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef\p{Extended_Pictographic}]+/giu

const LINK_HOST = /^(?:https?:\/\/)?[^/?#]+\.[^/?#.]+/i

const MAX_LABEL_LENGTH = 40

const count = (text: string, char: string) => text.split(char).length - 1

/** An address without the punctuation of the sentence it is in; a bracket stays when it was opened in it. */
const trimLink = (link: string) => {
  let end = link.length
  for (; end > 0; end--) {
    const last = link[end - 1]
    if (/[.,;:!?'’*]/.test(last)) continue
    const open = last === ')' ? '(' : last === ']' ? '[' : last === '}' ? '{' : undefined
    const kept = link.slice(0, end)
    if (!open || count(kept, last) <= count(kept, open)) break
  }
  return link.slice(0, end)
}

/**
 * An address a site tells apart from the text, to be put in it: what is not ASCII is escaped, for
 * the link not to end there.
 */
export const escapeLink = (url: string) =>
  url.replace(/[^\x00-\x7f]+/g, (part) => {
    try {
      return encodeURIComponent(part)
    } catch {
      return part
    }
  })

// What escapeLink and the sites escape, as it reads.
const unescapeLabel = (url: string) =>
  url.replace(/(?:%[89a-f][0-9a-f])+/gi, (part) => {
    try {
      return decodeURIComponent(part)
    } catch {
      return part
    }
  })

/** A link as the sites show it: without its scheme, and cut short when it is long. */
export const linkLabel = (url: string) => {
  const label = unescapeLabel(url).replace(/^https?:\/\/(?:www\.)?/i, '').replace(/^([^/?#]+)\/$/, '$1')
  return label.length > MAX_LABEL_LENGTH ? `${label.slice(0, MAX_LABEL_LENGTH - 1)}…` : label
}

/** The text of a post in parts: its links, and what is between them. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = []
  let from = 0
  for (const match of text.matchAll(LINK)) {
    const link = trimLink(match[0])
    // One cut short leads nowhere.
    if (!LINK_HOST.test(link) || text[match.index + match[0].length] === '…') continue
    if (match.index > from) parts.push({ text: text.slice(from, match.index) })
    const url = /^www\./i.test(link) ? `https://${link}` : link
    parts.push({ text: linkLabel(url), url })
    from = match.index + link.length
  }
  if (from < text.length) parts.push({ text: text.slice(from) })
  return parts
}

/** Where a link of Threads or Facebook leads, which go through a page of theirs that counts it. */
export const unwrapMetaLink = (url: string) => {
  const target = url.match(/^https?:\/\/lm?\.(?:facebook|threads|instagram)\.com\/(?:l\.php)?\?(?:[^#]*&)?u=([^&#]+)/i)?.[1]
  if (!target) return escapeLink(url)
  try {
    return escapeLink(decodeURIComponent(target))
  } catch {
    return escapeLink(url)
  }
}

/** A post's text with the link its card is of, unless the text has a link already. */
export const withCardLink = (text: string, link: string | undefined) =>
  link && /^https?:\/\//i.test(link) && !splitLinks(text).some((part) => part.url) ? [text, link].filter(Boolean).join('\n') : text
