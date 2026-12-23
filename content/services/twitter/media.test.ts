import { afterEach, expect, test } from 'bun:test'
import { filterFetch } from '../../ad-xhr'
import { TwitterService } from '../twitter'
import { getPostId, getPostMedia } from './media'

const variants = [
  { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' },
  { bitrate: 2176000, content_type: 'video/mp4', url: 'https://video.twimg.com/high.mp4?tag=14' },
  { bitrate: 632000, content_type: 'video/mp4', url: 'https://video.twimg.com/low.mp4' },
]
const video = { type: 'video', media_url_https: 'https://pbs.twimg.com/thumb.jpg', expanded_url: 'https://x.com/other/status/9/video/1', video_info: { variants } }
const photo = { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/a.png' }
const quoted = { rest_id: '2', legacy: {}, media_entities2: [photo] }
const newClient = (media: unknown[], extra = {}) =>
  JSON.stringify({
    data: { tweet_result_by_rest_id: { rest_id: '1', result: { rest_id: '1', quoted_tweet_results: { result: quoted }, legacy: { entities: { media: [{ expanded_url: 'x' }] } }, media_entities2: media, ...extra } } },
  })
const oldClient = (media: unknown[]) =>
  JSON.stringify({ data: { tweetResult: { result: { tweet: { rest_id: '1', legacy: { entities: { media: media.slice(0, 1) }, extended_entities: { media } } } } } } })

test('reads the id of a post from its address', () => {
  expect(getPostId('/nasa/status/1')).toBe('1')
  expect(getPostId('/i/status/1/photo/2')).toBe('1')
  expect(getPostId('/nasa')).toBeUndefined()
})

test('takes the best video, shared from another post or not, in both clients', () => {
  const expected = [{ type: 'video' as const, url: 'https://video.twimg.com/high.mp4?tag=14', fileName: '1.mp4' }]
  expect(getPostMedia(newClient([video]), '1')).toEqual(expected)
  expect(getPostMedia(oldClient([video]), '1')).toEqual(expected)
})

test('takes every photo and video at full size, numbered', () => {
  for (const res of [newClient([photo, video]), oldClient([photo, video])]) {
    expect(getPostMedia(res, '1')?.map((item) => [item.url, item.fileName])).toEqual([
      ['https://pbs.twimg.com/media/a.png?name=orig', '1_1.png'],
      ['https://video.twimg.com/high.mp4?tag=14', '1_2.mp4'],
    ])
  }
})

test('tells a post without media from a response of other posts', () => {
  // Not the quoted post's photo.
  expect(getPostMedia(newClient([]), '1')).toEqual([])
  expect(getPostMedia(newClient([video]), '5')).toBeUndefined()
})

test('finds an edited post by an earlier id', () => {
  expect(getPostMedia(newClient([photo], { edit_control: { edit_tweet_ids: ['7', '1'] } }), '7')).toHaveLength(1)
})

const g = globalThis as any
const previous = { document: g.document, window: g.window }
afterEach(() => Object.assign(g, previous))

test('keeps the media of the page\'s post with ad blocking off too, and leaves the response alone', async () => {
  g.document = { location: { href: 'https://x.com/nasa/status/1', pathname: '/nasa/status/1' } }
  g.window = {}
  const body = newClient([video])
  const fetched = filterFetch(new TwitterService(), () => false, (async () => new Response(body)) as unknown as typeof fetch)
  const res = await fetched('https://api.x.com/graphql/abc/TweetResultByRestId')
  expect(await res.text()).toBe(body)
  expect(g.window.__noraPostMedia['1']).toHaveLength(1)
})
