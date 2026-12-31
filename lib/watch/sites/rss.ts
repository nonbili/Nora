import * as cheerio from 'cheerio/slim'
import type { WatchFetchResult, WatchMedia } from '../types'

/** Reading a web feed, one of RSS, Atom and JSON Feed, whatever site it is of. */

// As many as the fewest posts that can be kept of a source: undated ones past those kept would come back as new.
const MAX_ITEMS = 50
// A feed can have its articles whole; the feed shows how they start.
const MAX_TEXT_LENGTH = 1000
const MAX_ID_LENGTH = 100
// A date further ahead than a clock can be off is not when it was posted, as that of an event.
const MAX_AHEAD_MS = 60 * 60 * 1000

type Post = WatchFetchResult['posts'][number]

/** What the three formats tell of an item, before it is made a post. */
interface FeedItem {
  id?: string
  url?: string
  title?: string
  text?: string
  // The HTML to look for a picture in when the item names none.
  html?: string
  date?: string
  cover?: string
  media: WatchMedia[]
}

const hash = (value: string) => {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

/** An address made whole with the page it is on; undefined when it is not one of the web. */
const webUrl = (value: unknown, base: string) => {
  if (typeof value !== 'string' || !value.trim()) return undefined
  try {
    const url = new URL(value.trim(), base)
    return /^https?:$/.test(url.protocol) ? url.toString() : undefined
  } catch {
    return undefined
  }
}

/** An address without the name and password it can have, which one made whole with a feed's takes from it. */
const withoutLogin = (value: string) => {
  try {
    const url = new URL(value)
    url.username = ''
    url.password = ''
    return url.toString()
  } catch {
    return value
  }
}

/** HTML as text, a link as it is shown; text without a tag keeps its own line breaks. */
const plainText = (value: string | undefined) => {
  if (!value) return ''
  const html = /<[a-z!/]/i.test(value)
    ? value
        .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
        .replace(/\s+/g, ' ')
        .replace(/<br\s*\/?>|<\/(?:li|tr)>/gi, '\n')
        .replace(/<\/(?:p|div|h[1-6]|blockquote|ul|ol|table|figure|pre)>/gi, '\n\n')
    : value
  return cheerio
    .load(html)
    .root()
    .text()
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const FORMATTING_TAG =
  /<\/?(?:a|abbr|b|br|cite|code|em|font|i|img|mark|p|q|s|small|span|strong|sub|sup|tt|u|wbr)(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/gi

/** A title in RSS, which does not tell text from HTML: only what formats it is taken for a tag, and not the <T> of Option<T>. */
const titleText = (value: string | undefined) =>
  value ? cheerio.load(value.replace(FORMATTING_TAG, '').replace(/</g, '&lt;')).root().text().trim() : ''

const shorten = (text: string) => {
  if (text.length <= MAX_TEXT_LENGTH) return text
  // Not within a character made of two.
  return `${text.slice(0, MAX_TEXT_LENGTH).replace(/[\ud800-\udbff]$/, '').trimEnd()}…`
}

const firstImage = (html: string | undefined, base: string) => {
  if (!html || !/<img\b/i.test(html)) return undefined
  const $ = cheerio.load(html)
  for (const image of $('img').toArray()) {
    // One a pixel large only counts who reads.
    if ($(image).attr('width') === '1' || $(image).attr('height') === '1') continue
    const url = webUrl($(image).attr('src'), base)
    if (url) return url
  }
  return undefined
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const ZONES: Record<string, number> = { EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7 }

/** A feed's date: RSS's, as loosely as feeds write it, or an ISO one. 0 when it can't be read. */
export function parseFeedDate(value: string | undefined): number {
  const date = value?.trim()
  if (!date) return 0
  const iso = date.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s]+(\d{2}:\d{2})(:\d{2})?(\.\d{1,3})?\d*\s*(?:([+-]\d{2}):?(\d{2}))?)?/i)
  if (iso) {
    const [, day, time = '00:00', seconds = ':00', fraction = '', offsetHours, offsetMinutes] = iso
    // One without a zone is taken as UTC, as is one that names it.
    return Date.parse(`${day}T${time}${seconds}${fraction}${offsetHours ? `${offsetHours}:${offsetMinutes}` : 'Z'}`) || 0
  }
  const match = date.match(
    /^(?:[a-z]+\.?,?\s+)?(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-](\d{4}|\d{2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(?:([+-])(\d{2}):?(\d{2})|([a-z]+))?/i,
  )
  const month = match ? MONTHS.indexOf(match[2].toLowerCase()) : -1
  if (!match || month === -1) return 0
  const [, day, , year, hours = '0', minutes = '0', seconds = '0', sign, offsetHours, offsetMinutes, zone] = match
  const offset = sign
    ? (Number(offsetHours) * 60 + Number(offsetMinutes)) * (sign === '-' ? -1 : 1)
    : (ZONES[zone?.toUpperCase()] || 0) * 60
  const fullYear = year.length === 2 ? Number(year) + (Number(year) < 70 ? 2000 : 1900) : Number(year)
  return Date.UTC(fullYear, month, Number(day), Number(hours), Number(minutes), Number(seconds)) - offset * 60000
}

const itemId = (item: FeedItem, handle: string) => {
  const own = item.id || item.url || `${item.title || ''}|${item.date || ''}|${item.text || ''}`
  // An address or a URN is the item's own anywhere; anything else, as a number, only in its feed.
  const id = /^[a-z][a-z0-9+.-]*:\S+$/i.test(own) ? own : `${hash(handle)}-${own}`
  // Its media is kept in files named by it.
  return id.length <= MAX_ID_LENGTH ? id : `${id.slice(0, MAX_ID_LENGTH - 20)}~${hash(id)}`
}

const toPost = (item: FeedItem, handle: string, base: string, home: string, now: number): Post => {
  // IDs are for deduplication. Only the format-specific readers know if an ID is a permalink.
  const url = item.url || home
  let body = item.text || ''
  let title = item.title?.replace(/\s+/g, ' ').trim()
  // A post without a title of its own can be given the start of its text as one.
  const start = title?.replace(/\s*(?:…|\.\.\.)$/, '')
  if (title && body.replace(/\s+/g, ' ') === title) body = ''
  else if (start && start !== title && body.replace(/\s+/g, ' ').startsWith(start)) title = undefined
  // Something has to stand for it: with nothing else, its address does.
  if (!title && !body && !item.media.length) title = url.replace(/^https?:\/\/(?:www\.)?/, '')
  // The picture of an article stands for it, and opens it; the photos of a post are the post.
  const isArticle = Boolean(title)
  const media = isArticle ? item.media.filter((current) => current.type === 'video') : item.media
  const cover = item.cover || item.media.find((current) => current.type === 'image')?.url || firstImage(item.html, item.url || base)
  const createdAt = parseFeedDate(item.date)
  const dated = createdAt > 0 && createdAt <= now + MAX_AHEAD_MS
  return {
    id: itemId(item, handle),
    site: 'rss',
    handle,
    url,
    ...(title ? { title } : {}),
    text: shorten(body),
    image: media[0]?.thumb || (media[0]?.type === 'image' ? media[0].url : undefined) || cover,
    media,
    mediaComplete: true,
    createdAtMs: dated ? createdAt : now,
    // Without a date it is as old as when it was first read.
    ...(dated ? {} : { repostedAtUnknown: true }),
  }
}

const mediaOf = (url: string | undefined, type: string | undefined, medium?: string): WatchMedia | undefined => {
  if (!url) return undefined
  if (type?.startsWith('image/') || medium === 'image' || (!type && !medium && /\.(?:jpe?g|png|webp|gif)(?:\?|$)/i.test(url))) {
    return { type: 'image', url }
  }
  // Only a file that plays by itself, not a page with a player.
  if (type === 'video/mp4' || (!type && /\.mp4(?:\?|$)/i.test(url))) return { type: 'video', url }
  return undefined
}

const uniqueMedia = (media: (WatchMedia | undefined)[]) => [
  ...new Map(media.filter((item): item is WatchMedia => Boolean(item)).map((item) => [item.url, item])).values(),
]

function parseXml(xml: string, base: string): { info: WatchFetchResult['info']; items: FeedItem[] } | null {
  const $ = cheerio.load(xml, { xml: true })
  type Node = ReturnType<typeof $>
  const root = $.root().children().first()
  const rootName = root[0]?.name || ''
  // Atom's own elements can have a prefix, which its root then has too.
  const prefix = rootName.match(/^([\w.-]+:)feed$/)?.[1]
  // The elements directly inside one, by the first of these names it has any of.
  const all = (node: Node, ...plainNames: string[]): Node[] => {
    const names = prefix ? plainNames.map((name) => (name.includes(':') ? name : `${prefix}${name}`)) : plainNames
    const children = node.children().toArray()
    const name = names.find((current) => children.some((child) => child.name === current))
    return children.filter((child) => child.name === name).map((child) => $(child))
  }
  const field = (node: Node, ...names: string[]) => all(node, ...names)[0]?.text().trim() || undefined
  // Atom tells what its text is: plain, HTML escaped, or XHTML as it is.
  const isXhtml = (node: Node) => /^(?:xhtml|application\/xhtml\+xml)$/i.test(node.attr('type') || '')
  const isHtml = (node: Node) => /^(?:html|text\/html)$/i.test(node.attr('type') || '')
  const atomHtml = (node: Node | undefined) =>
    node && (isXhtml(node) ? node.html() : node.text())?.trim()
  const atomText = (node: Node | undefined) =>
    node && (isHtml(node) || isXhtml(node)) ? plainText(atomHtml(node)) : node?.text().trim()

  const isAtom = rootName === 'feed' || Boolean(prefix)
  const isRdf = /^(?:[\w.-]+:)?RDF$/.test(rootName)
  const channel = isAtom ? root : all(root, 'channel')[0]
  if (!channel || !(isAtom || rootName === 'rss' || isRdf)) return null

  const atomLink = (node: Node, rel: string) =>
    webUrl(all(node, 'link').find((link) => (link.attr('rel') || 'alternate') === rel)?.attr('href'), base)

  // Media RSS: each file on its own, or a group, which is one in several sizes.
  const mediaRss = (item: Node) => {
    const group = all(item, 'media:group')[0]
    const contents = (node: Node) =>
      all(node, 'media:content').map((content) => mediaOf(webUrl(content.attr('url'), base), content.attr('type'), content.attr('medium')))
    const thumbnail = (node: Node | undefined) => webUrl(node && all(node, 'media:thumbnail')[0]?.attr('url'), base)
    return {
      media: [...contents(item), ...(group ? [contents(group).find(Boolean)] : [])],
      cover: thumbnail(item) || thumbnail(group) || thumbnail(all(item, 'media:content')[0]),
      description: group && field(group, 'media:description'),
    }
  }

  const readRssItem = (item: Node): FeedItem => {
    const rss = mediaRss(item)
    const description = field(item, 'description')
    const content = field(item, 'content:encoded')
    const guid = all(item, 'guid')[0]
    const guidUrl = guid?.attr('isPermaLink') === 'false' ? undefined : webUrlIfWhole(guid?.text())
    return {
      id: guid?.text().trim() || item.attr('rdf:about'),
      url: webUrl(field(item, 'link'), base) || guidUrl,
      title: titleText(field(item, 'title')),
      text: plainText(description) || plainText(content) || rss.description,
      html: `${description || ''}${content || ''}`,
      date: field(item, 'pubDate', 'dc:date'),
      cover: rss.cover,
      media: uniqueMedia([
        ...rss.media,
        ...all(item, 'enclosure').map((enclosure) => mediaOf(webUrl(enclosure.attr('url'), base), enclosure.attr('type'))),
      ]),
    }
  }

  const readAtomEntry = (entry: Node): FeedItem => {
    const rss = mediaRss(entry)
    const [summary] = all(entry, 'summary')
    const [content] = all(entry, 'content')
    return {
      id: field(entry, 'id'),
      url: atomLink(entry, 'alternate'),
      title: atomText(all(entry, 'title')[0]),
      text: atomText(summary) || atomText(content) || rss.description,
      html: `${atomHtml(summary) || ''}${atomHtml(content) || ''}`,
      date: field(entry, 'published') || field(entry, 'updated'),
      cover: rss.cover,
      media: uniqueMedia([
        ...rss.media,
        ...all(entry, 'link')
          .filter((link) => link.attr('rel') === 'enclosure')
          .map((link) => mediaOf(webUrl(link.attr('href'), base), link.attr('type'))),
      ]),
    }
  }

  if (isAtom) {
    return {
      info: {
        name: atomText(all(root, 'title')[0]) || undefined,
        avatar: webUrl(field(root, 'icon') || field(root, 'logo'), base),
        url: atomLink(root, 'alternate'),
      },
      items: all(root, 'entry').map(readAtomEntry),
    }
  }
  // RSS 1.0 has its items and its picture beside the channel, not in it.
  const place = isRdf ? root : channel
  const image = all(place, 'image')[0]
  return {
    info: {
      name: titleText(field(channel, 'title')) || undefined,
      avatar: webUrl((image && field(image, 'url')) || all(channel, 'itunes:image')[0]?.attr('href'), base),
      url: webUrl(field(channel, 'link'), base),
    },
    items: all(place, 'item').map(readRssItem),
  }
}

const webUrlIfWhole = (value: string | undefined) => (value && /^\s*https?:\/\//i.test(value) ? webUrl(value, value.trim()) : undefined)

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

function parseJson(source: string, base: string): { info: WatchFetchResult['info']; items: FeedItem[] } | null {
  let feed: any
  try {
    feed = JSON.parse(source)
  } catch {
    return null
  }
  if (!Array.isArray(feed?.items) || !/jsonfeed\.org\/version/.test(String(feed.version))) return null
  return {
    info: {
      name: text(feed.title),
      avatar: webUrl(feed.icon, base) || webUrl(feed.favicon, base),
      url: webUrl(feed.home_page_url, base),
    },
    items: feed.items
      .filter((item: any) => item && typeof item === 'object')
      .map((item: any): FeedItem => ({
        id: item.id === undefined || item.id === null ? undefined : String(item.id),
        url: webUrl(item.url, base) || webUrl(item.external_url, base) || webUrlIfWhole(text(item.id)),
        title: text(item.title),
        text: text(item.summary) || text(item.content_text) || plainText(text(item.content_html)),
        html: text(item.content_html),
        date: text(item.date_published) || text(item.date_modified),
        cover: webUrl(item.image, base) || webUrl(item.banner_image, base),
        media: uniqueMedia(
          (Array.isArray(item.attachments) ? item.attachments : []).map((file: any) => mediaOf(webUrl(file?.url, base), text(file?.mime_type))),
        ),
      })),
  }
}

/** The posts of a feed, newest first; null when what was read is not a feed. `base` is where it was read from. */
export function parseWebFeed(source: string, handle: string, base = handle, now = Date.now()): WatchFetchResult | null {
  const body = source.replace(/^\ufeff/, '').trim()
  const feed = body.startsWith('{') ? parseJson(body, base) : parseXml(body, base)
  if (!feed) return null
  // What an item without a link opens and shares. Not the feed itself, whose address can have a subscriber's token.
  const home = withoutLogin(feed.info.url || webUrl('/', base) || base)
  // Those without a date are told apart by their place, the first being the newest.
  const posts = feed.items.map((item, index) => toPost(item, handle, base, home, now - index))
  // Some feeds have the oldest first.
  posts.sort((a, b) => b.createdAtMs - a.createdAtMs)
  return { info: feed.info, posts: posts.slice(0, MAX_ITEMS) }
}

/** The feed a page says it has, the first when there are several: the others are often of its comments. */
export function findFeedLink(html: string, base: string): string | undefined {
  const $ = cheerio.load(html)
  for (const link of $('link[href]').toArray()) {
    const rel = ($(link).attr('rel') || '').toLowerCase().split(/\s+/)
    if (!rel.includes('alternate') || !/^application\/(?:rss\+xml|atom\+xml|feed\+json)\b/i.test($(link).attr('type') || '')) continue
    const url = webUrl($(link).attr('href'), base)
    if (url) return url
  }
  return undefined
}
