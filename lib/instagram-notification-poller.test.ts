import { describe, expect, it } from 'bun:test'
import '@/lib/i18n'
import {
  instagramDirectQuery,
  instagramShortcode,
  parseInstagramActivity,
  parseInstagramDirect,
  takeNewInstagramItems,
} from './instagram-notification-poller'

const story = (notif_name: string, args: object = {}) => ({
  pk: `pk-${notif_name}`,
  notif_name,
  args: { timestamp: 1766000000.5, text: 'alice mentioned you', profile_name: 'alice', ...args },
})

describe('instagramShortcode', () => {
  it('encodes the post part of a media id', () => {
    expect(instagramShortcode('64_123')).toBe('BA')
    expect(instagramShortcode('9223372036854775807_1')).toBe('H__________')
  })

  it('is empty without a string id', () => {
    expect(instagramShortcode(undefined)).toBe('')
    expect(instagramShortcode('abc')).toBe('')
  })
})

describe('parseInstagramActivity', () => {
  it('keeps mentions, tags and comments, new and old', () => {
    const items = parseInstagramActivity({
      new_stories: [story('mentioned_comment', { media: [{ id: '64_123' }] }), story('comment_like'), story('like')],
      old_stories: [story('comment'), story('usertag'), story('user_followed')],
    })
    expect(items.map((item) => item.id)).toEqual(['pk-mentioned_comment', 'pk-comment', 'pk-usertag'])
    expect(items[0]).toEqual({
      kind: 'mention',
      id: 'pk-mentioned_comment',
      url: 'https://www.instagram.com/p/BA/',
      title: 'Instagram: alice',
      body: 'alice mentioned you',
      createdAtMs: 1766000000500,
    })
    expect(items[1].url).toBe('https://www.instagram.com/notifications/')
  })

  it('strips the markup of rich text', () => {
    const [item] = parseInstagramActivity({
      new_stories: [story('comment', { text: undefined, rich_text: '{alice|000000|1|user?id=1} commented: hi' })],
    })
    expect(item.body).toBe('alice commented: hi')
  })

  it('throws on an answer of another shape', () => {
    expect(() => parseInstagramActivity({ status: 'fail' })).toThrow()
  })
})

describe('instagramDirectQuery', () => {
  it('sends the tokens of the page', () => {
    const { lsd, body } = instagramDirectQuery(
      '["DTSGInitialData",[],{"token":"a:b"},1],["LSD",[],{"token":"xyz"},2],{"actorID":"178"}',
    )
    const form = new URLSearchParams(body)
    expect(lsd).toBe('xyz')
    expect(form.get('fb_dtsg')).toBe('a:b')
    expect(form.get('lsd')).toBe('xyz')
    expect(form.get('av')).toBe('178')
    expect(form.get('doc_id')).toMatch(/^\d+$/)
    expect(JSON.parse(form.get('variables')!).device_id_for_iris_subscription).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  })

  it('throws on a page without them', () => {
    expect(() => instagramDirectQuery('<html></html>')).toThrow()
  })
})

describe('parseInstagramDirect', () => {
  const message = (id: string, sender_fbid: string, timestamp_ms: string, more: object = {}) => ({
    node: { id, sender_fbid, timestamp_ms, text_body: `text ${id}`, ...more },
  })
  const thread = (edges: object[], more: object = {}) => ({
    node: {
      as_ig_direct_thread: {
        thread_key: '340',
        is_muted: false,
        viewer: { interop_messaging_user_fbid: '1' },
        users: [{ interop_messaging_user_fbid: '2', username: 'bob', full_name: 'Bob' }],
        slide_read_receipts: [{ participant_fbid: '2', watermark_timestamp_ms: '9000' }],
        slide_messages: { edges },
        ...more,
      },
    },
  })
  const parse = (...edges: object[]) =>
    parseInstagramDirect(
      JSON.stringify({ data: { get_slide_mailbox_for_iris_subscription: { threads_by_folder: { edges } } } }),
    )

  it('takes the latest message of a conversation', () => {
    expect(parse(thread([message('b', '2', '2000'), message('a', '2', '1000')]))).toEqual([
      {
        kind: 'dm',
        id: 'b',
        url: 'https://www.instagram.com/direct/t/340/',
        title: 'DM from Bob',
        body: 'text b',
        createdAtMs: 2000,
      },
    ])
  })

  it('skips answered, read and muted conversations', () => {
    const received = message('a', '2', '1000')
    expect(
      parse(
        thread([received, message('b', '1', '2000')]),
        thread([received], { slide_read_receipts: [{ participant_fbid: '1', watermark_timestamp_ms: '1000' }] }),
        thread([received], { is_muted: true }),
        thread([]),
      ),
    ).toEqual([])
  })

  it('has a body for messages without text', () => {
    const body = (more: object) => parse(thread([message('a', '2', '1000', { text_body: null, ...more })]))[0].body
    expect(body({ igd_snippet: 'Bob sent a photo' })).toBe('Bob sent a photo')
    expect(body({})).toBe('Sent you a message')
  })

  it('throws when the inbox is not served', () => {
    expect(() => parseInstagramDirect('{"data":{"get_slide_mailbox_for_iris_subscription":null}}')).toThrow()
    expect(() => parseInstagramDirect('{"errors":[{"message":"execution error"}],"data":null}')).toThrow('execution error')
  })
})

describe('takeNewInstagramItems', () => {
  const item = (createdAtMs: number, id = `${createdAtMs}`) => ({
    kind: 'dm' as const,
    id,
    url: '',
    title: '',
    body: '',
    createdAtMs,
  })

  it('yields nothing on the first poll, then only what is newer', () => {
    const first = takeNewInstagramItems([item(10), item(20)], undefined, 20)
    expect(first).toEqual({ items: [], cursor: { since: 20, ids: ['20'] } })
    const second = takeNewInstagramItems([item(10), item(20), item(30)], first.cursor, 0)
    expect(second).toEqual({ items: [item(30)], cursor: { since: 30, ids: ['30'] } })
  })

  it('yields only what came after a first poll without any, as an old message of a conversation unmuted later', () => {
    const first = takeNewInstagramItems([], undefined, 15)
    expect(takeNewInstagramItems([item(10), item(20)], first.cursor, 0).items).toEqual([item(20)])
  })

  it('yields an item of the same time that was not there before, once', () => {
    const first = takeNewInstagramItems([item(20, 'a')], undefined, 20)
    const second = takeNewInstagramItems([item(20, 'b')], first.cursor, 0)
    expect(second.items).toEqual([item(20, 'b')])
    expect(takeNewInstagramItems([item(20, 'a'), item(20, 'b')], second.cursor, 0).items).toEqual([])
  })
})
