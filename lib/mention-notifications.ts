import { t } from 'i18next'
import { AppState, Platform } from 'react-native'
import NoraViewModule from '@/modules/nora-view'
import { createMMKV, type MMKV } from 'react-native-mmkv'
import { settings$ } from '@/states/settings'
import { autoProfiles$ } from '@/states/auto-profiles'
import { getSiteProfileId } from '@/lib/site-profile'
import {
  buildFacebookNotificationItemInput,
  emptyFacebookNotificationCounts,
  facebookNotificationItemDetails,
  parseFacebookNotificationCounts,
  type FacebookNotificationCounts,
} from '@/lib/facebook-notification-poller'
import {
  INSTAGRAM_ACTIVITY_URL,
  INSTAGRAM_DIRECT_PAGE_URL,
  INSTAGRAM_GRAPHQL_URL,
  instagramDirectQuery,
  parseInstagramActivity,
  parseInstagramDirect,
  takeNewInstagramItems,
  type InstagramCursor,
  type InstagramNotificationItem,
} from '@/lib/instagram-notification-poller'
import { buildProfileLink } from '@/lib/profile-link'
import { watchFetch } from '@/lib/watch-fetch'
import { getUserAgent } from '@/lib/useragent'
import { ensureAppLanguage } from '@/lib/app-language'
import { INSTAGRAM_APP_ID } from '@/lib/watch/sites/instagram'

import {
  ensureNotificationChannel as ensureChannel,
  isNotificationsAvailable,
  presentNotification,
  requestNotificationPermission,
} from '@/lib/notifications'

let TaskManager: typeof import('expo-task-manager') | undefined
let BackgroundTask: typeof import('expo-background-task') | undefined

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  TaskManager = require('expo-task-manager')
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  BackgroundTask = require('expo-background-task')
} catch (e) {
  console.warn('Failed to load expo-task-manager or expo-background-task', e)
}

export const isMentionNotificationsAvailable = Boolean(isNotificationsAvailable && TaskManager && BackgroundTask)

const storage = Platform.OS !== 'web' ? createMMKV({ id: 'mention-notifications' }) : null as unknown as MMKV
const SEEN_KEY = 'seenIds'
const LAST_POLL_KEY = 'lastPollMs'
const LAST_BACKGROUND_POLL_KEY = 'lastBackgroundPollMs'
const FACEBOOK_COUNTS_KEY = 'facebookCounts'
const INSTAGRAM_CURSORS_KEY = 'instagramCursors'
const MAX_SEEN = 200
const FOREGROUND_POLL_MIN_AGE_MS = 5 * 60 * 1000
const FOREGROUND_POLL_INTERVAL_MS = 5 * 60 * 1000
const FOREGROUND_POLL_BACKGROUND_GRACE_MS = 60 * 60 * 1000
export const BACKGROUND_POLL_MIN_INTERVAL_MINUTES = 15
const NOTIFICATION_CHANNEL = { id: 'mentions', name: 'Mentions and messages', high: true }

export const POLL_TASK = 'nora.mentionNotifications.poll'

export interface PollItem {
  source: string
  kind: 'mention' | 'dm'
  profileId?: string
  id: string
  url: string
  title: string
  body: string
  createdAtMs: number
}

export interface PollResult {
  loggedIn: boolean
  items: PollItem[]
  errors: string[]
  // Moves on to after these items, once each was shown or failed to; the next poll returns them again without it.
  commit?: () => void
}

interface ServicePoller {
  id: string
  poll: () => Promise<PollResult>
}

// --- x.com poller -----------------------------------------------------------

const X_WEB_BEARER =
  'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA'

const parseCookieHeader = (raw: string): Record<string, string> => {
  const out: Record<string, string> = {}
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const k = part.slice(0, eq).trim()
    const v = part.slice(eq + 1).trim()
    if (k) out[k] = v
  }
  return out
}

const xHeaders = (cookieHeader: string, csrf: string) => ({
  authorization: X_WEB_BEARER,
  'x-csrf-token': csrf,
  'x-twitter-active-user': 'yes',
  'x-twitter-auth-type': 'OAuth2Session',
  'x-twitter-client-language': 'en',
  cookie: cookieHeader,
  accept: '*/*',
  'accept-language': 'en-US,en;q=0.9',
  referer: 'https://x.com/',
  origin: 'https://x.com',
  'user-agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
})

