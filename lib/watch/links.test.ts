import { describe, expect, it } from 'bun:test'
import { htmlToText } from './html'
import { expandBlueskyLinks } from './sites/bluesky'
import { escapeLink, linkLabel, splitLinks, unwrapMetaLink, withCardLink } from './links'

const urls = (text: string) => splitLinks(text).flatMap((part) => part.url ?? [])

describe('splitLinks', () => {
  it('splits a text into its links and what is between them', () => {
    expect(splitLinks('See https://a.example/x?y=1.\nAnd www.b.example/ too')).toEqual([
      { text: 'See ' },
      { text: 'a.example/x?y=1', url: 'https://a.example/x?y=1' },
      { text: '.\nAnd ' },
      { text: 'b.example', url: 'https://www.b.example/' },
      { text: ' too' },
    ])
    expect(splitLinks('no link, not even a.b or me@www.example.com')).toEqual([{ text: 'no link, not even a.b or me@www.example.com' }])
    expect(splitLinks('')).toEqual([])
  })

  it('leaves out the punctuation around a link', () => {
    expect(urls('(https://a.example/x), "https://b.example/y"! [z](https://c.example/z)')).toEqual([
      'https://a.example/x', 'https://b.example/y', 'https://c.example/z',
    ])
    expect(urls('https://en.wikipedia.org/wiki/Nora_(name)')).toEqual(['https://en.wikipedia.org/wiki/Nora_(name)'])
    expect(urls('https://a.example/@me/1#part_')).toEqual(['https://a.example/@me/1#part_'])
  })

  it('ends a link at text written right after it', () => {
    expect(urls('詳しくはhttps://a.example/xを見て')).toEqual(['https://a.example/x'])
    expect(urls('看https://a.example/x。好')).toEqual(['https://a.example/x'])
    for (const after of ['👇', '🇯🇵', '—and', '\u200b', '\u2069']) expect(urls(`https://a.example/x${after}`)).toEqual(['https://a.example/x'])
  })

  it('does not link an address cut short, or none', () => {
    expect(urls('read https://a.example/lon…')).toEqual([])
    expect(urls('https:// and www. and https://localhost')).toEqual([])
  })
})

it('keeps an address whole that is not all ASCII, and shows it as it reads', () => {
  const raw = 'https://ja.wikipedia.org/wiki/日本?a=1&b=2'
  const url = escapeLink(raw)
  expect(url).toBe('https://ja.wikipedia.org/wiki/%E6%97%A5%E6%9C%AC?a=1&b=2')
  expect(escapeLink(url)).toBe(url)
  expect(urls(htmlToText(`<p>見て<a href="${raw.replace('&', '&amp;')}">日本</a>を</p>`))).toEqual([url])
  const facet = { index: { byteStart: 4, byteEnd: 8 }, features: [{ $type: 'app.bsky.richtext.facet#link', uri: raw }] }
  expect(urls(expandBlueskyLinks('see link', [facet]))).toEqual([url])
  expect(linkLabel(url)).toBe('ja.wikipedia.org/wiki/日本?a=1&b=2')
  expect(linkLabel('https://a.example/%E6%97')).toBe('a.example/%E6%97')
})

it('shortens a long link', () => {
  expect(linkLabel('https://www.a.example/')).toBe('a.example')
  const label = linkLabel(`https://a.example/${'x'.repeat(60)}`)
  expect(label).toHaveLength(40)
  expect(label.endsWith('…')).toBe(true)
})

it('tells where a link through a page of Meta leads', () => {
  expect(unwrapMetaLink('https://l.threads.com/?u=https%3A%2F%2Fa.example%2Fx%3Fy%3D1&e=AU')).toBe('https://a.example/x?y=1')
  expect(unwrapMetaLink('https://l.facebook.com/l.php?h=1&u=https%3A%2F%2Fa.example%2F')).toBe('https://a.example/')
  expect(unwrapMetaLink('https://a.example/?u=https%3A%2F%2Fb.example')).toBe('https://a.example/?u=https%3A%2F%2Fb.example')
})

it('adds the link of a card only to a text without one', () => {
  expect(withCardLink('Look', 'https://a.example/x')).toBe('Look\nhttps://a.example/x')
  expect(withCardLink('', 'https://a.example/x')).toBe('https://a.example/x')
  expect(withCardLink('Look https://sho.rt/1', 'https://a.example/x')).toBe('Look https://sho.rt/1')
  expect(withCardLink('Look', undefined)).toBe('Look')
})
