import { t } from 'i18next'

export interface InstagramNotificationItem {
  kind: 'mention' | 'dm'
  id: string
  url: string
  title: string
  body: string
  createdAtMs: number
}

const ORIGIN = 'https://www.instagram.com'

export const INSTAGRAM_ACTIVITY_URL = `${ORIGIN}/api/v1/news/inbox/`
// The inbox is only served to the query of Instagram's own page, with the tokens of that page.
export const INSTAGRAM_DIRECT_PAGE_URL = `${ORIGIN}/direct/inbox/`
export const INSTAGRAM_GRAPHQL_URL = `${ORIGIN}/api/graphql`
// PolarisDirectInboxQuery, as of December 2026. Instagram's scripts name the current one when this stops working.
const DIRECT_INBOX_DOC_ID = '30563328429957804'

const SHORTCODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** The code in a post's address, which is its numeric id in base 64; ids arrive as `<post>_<user>`. */
export const instagramShortcode = (mediaId: unknown): string => {
  const digits = typeof mediaId === 'string' ? mediaId.match(/^\d+/)?.[0] : undefined
  if (!digits) return ''
  let n = BigInt(digits)
  let code = ''
  while (n > 0n) {
    code = SHORTCODE_ALPHABET[Number(n % 64n)] + code
    n /= 64n
  }
  return code
}

// Mentions, tags, comments and replies; not likes, follows and suggestions.
const isMentionStory = (story: any) => {
  const name = String(story?.notif_name || '').toLowerCase()
  return /mention|comment|reply|usertag|tagged/.test(name) && !name.includes('like')
}

// `{name|color|id|link}` marks up a part of the text.
const plainText = (value: unknown) =>
  typeof value === 'string' ? value.replace(/\{([^|{}]*)\|[^{}]*\}/g, '$1').trim() : ''

export const parseInstagramActivity = (json: any): InstagramNotificationItem[] => {
  if (!Array.isArray(json?.new_stories) && !Array.isArray(json?.old_stories)) {
    throw new Error('unexpected activity response')
  }
  const items: InstagramNotificationItem[] = []
  for (const story of [...(json.priority_stories || []), ...(json.new_stories || []), ...(json.old_stories || [])]) {
    const args = story?.args
    const createdAtMs = Math.floor(Number(args?.timestamp) * 1000)
    if (!createdAtMs || !isMentionStory(story)) continue
    const code = instagramShortcode(args.media?.[0]?.id)
    items.push({
      kind: 'mention',
      id: String(story.pk || args.tuuid || createdAtMs),
      url: code ? `${ORIGIN}/p/${code}/` : `${ORIGIN}/notifications/`,
      title: args.profile_name ? `Instagram: ${args.profile_name}` : 'Instagram',
      body: plainText(args.text) || plainText(args.rich_text),
      createdAtMs,
    })
  }
  return items
}

// The query wants the id of a device, any will do.
const randomUuid = () =>
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))

/** The form of the inbox query, with the tokens in the page's HTML. */
export const instagramDirectQuery = (html: string): { lsd: string; body: string } => {
  const token = (name: string) => html.match(new RegExp(`"${name}",\\[\\],\\{"token":"([^"]+)"`))?.[1]
  const dtsg = token('DTSGInitialData')
  if (!dtsg) throw new Error('no token in the direct page')
  const lsd = token('LSD') || ''
  const provided = (name: string) => `__relay_internal__pv__${name}relayprovider`
  const form = {
    av: html.match(/"actorID":"(\d+)"/)?.[1] || '',
    __a: '1',
    __user: '0',
    fb_dtsg: dtsg,
    lsd,
    fb_api_caller_class: 'RelayModern',
    server_timestamps: 'true',
    doc_id: DIRECT_INBOX_DOC_ID,
    variables: JSON.stringify({
      device_id_for_iris_subscription: randomUuid(),
      [provided('IGDIsProfessionalAccountGK')]: false,
      [provided('IGDPinnedThreadsRenderEnabledGK')]: false,
      [provided('IGDMaxUnreadMessagesCount')]: 10,
      [provided('IGDThreadListActionsEnabledGK')]: false,
    }),
  }
  const body = Object.entries(form)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join('&')
  return { lsd, body }
}

/** The latest message of each conversation, when it is from someone else and not read yet. */
export const parseInstagramDirect = (text: string): InstagramNotificationItem[] => {
  const json = JSON.parse(text.replace(/^for \(;;\);/, ''))
  const threads = json?.data?.get_slide_mailbox_for_iris_subscription?.threads_by_folder?.edges
  if (!Array.isArray(threads)) throw new Error(json?.errors?.[0]?.message || 'unexpected direct response')
  const items: InstagramNotificationItem[] = []
  for (const edge of threads) {
    const thread = edge?.node?.as_ig_direct_thread
    const viewer = thread?.viewer?.interop_messaging_user_fbid
    if (!viewer || thread.is_muted) continue
    const latest = (thread.slide_messages?.edges || [])
      .map((e: any) => e?.node)
      .filter((message: any) => message?.id && Number(message.timestamp_ms))
      .sort((a: any, b: any) => Number(b.timestamp_ms) - Number(a.timestamp_ms))[0]
    if (!latest || latest.sender_fbid === viewer) continue
    const createdAtMs = Number(latest.timestamp_ms)
    const receipt = thread.slide_read_receipts?.find((r: any) => r?.participant_fbid === viewer)
    if (Number(receipt?.watermark_timestamp_ms) >= createdAtMs) continue

    const sender = thread.users?.find((user: any) => user?.interop_messaging_user_fbid === latest.sender_fbid)
    items.push({
      kind: 'dm',
      id: String(latest.id),
      url: thread.thread_key ? `${ORIGIN}/direct/t/${thread.thread_key}/` : INSTAGRAM_DIRECT_PAGE_URL,
      title: t('notifications.messageFrom', {
        name: sender?.full_name || sender?.username || thread.thread_title || 'Instagram',
        interpolation: { escapeValue: false },
      }),
      body: latest.text_body || latest.igd_snippet || t('notifications.sentMessage'),
      createdAtMs,
    })
  }
  return items
}

/** The time of the newest item polled, and the ids of those at that very time. */
export interface InstagramCursor {
  since: number
  ids: string[]
}

/**
 * The items newer than the last poll's, and the cursor to compare the next poll with. The first
 * poll of an account yields none, and none from before it later, or old ones would be notified of.
 */
export const takeNewInstagramItems = (
  items: InstagramNotificationItem[],
  last: InstagramCursor | undefined,
  now: number,
) => {
  const since = items.reduce((latest, item) => Math.max(latest, item.createdAtMs), last?.since ?? now)
  const ids = items.filter((item) => item.createdAtMs === since).map((item) => item.id)
  if (last?.since === since) ids.push(...last.ids)
  return {
    items: last
      ? items.filter((i) => i.createdAtMs > last.since || (i.createdAtMs === last.since && !last.ids.includes(i.id)))
      : [],
    cursor: { since, ids: Array.from(new Set(ids)) },
  }
}
