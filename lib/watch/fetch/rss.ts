import { findFeedLink, parseWebFeed } from '@/lib/watch'
import { watchFetch } from '@/lib/watch-fetch'
import { WatchFetchError, checkStatus, withDeadline, type WatchRunSource } from './common'

// Feeds are made for readers. A browser's would have to be kept up to date, as some sites refuse old ones.
const USER_AGENT = 'Mozilla/5.0 (compatible; RSS reader)'

const ACCEPT =
  'application/rss+xml, application/atom+xml, application/feed+json, application/xml;q=0.9, text/xml;q=0.9, application/json;q=0.8, text/html;q=0.7, */*;q=0.5'

// The feed of each source that is a page and not a feed itself.
const feedLinks = new Map<string, string>()

const read = (url: string, deadline: number) =>
  withDeadline(deadline, async (signal) => {
    const res = await watchFetch(url, { signal, headers: { 'user-agent': USER_AGENT, accept: ACCEPT }, credentials: 'omit' })
    // There is no account to log in with.
    checkStatus(res, true)
    return { body: await res.text(), url: res.url || url }
  })

/** Reads a feed, or the one a page links to when the source is a page. */
export const fetchRss = async (handle: string, _cookie: string, _source: WatchRunSource, deadline: number) => {
  const known = feedLinks.get(handle)
  // Looked for again next time if it can no longer be read.
  feedLinks.delete(handle)
  const answer = await read(known || handle, deadline)
  const feed = parseWebFeed(answer.body, handle, answer.url)
  if (feed) {
    if (known) feedLinks.set(handle, known)
    return feed
  }
  const link = known ? undefined : findFeedLink(answer.body, answer.url)
  if (!link) throw new WatchFetchError('no feed at this address')
  const linked = await read(link, deadline)
  const found = parseWebFeed(linked.body, handle, linked.url)
  if (!found) throw new WatchFetchError('no feed at this address')
  feedLinks.set(handle, link)
  return found
}