const fetchXMentions = async (headers: Record<string, string>, profileId: string): Promise<PollItem[]> => {
  const url =
    'https://x.com/i/api/2/notifications/mentions.json?include_profile_interstitial_type=1&include_blocking=1&include_blocked_by=1&include_followed_by=1&include_want_retweets=1&include_mute_edge=1&include_can_dm=1&include_can_media_tag=1&include_ext_is_blue_verified=1&skip_status=1&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&include_entities=true&include_user_entities=true&count=20&ext=mediaStats%2ChighlightedLabel'
  // Only this profile's cookies, not the ones of the app's own cookie store.
  const res = await watchFetch(url, { headers, credentials: 'omit' })
  if (!res.ok) throw new Error(`mentions HTTP ${res.status}`)
  const json: any = await res.json()
  const tweets = json?.globalObjects?.tweets || {}
  const users = json?.globalObjects?.users || {}
  const items: PollItem[] = []
  for (const id of Object.keys(tweets)) {
    const tweet = tweets[id]
    const author = users[tweet.user_id_str]
    items.push({
      source: 'x',
      kind: 'mention',
      profileId,
      id,
      url: `https://x.com/${author?.screen_name || 'i'}/status/${id}`,
      title: t('notifications.mentionFrom', { name: author?.name || author?.screen_name || 'x.com', interpolation: { escapeValue: false } }),
      body: tweet.full_text || tweet.text || '',
      createdAtMs: tweet.created_at ? Date.parse(tweet.created_at) : Date.now(),
    })
  }
  return items
}

const fetchXDms = async (headers: Record<string, string>, profileId: string): Promise<PollItem[]> => {
  const url =
    'https://x.com/i/api/1.1/dm/inbox_initial_state.json?nsfw_filtering_enabled=false&filter_low_quality=true&include_quality=all&include_profile_interstitial_type=1&include_blocking=1&include_blocked_by=1&include_followed_by=1&include_want_retweets=1&include_mute_edge=1&include_can_dm=1&include_can_media_tag=1&include_ext_is_blue_verified=1&skip_status=1&dm_secret_conversations_enabled=false&krs_registration_enabled=true&cards_platform=Web-12&include_cards=1&include_ext_alt_text=true&include_quote_count=true&include_reply_count=1&tweet_mode=extended&include_ext_views=true&dm_users=true&include_groups=true&include_inbox_timelines=true&include_ext_media_color=true&supports_reactions=true&ext=mediaColor%2CaltText%2CmediaStats%2ChighlightedLabel%2CvoiceInfo'
  // Only this profile's cookies, not the ones of the app's own cookie store.
  const res = await watchFetch(url, { headers, credentials: 'omit' })
  if (!res.ok) throw new Error(`dms HTTP ${res.status}`)
  const json: any = await res.json()
  const entries = json?.inbox_initial_state?.entries || []
  const users = json?.inbox_initial_state?.users || {}
  const items: PollItem[] = []
  for (const e of entries) {
    const m = e?.message
    if (!m) continue
    const sender = users[m.message_data?.sender_id]
    items.push({
      source: 'x',
      kind: 'dm',
      profileId,
      id: String(m.id),
      url: `https://x.com/messages/${m.conversation_id}`,
      title: t('notifications.messageFrom', { name: sender?.name || sender?.screen_name || 'x.com', interpolation: { escapeValue: false } }),
      body: m.message_data?.text || '',
      createdAtMs: m.time ? Number(m.time) : Date.now(),
    })
  }
  return items
}

