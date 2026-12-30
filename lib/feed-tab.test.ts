import { describe, expect, it } from 'bun:test'
import { FEED_TAB_URL, feedTabUrl, getFeedTimelineId, isFeedTabUrl, parsePostLink } from './feed-tab'

describe('isFeedTabUrl', () => {
  it('tells the feed tab from web pages', () => {
    expect(isFeedTabUrl(FEED_TAB_URL)).toBe(true)
    expect(isFeedTabUrl(`${FEED_TAB_URL}?id=abc`)).toBe(true)
    expect(isFeedTabUrl('nora://feeds')).toBe(false)
    expect(isFeedTabUrl('https://feed')).toBe(false)
    expect(isFeedTabUrl('')).toBe(false)
    expect(isFeedTabUrl(undefined)).toBe(false)
  })
})

describe('feedTabUrl', () => {
  it('names the timeline a tab shows, and none for the whole feed', () => {
    expect(feedTabUrl()).toBe(FEED_TAB_URL)
    expect(getFeedTimelineId(feedTabUrl())).toBeUndefined()
    expect(getFeedTimelineId(feedTabUrl('a b'))).toBe('a b')
    expect(getFeedTimelineId('https://x.com/?timeline=a')).toBeUndefined()
  })
})

describe('parsePostLink', () => {
  it('reads the address of the post, and only of a web page', () => {
    const url = 'http://example.com/a?b=1+2&c=%20d#e'
    expect(parsePostLink(`nora://post?url=${encodeURIComponent(url)}`)).toBe(url)
    expect(parsePostLink('nora://post?url=javascript%3Aalert(1)')).toBeNull()
    expect(parsePostLink('nora://post')).toBeNull()
    expect(parsePostLink('nora://posts.example.com/?url=https://x.com')).toBeNull()
  })
})
