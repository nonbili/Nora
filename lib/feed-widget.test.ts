import { afterAll, beforeEach, describe, expect, it } from 'bun:test'
import '../test/component'
import '@/lib/i18n'
import type { WatchPost } from '@/lib/watch'

const { buildWidgetData } = await import('./feed-widget')
const { settings$ } = await import('@/states/settings')
const { watch$ } = await import('@/states/watch')
const { deleteProfilePosts, setProfilePosts } = await import('./watch-db')

const post = (id: string, handle: string, createdAtMs: number, more: Partial<WatchPost> = {}): WatchPost => ({
  key: `x:${id}`, id, site: 'x', handle, url: `https://x.com/${handle}/status/${id}`, text: `Post ${id}`, createdAtMs, firstSeenAt: 0, ...more,
})
const original = {
  profiles: watch$.profiles.peek(),
  timelines: watch$.timelines.peek(),
  mutedKeywords: watch$.mutedKeywords.peek(),
  feedEnabled: settings$.feedEnabled.peek(),
}

afterAll(() => {
  deleteProfilePosts('x:widgeta')
  deleteProfilePosts('x:widgetb')
  watch$.assign({ profiles: original.profiles, timelines: original.timelines, mutedKeywords: original.mutedKeywords })
  settings$.feedEnabled.set(original.feedEnabled)
})

describe('buildWidgetData', () => {
  beforeEach(() => {
    settings$.feedEnabled.set(true)
    watch$.assign({
      profiles: [
        { key: 'x:widgeta', site: 'x', handle: 'widgeta', name: 'Alice', addedAt: 1 },
        { key: 'x:widgetb', site: 'x', handle: 'widgetb', addedAt: 2, timelineId: 'art' },
      ],
      timelines: [{ id: 'art', name: 'Art', emoji: '🎨' }],
      mutedKeywords: ['spoiler'],
    })
    setProfilePosts('x:widgeta', [post('1', 'widgeta', 100), post('2', 'widgeta', 300, { text: 'a spoiler' })])
    setProfilePosts('x:widgetb', [post('3', 'widgetb', 200, { text: '', image: 'https://example.com/a.jpg' })])
  })

  it('has the whole feed first and then each timeline, filtered as the feed is', () => {
    const { feeds } = buildWidgetData()
    expect(feeds.map(({ id, name, url }) => ({ id, name, url }))).toEqual([
      { id: '', name: 'Feed', url: 'nora://feed' },
      { id: 'art', name: 'Art', url: 'nora://feed?timeline=art' },
    ])
    expect(feeds[0].posts.map(({ name, text }) => [name, text])).toEqual([['widgetb', '📷'], ['Alice', 'Post 1']])
    expect(feeds[1].posts.map(({ url }) => url)).toEqual(['https://x.com/widgetb/status/3'])
  })

  it('keeps no posts when the feed is turned off', () => {
    settings$.feedEnabled.set(false)
    const { feeds } = buildWidgetData()
    expect(feeds.flatMap(({ posts }) => posts)).toEqual([])
    expect(feeds[0].empty).toBe('Feed is turned off in Settings.')
  })
})
