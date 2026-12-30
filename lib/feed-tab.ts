/** The feed of watched profiles is shown in a tab of its own, at this address. */
export const FEED_TAB_URL = 'nora://feed'

export const isFeedTabUrl = (url: string | null | undefined) =>
  !!url && (url === FEED_TAB_URL || url.startsWith(`${FEED_TAB_URL}?`))

/** The address of a feed tab showing a timeline; the whole feed when there is none. */
export const feedTabUrl = (timelineId?: string) =>
  timelineId ? `${FEED_TAB_URL}?timeline=${encodeURIComponent(timelineId)}` : FEED_TAB_URL

/** The timeline a feed tab shows; undefined for the whole feed. */
export const getFeedTimelineId = (url: string | null | undefined): string | undefined => {
  if (!isFeedTabUrl(url)) return undefined
  const query = url!.slice(FEED_TAB_URL.length + 1)
  return new URLSearchParams(query).get('timeline') || undefined
}

const POST_LINK_PREFIX = 'nora://post?'

/** The post a tap on the iOS widget opens, which gives its address in a link of Nora's own scheme. */
export const parsePostLink = (link: string): string | null => {
  if (!link.startsWith(POST_LINK_PREFIX)) return null
  const url = new URLSearchParams(link.slice(POST_LINK_PREFIX.length)).get('url')
  // Any app can send a link: only web pages are opened from one.
  return url && /^https?:\/\//i.test(url) ? url : null
}

/** What the header's reload and scroll to top do in a feed tab, which has no webview to do them. */
export interface FeedTabActions {
  refresh: () => void
  scrollToTop: () => void
}

export const feedTabActions = new Map<string, FeedTabActions>()