const getXPollProfiles = () =>
  Array.from(
    new Set(
      settings$.profiles
        .get()
        .map((p) => p?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  )

const pollXProfile = async (profileId: string): Promise<PollResult> => {
  const result: PollResult = { loggedIn: false, items: [], errors: [] }
  let cookieHeader = ''
  try {
    cookieHeader = await NoraViewModule.getCookies('https://x.com', profileId)
  } catch (e: any) {
    result.errors.push(`x ${profileId} getCookies: ${e?.message || e}`)
    return result
  }
  const cookies = parseCookieHeader(cookieHeader)
  if (!cookies.ct0 || !cookies.auth_token) return result
  result.loggedIn = true
  const headers = xHeaders(cookieHeader, cookies.ct0)
  const [mentions, dms] = await Promise.allSettled([fetchXMentions(headers, profileId), fetchXDms(headers, profileId)])
  if (mentions.status === 'fulfilled') result.items.push(...mentions.value)
  else result.errors.push(`x ${profileId} mentions: ${mentions.reason?.message || mentions.reason}`)
  if (dms.status === 'fulfilled') result.items.push(...dms.value)
  else result.errors.push(`x ${profileId} dms: ${dms.reason?.message || dms.reason}`)
  return result
}

const pollX = async (): Promise<PollResult> => {
  const merged: PollResult = { loggedIn: false, items: [], errors: [] }
  const profiles = getXPollProfiles()
  const results = await Promise.allSettled(profiles.map((profileId) => pollXProfile(profileId)))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      merged.loggedIn = merged.loggedIn || r.value.loggedIn
      merged.items.push(...r.value.items)
      merged.errors.push(...r.value.errors)
    } else {
      merged.errors.push(`x ${profiles[i]}: ${r.reason?.message || r.reason}`)
    }
  })
  return merged
}

// --- Facebook poller --------------------------------------------------------

const FACEBOOK_BOOKMARKS_URL = 'https://m.facebook.com/menu/bookmarks/'
const FACEBOOK_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
const hasFacebookAuthCookies = (cookieHeader: string) => /(^|;\s*)(c_user|xs)=/.test(cookieHeader)

const getPollProfiles = () =>
  Array.from(
    new Set(
      settings$.profiles
        .get()
        .map((p) => p?.id)
        .filter((id): id is string => Boolean(id)),
    ),
  )

const loadFacebookCounts = (): Record<string, FacebookNotificationCounts> => {
  const raw = storage.getString(FACEBOOK_COUNTS_KEY)
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, FacebookNotificationCounts>
  } catch {
    return {}
  }
}

const saveFacebookCounts = (counts: Record<string, FacebookNotificationCounts>) => {
  storage.set(FACEBOOK_COUNTS_KEY, JSON.stringify(counts))
}

const pollFacebookProfile = async (
  profileId: string,
  previousByProfile: Record<string, FacebookNotificationCounts>,
): Promise<PollResult> => {
  const result: PollResult = { loggedIn: false, items: [], errors: [] }
  let cookieHeader = ''
  try {
    const mobileCookies = await NoraViewModule.getCookies('https://m.facebook.com', profileId)
    cookieHeader = hasFacebookAuthCookies(mobileCookies)
      ? mobileCookies
      : await NoraViewModule.getCookies('https://www.facebook.com', profileId)
  } catch (e: any) {
    result.errors.push(`facebook ${profileId} getCookies: ${e?.message || e}`)
    return result
  }
  if (!hasFacebookAuthCookies(cookieHeader)) return result
  result.loggedIn = true

  try {
    const res = await watchFetch(FACEBOOK_BOOKMARKS_URL, {
      credentials: 'omit',
      headers: {
        cookie: cookieHeader,
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': FACEBOOK_USER_AGENT,
      },
    })
    if (!res.ok) throw new Error(`bookmarks HTTP ${res.status}`)
    const counts = parseFacebookNotificationCounts(await res.text())
    const previous = previousByProfile[profileId] || emptyFacebookNotificationCounts()
    previousByProfile[profileId] = counts
    for (const item of buildFacebookNotificationItemInput(profileId, counts, previous)) {
      const details = facebookNotificationItemDetails(item)
      result.items.push({
        source: 'facebook',
        kind: 'mention',
        profileId,
        id: details.id,
        url: details.url,
        title: details.title,
        body: details.body,
        createdAtMs: Date.now(),
      })
    }
  } catch (e: any) {
    result.errors.push(`facebook ${profileId} bookmarks: ${e?.message || e}`)
  }

  return result
}

const pollFacebook = async (): Promise<PollResult> => {
  const merged: PollResult = { loggedIn: false, items: [], errors: [] }
  const profiles = getPollProfiles()
  const previousByProfile = loadFacebookCounts()
  const results = await Promise.allSettled(profiles.map((profileId) => pollFacebookProfile(profileId, previousByProfile)))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      merged.loggedIn = merged.loggedIn || r.value.loggedIn
      merged.items.push(...r.value.items)
      merged.errors.push(...r.value.errors)
    } else {
      merged.errors.push(`facebook ${profiles[i]}: ${r.reason?.message || r.reason}`)
    }
  })
  saveFacebookCounts(previousByProfile)
  return merged
}

