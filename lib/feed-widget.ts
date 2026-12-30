import { AppState, Platform } from 'react-native'
import i18n, { t } from 'i18next'
import NoraViewModule from '@/modules/nora-view'
import { ensureAppLanguage } from '@/lib/app-language'
import { settings$ } from '@/states/settings'
import { isMediaOnly, timelineEmoji, timelineProfileKeys, watch$ } from '@/states/watch'
import { mediaKey, watchKey, watchSiteLabels, watchSourceName, type WatchPost } from '@/lib/watch'
import { getFeedPosts, watchPostsVersion$ } from '@/lib/watch-db'
import { keptMediaUri, watchMedia$ } from '@/lib/watch-media'
import { feedTabUrl } from '@/lib/feed-tab'

/**
 * What the home screen widget of Android and iOS shows. The system draws it without the app running, so it is
 * given a copy of the newest posts of the feed and of each timeline whenever they change.
 */

const POST_LIMIT = 20
const TEXT_LIMIT = 280
// A check changes the posts once for each source.
const WRITE_DELAY_MS = 2000

const postText = (post: WatchPost) => {
  const type = post.media?.[0]?.type
  const text = (post.title || post.text).trim() || (type === 'video' ? '🎬' : type === 'image' || post.image ? '📷' : post.url)
  const shown = Array.from(text).slice(0, TEXT_LIMIT).join('')
  return post.repostOf ? `${t('feed.repostOf', { handle: post.repostOf })}\n${shown}` : shown
}

const emptyText = (timelineId: string | undefined, hasSources: boolean) => {
  if (!settings$.feedEnabled.peek()) return t('feed.widgetOff')
  if (!hasSources) return t(timelineId ? 'feed.timelineEmpty' : 'feed.emptyTitle')
  return t(isMediaOnly(timelineId) ? 'feed.noMedia' : 'feed.noPosts')
}

export const buildWidgetData = () => {
  const names = new Map(watch$.profiles.peek().map((profile) => [profile.key, watchSourceName(profile)]))
  const feed = (id: string | undefined, name: string) => {
    const keys = timelineProfileKeys(id)
    const posts = settings$.feedEnabled.peek()
      ? getFeedPosts(keys, POST_LIMIT, isMediaOnly(id), watch$.instagramIncludeReels.peek(), watch$.mutedKeywords.peek())
      : []
    return {
      id: id ?? '',
      name,
      emoji: timelineEmoji(id),
      url: feedTabUrl(id),
      empty: emptyText(id, keys.length > 0),
      posts: posts.map((post) => ({
        name: names.get(watchKey(post)) || post.handle,
        site: watchSiteLabels[post.site],
        text: postText(post),
        time: post.createdAtMs,
        url: post.url,
        // Only what is kept on the phone: the widget itself asks no site for anything.
        image: post.media?.[0]?.type === 'image' ? keptMediaUri(watchMedia$.files[mediaKey(post.key, 0)].peek()) : undefined,
      })),
    }
  }
  return {
    title: t('feed.timeline'),
    // The whole feed comes first: a widget whose timeline was deleted shows it instead.
    feeds: [feed(undefined, t('feed.label')), ...watch$.timelines.peek().map((timeline) => feed(timeline.id, timeline.name))],
  }
}

let started = false
let dirty = false
let written = ''
let timer: ReturnType<typeof setTimeout> | undefined

const write = async () => {
  clearTimeout(timer)
  timer = undefined
  if (!started || !dirty) return
  try {
    await ensureAppLanguage()
    dirty = false
    const data = JSON.stringify(buildWidgetData())
    if (data === written) return
    await NoraViewModule.setFeedWidgetData?.(data)
    written = data
  } catch (e) {
    dirty = true
    console.warn('feed widget update failed', e)
  }
}

// One at a time, for the last written to be the newest.
let writing: Promise<void> = Promise.resolve()

/** Gives the widget what changed now: in the background timers may not run. */
export const flushFeedWidget = () => {
  writing = writing.then(write)
  return writing
}

const changed = () => {
  dirty = true
  timer ??= setTimeout(() => void flushFeedWidget(), WRITE_DELAY_MS)
}

export const startFeedWidget = () => {
  if (Platform.OS === 'web' || started) return
  started = true
  watchPostsVersion$.onChange(changed)
  watch$.onChange(changed)
  watchMedia$.files.onChange(changed)
  settings$.feedEnabled.onChange(changed)
  i18n.on('languageChanged', changed)
  AppState.addEventListener('change', (state) => {
    if (state === 'background') void flushFeedWidget()
  })
  changed()
}
