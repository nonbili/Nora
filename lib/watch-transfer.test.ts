import { beforeEach, describe, expect, it } from 'bun:test'
import { watch$ } from '@/states/watch'
import { deleteProfilePosts, getProfilePosts, setProfilePosts } from '@/lib/watch-db'
import { parseSourceRow } from './watch-sync'
import { applyWatchBackup, createWatchBackup, normalizeWatchBackup, parseSourceList, sourceFromUrl, watchNotifyKeys, watchNotifyTimelineIds } from './watch-transfer'

const reset = () => {
  watch$.profiles.set([])
  deleteProfilePosts('bluesky:alice.bsky.social')
  watch$.timelines.set([])
  watch$.checkIntervalMinutes.set(60)
  watch$.mediaWifiOnly.set(true)
  watch$.mediaLimitMB.set(1024)
  watch$.postsPerSource.set(100)
  watch$.instagramIncludeReels.set(true)
  watch$.mutedKeywords.set([])
  watch$.timelineNotify.set({})
  watch$.feedNotify.set(false)
}

describe('watch transfer', () => {
  beforeEach(reset)

  it('carries which timelines and whether the whole feed notify, to turn on once permission is given', () => {
    watch$.watch({ site: 'x', handle: 'jack' })
    const id = watch$.createTimeline('Friends', ['x:jack'])
    const news = watch$.createTimeline('News', [])
    watch$.createTimeline('Art', [])
    watch$.setTimelineNotify(id, true)
    watch$.setTimelineNotify(news, false)
    watch$.feedNotify.set(true)
    watch$.instagramIncludeReels.set(false)

    const backup = normalizeWatchBackup(JSON.parse(JSON.stringify(createWatchBackup())))!
    expect(backup.feedNotify).toBe(true)
    expect(backup.instagramIncludeReels).toBe(false)
    expect(backup.timelines).toEqual([
      { name: 'Friends', notify: true },
      { name: 'News', notify: false },
      { name: 'Art' },
    ])
    expect(backup.profiles[0].timeline).toBe('Friends')

    reset()
    applyWatchBackup(backup)
    expect(watch$.instagramIncludeReels.get()).toBe(false)
    // On is left for enableTimelineNotifications, which asks for permission first; off needs none.
    const [friends, newsHere] = watch$.timelines.get().map((timeline) => timeline.id)
    expect(watch$.timelineNotify.get()).toEqual({ [newsHere]: false })
    expect(watch$.feedNotify.get()).toBe(false)
    expect(watchNotifyTimelineIds(backup)).toEqual([undefined, friends])
  })

  it('carries the muted keywords, added to those muted already', () => {
    watch$.mutedKeywords.set(['Spoiler', 'world cup'])
    const backup = normalizeWatchBackup({ ...createWatchBackup(), mutedKeywords: ['Spoiler', 'world cup', 'spoiler', '', 3] })!
    expect(backup.mutedKeywords).toEqual(['Spoiler', 'world cup'])
    watch$.mutedKeywords.set(['SPOILER', 'ad'])
    applyWatchBackup(backup)
    expect(watch$.mutedKeywords.get()).toEqual(['SPOILER', 'ad', 'world cup'])
  })

  it('exports the sources and timelines without what was read from the sites', () => {
    watch$.watch({ site: 'x', handle: 'Jack' })
    watch$.updateProfile('x:jack', { name: 'Jack', avatar: 'https://a', lastCheckedAt: 1, error: 'boom', notify: true, checkIntervalMinutes: 30 })
    watch$.watch({ site: 'reddit', handle: 'r/rust' })
    watch$.setNotify('reddit:r/rust', false)
    watch$.watch({ site: 'x', handle: 'ev' })
    watch$.createTimeline('Friends', ['x:jack'])

    const backup = createWatchBackup()
    expect(backup.profiles).toEqual([
      { site: 'x', handle: 'Jack', name: 'Jack', notify: true, checkIntervalMinutes: 30, timeline: 'Friends' },
      { site: 'reddit', handle: 'r/rust', notify: false },
      { site: 'x', handle: 'ev' },
    ])
    expect(normalizeWatchBackup(backup)?.profiles.map((source) => source.notify)).toEqual([true, false, undefined])
    expect(backup.timelines).toEqual([{ name: 'Friends' }])
    expect(backup.checkIntervalMinutes).toBe(60)
    expect(backup.postsPerSource).toBe(100)
  })

  it('drops sources that cannot be watched and timelines of a source that the backup does not have', () => {
    const backup = normalizeWatchBackup({
      checkIntervalMinutes: -5,
      profiles: [
        { site: 'x', handle: 'jack', notify: 'yes', timeline: ' a ' },
        { site: 'x', handle: 'JACK' },
        { site: 'myspace', handle: 'tom' },
        { site: 'reddit', handle: 'nope' },
        { site: 'mastodon', handle: 'user@mastodon.social', url: 'javascript:alert(1)', timeline: 'Gone' },
        null,
      ],
      timelines: [
        { name: 'A', checkIntervalMinutes: 30 },
        { name: ' a ', mediaOnly: true, checkIntervalMinutes: 180 },
        { name: '' },
      ],
    })
    expect(backup).toEqual({
      profiles: [
        { site: 'x', handle: 'jack', timeline: 'A' },
        { site: 'mastodon', handle: 'user@mastodon.social' },
      ],
      timelines: [{ name: 'A', checkIntervalMinutes: 30, mediaOnly: true }],
    })
  })

  it('adds new sources, keeps the ones watched in their timelines, and merges timelines by name', () => {
    watch$.watch({ site: 'bluesky', handle: 'alice.bsky.social' })
    watch$.watch({ site: 'x', handle: 'jack' })
    setProfilePosts('bluesky:alice.bsky.social', [{ key: 'k', createdAtMs: 1, firstSeenAt: 0 } as any])
    watch$.createTimeline('Friends', ['bluesky:alice.bsky.social'])

    const result = applyWatchBackup({
      checkIntervalMinutes: 120,
      postsPerSource: 200,
      profiles: [
        { site: 'bluesky', handle: 'alice.bsky.social', notify: true, timeline: 'News' },
        { site: 'x', handle: 'jack', timeline: 'News' },
        { site: 'reddit', handle: 'r/rust', checkIntervalMinutes: 30, notify: false, timeline: 'friends' },
      ],
      timelines: [{ name: 'friends' }, { name: 'News', checkIntervalMinutes: 180 }],
    })

    expect(result).toEqual({ added: 1, existing: 2 })
    expect(
      watchNotifyKeys({ profiles: [{ site: 'bluesky', handle: 'Alice.bsky.social', notify: true }, { site: 'x', handle: 'jack' }], timelines: [] }),
    ).toEqual(['bluesky:alice.bsky.social'])
    expect(watch$.checkIntervalMinutes.get()).toBe(120)
    expect(watch$.postsPerSource.get()).toBe(200)
    expect(getProfilePosts('bluesky:alice.bsky.social')).toHaveLength(1)
    const profiles = watch$.profiles.get()
    expect(profiles.map((profile) => profile.key)).toEqual(['bluesky:alice.bsky.social', 'x:jack', 'reddit:r/rust'])
    // Left for enableWatchNotifications, which asks for permission first.
    expect(profiles[0].notify).toBeUndefined()
    expect(profiles[2].checkIntervalMinutes).toBe(30)
    // Off needs no permission.
    expect(profiles[2].notify).toBe(false)
    const timelines = watch$.timelines.get()
    expect(timelines.map(({ name, checkIntervalMinutes }) => ({ name, checkIntervalMinutes }))).toEqual([
      { name: 'Friends', checkIntervalMinutes: undefined },
      { name: 'News', checkIntervalMinutes: 180 },
    ])
    const [friends, news] = timelines.map((timeline) => timeline.id)
    // Alice was in Friends here, and stays there; jack was in none, and goes in News.
    expect(profiles.map((profile) => profile.timelineId)).toEqual([friends, news, friends])
  })

  it('carries which timelines are pinned to the new tab page, and which show only photos and videos', () => {
    watch$.watch({ site: 'x', handle: 'jack' })
    const pinnedId = watch$.createTimeline('Friends', ['x:jack'])
    watch$.updateTimeline(pinnedId, { pinned: true })
    const newsId = watch$.createTimeline('News', [])
    watch$.updateTimeline(newsId, { mediaOnly: true })
    const backup = normalizeWatchBackup(createWatchBackup())!
    expect(backup.timelines).toEqual([
      { name: 'Friends', pinned: true },
      { name: 'News', mediaOnly: true },
    ])

    reset()
    watch$.createTimeline('friends', [])
    applyWatchBackup(backup)
    expect(watch$.timelines.get().map(({ name, pinned, mediaOnly }) => ({ name, pinned, mediaOnly }))).toEqual([
      { name: 'friends', pinned: true, mediaOnly: undefined },
      { name: 'News', pinned: undefined, mediaOnly: true },
    ])
  })

  it('reads profile pages and the RSS feeds of the sites', () => {
    expect(sourceFromUrl('https://www.reddit.com/r/rust/.rss')).toEqual({ site: 'reddit', handle: 'r/rust' })
    expect(sourceFromUrl('https://old.reddit.com/user/spez.rss')).toEqual({ site: 'reddit', handle: 'u/spez' })
    expect(sourceFromUrl('https://mastodon.social/@Gargron.rss')).toEqual({ site: 'mastodon', handle: 'Gargron@mastodon.social' })
    expect(sourceFromUrl('https://bsky.app/profile/alice.bsky.social/rss')).toEqual({ site: 'bluesky', handle: 'alice.bsky.social' })
    expect(sourceFromUrl('https://mastodon.social/users/Gargron.atom')).toEqual({ site: 'mastodon', handle: 'Gargron@mastodon.social' })
    expect(sourceFromUrl('https://mastodon.social/users/Gargron.rss')).toEqual({ site: 'mastodon', handle: 'Gargron@mastodon.social' })
    expect(sourceFromUrl('x.com/jack')).toEqual({ site: 'x', handle: 'jack' })
    expect(sourceFromUrl('https://x.com/rss')).toEqual({ site: 'x', handle: 'rss' })
    expect(sourceFromUrl('https://x.com/home')).toBeNull()
  })

  it('takes any other address for a web feed', () => {
    const feed = (handle: string) => ({ site: 'rss' as const, handle })
    expect(sourceFromUrl('https://example.com/Feed.xml#top')).toEqual(feed('https://example.com/Feed.xml'))
    expect(sourceFromUrl('feed://example.com/rss')).toEqual(feed('https://example.com/rss'))
    expect(sourceFromUrl('feed:http://example.com/rss')).toEqual(feed('http://example.com/rss'))
    expect(sourceFromUrl('blog.example.com')).toEqual(feed('https://blog.example.com/'))
    expect(sourceFromUrl('https://mastodon.social/tags/puppy.rss')).toEqual(feed('https://mastodon.social/tags/puppy.rss'))
    expect(sourceFromUrl('https://www.reddit.com/domain/github.com/.rss')).toEqual(feed('https://www.reddit.com/domain/github.com/.rss'))
    expect(sourceFromUrl('hello')).toBeNull()
    expect(sourceFromUrl('mailto:a@example.com')).toBeNull()
  })

  it('carries web feeds in a backup and a synced row, their address in its own case', () => {
    const handle = 'https://example.com/Feed?id=AbC'
    watch$.watch({ site: 'rss', handle })
    const backup = normalizeWatchBackup(JSON.parse(JSON.stringify(createWatchBackup())))!
    expect(backup.profiles).toEqual([{ site: 'rss', handle }])
    expect(watch$.profiles[0].key.get()).toBe(`rss:${handle}`)
    const row = { id: `rss:${handle}`, json: { site: 'rss', handle, addedAt: 5 }, updated_at: '2026-12-30T00:00:00Z' }
    expect(parseSourceRow(row)).toEqual({ site: 'rss', handle, addedAt: 5 })
    expect(normalizeWatchBackup({ profiles: [{ site: 'rss', handle: 'javascript:alert(1)' }] })!.profiles).toEqual([])
  })

  it('reads an OPML file with its folders as timelines, a source in two folders in the first', () => {
    const list = parseSourceList(`<?xml version="1.0"?>
<opml version="2.0">
  <body>
    <outline text="Tech &amp; Code" title="Tech &amp; Code">
      <outline type="rss" text="r/rust" xmlUrl="https://www.reddit.com/r/rust/.rss" htmlUrl="https://www.reddit.com/r/rust/"/>
      <outline type="rss" text="Blog" xmlUrl="https://example.com/feed.xml"/>
      <outline type="rss" text="Gargron" xmlUrl='https://mastodon.social/@Gargron.rss'></outline>
    </outline>
    <outline type="rss" text="Alice" xmlUrl="https://bsky.app/profile/alice.bsky.social/rss"/>
    <outline type="rss" text="Again" xmlUrl="https://www.reddit.com/r/Rust/.rss"/>
    <outline text="News">
      <outline type="rss" text="Gargron again" xmlUrl="https://mastodon.social/@Gargron.rss"/>
    </outline>
  </body>
</opml>`)
    expect(list.profiles).toEqual([
      { site: 'reddit', handle: 'r/rust', timeline: 'Tech & Code' },
      { site: 'rss', handle: 'https://example.com/feed.xml', name: 'Blog', timeline: 'Tech & Code' },
      { site: 'mastodon', handle: 'Gargron@mastodon.social', timeline: 'Tech & Code' },
      { site: 'bluesky', handle: 'alice.bsky.social' },
    ])
    expect(list.timelines).toEqual([{ name: 'Tech & Code' }])
    expect(list.unrecognized).toBe(0)
  })

  it('reads a list of links', () => {
    const list = parseSourceList('# my sources\nhttps://x.com/jack\nhttps://www.instagram.com/natgeo/, threads.com/@zuck\nhello\n')
    expect(list.profiles).toEqual([
      { site: 'x', handle: 'jack' },
      { site: 'instagram', handle: 'natgeo' },
      { site: 'threads', handle: 'zuck' },
    ])
    expect(list.timelines).toEqual([])
    expect(list.unrecognized).toBe(1)
  })
})