// --- Instagram poller -------------------------------------------------------

// As the webview the account is signed in with.
const INSTAGRAM_USER_AGENT = getUserAgent(Platform.OS)

// The user's profiles, and the one the site has to itself with one profile per site.
const getInstagramPollProfiles = () => {
  const siteProfile = getSiteProfileId('https://www.instagram.com')
  const auto = autoProfiles$.profiles.get().filter((p) => p?.id === siteProfile)
  return Array.from(new Set([...getPollProfiles(), ...auto.map((p) => p.id)]))
}

const loadInstagramCursors = (): Record<string, InstagramCursor> => {
  const raw = storage.getString(INSTAGRAM_CURSORS_KEY)
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, InstagramCursor>
  } catch {
    return {}
  }
}

const pollInstagramProfile = async (
  profileId: string,
  cursors: Record<string, InstagramCursor>,
  polledAccounts: Set<string>,
): Promise<PollResult> => {
  const result: PollResult = { loggedIn: false, items: [], errors: [] }
  let cookieHeader = ''
  try {
    cookieHeader = await NoraViewModule.getCookies('https://www.instagram.com', profileId)
  } catch (e: any) {
    result.errors.push(`instagram ${profileId} getCookies: ${e?.message || e}`)
    return result
  }
  const cookies = parseCookieHeader(cookieHeader)
  const viewerId = cookies.ds_user_id
  if (!cookies.sessionid || !viewerId) return result
  result.loggedIn = true
  // Profiles share one cookie store on systems without support for them: each account is asked for once.
  if (polledAccounts.has(viewerId)) return result
  polledAccounts.add(viewerId)

  const request = async (url: string, init: { method?: string; body?: string; headers: Record<string, string> }) => {
    const res = await watchFetch(url, {
      ...init,
      headers: {
        cookie: cookieHeader,
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': INSTAGRAM_USER_AGENT,
        referer: 'https://www.instagram.com/',
        ...init.headers,
      },
      // Only this profile's cookies, not the ones of the app's own cookie store.
      credentials: 'omit',
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return res.text()
  }
  // Without the sec-fetch headers Instagram answers with a web page instead.
  const apiHeaders = {
    accept: '*/*',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'same-origin',
    'x-ig-app-id': INSTAGRAM_APP_ID,
    ...(cookies.csrftoken ? { 'x-csrftoken': cookies.csrftoken } : {}),
  }
  const fetchActivity = async () =>
    parseInstagramActivity(
      JSON.parse(
        await request(INSTAGRAM_ACTIVITY_URL, { headers: { ...apiHeaders, 'x-requested-with': 'XMLHttpRequest' } }),
      ),
    )
  const fetchDirect = async () => {
    const page = await request(INSTAGRAM_DIRECT_PAGE_URL, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'sec-fetch-dest': 'document',
        'sec-fetch-mode': 'navigate',
        'sec-fetch-site': 'none',
      },
    })
    const { lsd, body } = instagramDirectQuery(page)
    return parseInstagramDirect(
      await request(INSTAGRAM_GRAPHQL_URL, {
        method: 'POST',
        body,
        headers: {
          ...apiHeaders,
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://www.instagram.com',
          'x-fb-lsd': lsd,
        },
      }),
    )
  }

  const poll = async (name: string, fetchItems: () => Promise<InstagramNotificationItem[]>) => {
    try {
      const key = `${viewerId}:${name}`
      // From before the request: what arrives during it may be missing from the answer.
      const startedAt = Date.now()
      const { items, cursor } = takeNewInstagramItems(await fetchItems(), cursors[key], startedAt)
      cursors[key] = cursor
      result.items.push(...items.map((item) => ({ ...item, source: 'instagram', profileId })))
    } catch (e: any) {
      result.errors.push(`instagram ${profileId} ${name}: ${e?.message || e}`)
    }
  }
  await Promise.all([poll('activity', fetchActivity), poll('direct', fetchDirect)])
  return result
}

const pollInstagram = async (): Promise<PollResult> => {
  const merged: PollResult = { loggedIn: false, items: [], errors: [] }
  const cursors = loadInstagramCursors()
  const polledAccounts = new Set<string>()
  const results = await Promise.all(
    getInstagramPollProfiles().map((profileId) => pollInstagramProfile(profileId, cursors, polledAccounts)),
  )
  for (const r of results) {
    merged.loggedIn = merged.loggedIn || r.loggedIn
    merged.items.push(...r.items)
    merged.errors.push(...r.errors)
  }
  merged.commit = () => storage.set(INSTAGRAM_CURSORS_KEY, JSON.stringify(cursors))
  return merged
}

// --- registry & runtime -----------------------------------------------------

const pollers: ServicePoller[] = [
  { id: 'x', poll: pollX },
  { id: 'facebook', poll: pollFacebook },
  { id: 'instagram', poll: pollInstagram },
]

const ensureNotificationChannel = () => ensureChannel(NOTIFICATION_CHANNEL)

export const pollAll = async (): Promise<PollResult> => {
  const merged: PollResult = { loggedIn: false, items: [], errors: [] }
  const results = await Promise.allSettled(pollers.map((p) => p.poll()))
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') {
      merged.loggedIn = merged.loggedIn || r.value.loggedIn
      merged.items.push(...r.value.items)
      merged.errors.push(...r.value.errors)
    } else {
      merged.errors.push(`${pollers[i].id}: ${r.reason?.message || r.reason}`)
    }
  })
  merged.commit = () => {
    for (const r of results) if (r.status === 'fulfilled') r.value.commit?.()
  }
  merged.items.sort((a, b) => b.createdAtMs - a.createdAtMs)
  return merged
}

const loadSeenIds = (): Set<string> => {
  const raw = storage.getString(SEEN_KEY)
  if (!raw) return new Set()
  try {
    return new Set(JSON.parse(raw) as string[])
  } catch {
    return new Set()
  }
}

const saveSeenIds = (ids: Set<string>) => {
  // Instagram has cursors of its own, and would push the ids of the others out.
  const arr = Array.from(ids).filter((id) => !id.startsWith('instagram:'))
  const trimmed = arr.length > MAX_SEEN ? arr.slice(arr.length - MAX_SEEN) : arr
  storage.set(SEEN_KEY, JSON.stringify(trimmed))
}

const itemKey = (i: PollItem) => `${i.source}:${i.profileId || 'default'}:${i.kind}:${i.id}`

type PollSource = 'foreground' | 'background' | 'manual'

const pollAndNotify = async (source: PollSource): Promise<number> => {
  if (!settings$.mentionNotificationsEnabled.get()) {
    // The background task can outlive the setting being turned off (unregister
    // failing, or work already enqueued by WorkManager), so re-check here.
    await disableMentionNotifications()
    return 0
  }
  const now = Date.now()
  storage.set(LAST_POLL_KEY, now)
  if (source === 'background') {
    storage.set(LAST_BACKGROUND_POLL_KEY, now)
  }
  await ensureAppLanguage()
  const r = await pollAll()
  if (r.errors.length) {
    console.warn('mention notification poll errors', r.errors)
  }
  // The setting can be turned off while the poll above is in flight.
  if (!settings$.mentionNotificationsEnabled.get()) return 0
  if (!r.loggedIn) return 0
  await ensureNotificationChannel()
  const seen = loadSeenIds()
  const fresh = r.items.filter((i) => !seen.has(itemKey(i)))
  let fired = 0
  for (const item of fresh) {
    // Each await below is another chance for the setting to be turned off.
    if (!settings$.mentionNotificationsEnabled.get()) break
    try {
      const url = item.profileId ? buildProfileLink({ profileId: item.profileId, url: item.url }) : item.url
      if (await presentNotification(NOTIFICATION_CHANNEL, { title: item.title, body: item.body || ' ', url })) {
        fired += 1
      }
    } catch (e) {
      console.warn('schedule notification failed', e)
    }
    seen.add(itemKey(item))
  }
  saveSeenIds(seen)
  r.commit?.()
  return fired
}

// A run this old hangs, and no longer holds up the next.
const POLL_RUN_MAX_MS = 2 * 60 * 1000
let currentRun: { startedAt: number; result: Promise<number> } | undefined

/** Polls and notifies; joins a run in progress, as two at once would notify of the same items twice. */
export const runPollAndNotify = (source: PollSource = 'manual'): Promise<number> => {
  if (currentRun && Date.now() - currentRun.startedAt < POLL_RUN_MAX_MS) return currentRun.result
  const run = { startedAt: Date.now(), result: pollAndNotify(source) }
  currentRun = run
  const clear = () => {
    if (currentRun === run) currentRun = undefined
  }
  run.result.then(clear, clear)
  return run.result
}

let foregroundPollTimer: ReturnType<typeof setInterval> | undefined
let foregroundPollInFlight = false

const runForegroundPollIfDue = () => {
  if (AppState.currentState !== 'active') return
  if (!settings$.mentionNotificationsEnabled.get()) return
  if (foregroundPollInFlight) return
  const lastBackgroundPoll = storage.getNumber(LAST_BACKGROUND_POLL_KEY) || 0
  if (Date.now() - lastBackgroundPoll < FOREGROUND_POLL_BACKGROUND_GRACE_MS) return
  const last = storage.getNumber(LAST_POLL_KEY) || 0
  if (Date.now() - last < FOREGROUND_POLL_MIN_AGE_MS) return
  foregroundPollInFlight = true
  runPollAndNotify('foreground')
    .catch((e) => console.warn('foreground poll failed', e))
    .finally(() => {
      foregroundPollInFlight = false
    })
}

const syncForegroundPollTimer = () => {
  const shouldRun =
    isMentionNotificationsAvailable && AppState.currentState === 'active' && settings$.mentionNotificationsEnabled.get()
  if (!shouldRun) {
    if (foregroundPollTimer) {
      clearInterval(foregroundPollTimer)
      foregroundPollTimer = undefined
    }
    return
  }
  if (!foregroundPollTimer) {
    foregroundPollTimer = setInterval(runForegroundPollIfDue, FOREGROUND_POLL_INTERVAL_MS)
  }
  runForegroundPollIfDue()
}

AppState.addEventListener('change', () => {
  syncForegroundPollTimer()
})

settings$.mentionNotificationsEnabled.onChange(() => {
  syncForegroundPollTimer()
})

syncForegroundPollTimer()

if (TaskManager && !TaskManager.isTaskDefined(POLL_TASK)) {
  TaskManager.defineTask(POLL_TASK, async () => {
    try {
      await runPollAndNotify('background')
      return BackgroundTask?.BackgroundTaskResult.Success ?? 1
    } catch (e) {
      console.warn('mention poll task failed', e)
      return BackgroundTask?.BackgroundTaskResult.Failed ?? 2
    }
  })
}

const registerBackgroundPollTask = async () => {
  if (!BackgroundTask) return
  await BackgroundTask.registerTaskAsync(POLL_TASK, { minimumInterval: BACKGROUND_POLL_MIN_INTERVAL_MINUTES })
}

const ensureEnabledRuntime = async () => {
  if (!isMentionNotificationsAvailable || !settings$.mentionNotificationsEnabled.get()) return
  try {
    await ensureNotificationChannel()
    await registerBackgroundPollTask()
  } catch (e) {
    console.warn('mention notification runtime setup failed', e)
  }
  syncForegroundPollTimer()
}

export const enableMentionNotifications = async (): Promise<{ ok: boolean; reason?: string }> => {
  if (!isMentionNotificationsAvailable) {
    return { ok: false, reason: 'Notifications not supported on this device' }
  }
  const granted = await requestNotificationPermission()
  if (!granted) return { ok: false, reason: 'notification permission denied' }
  await ensureNotificationChannel()
  try {
    const r = await pollAll()
    if (r.loggedIn) {
      const seen = loadSeenIds()
      for (const item of r.items) seen.add(itemKey(item))
      saveSeenIds(seen)
      r.commit?.()
    }
    if (r.errors.length) {
      console.warn('mention notification seed poll errors', r.errors)
    }
  } catch (e) {
    console.warn('seed failed', e)
  }
  try {
    await registerBackgroundPollTask()
    syncForegroundPollTimer()
    return { ok: true }
  } catch (e: any) {
    return { ok: false, reason: e?.message || String(e) }
  }
}

export const disableMentionNotifications = async () => {
  if (!BackgroundTask) return
  try {
    await BackgroundTask.unregisterTaskAsync(POLL_TASK)
  } catch (e) {
    console.warn('failed to unregister mention poll task', e)
  }
}

ensureEnabledRuntime()
