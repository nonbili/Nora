import { describe, expect, it } from 'bun:test'
import { mergeWatchPosts } from '../posts'
import { findFeedLink, parseFeedDate, parseWebFeed } from './rss'

const FEED = 'https://example.com/feed.xml'
const NOW = Date.UTC(2026, 11, 30)

const rss = (items: string, channel = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Town &amp; news</title><atom:link href="${FEED}" rel="self"/><link>https://example.com/</link>${channel}${items}</channel></rss>`

describe('web feeds', () => {
  it('reads RSS, with an article as its title, how it starts and its picture', () => {
    const { info, posts } = parseWebFeed(
      rss(
        `<item><title>Power &#38; water</title><link>/a?x=1&amp;y=2</link><guid isPermaLink="false">12</guid><pubDate>Tue, 29 Dec 2026 10:00:00 +0100</pubDate>
        <description><![CDATA[<p>Off&nbsp;on <a href="/m">Monday</a>.</p><p>Back&hellip;</p>]]></description>
        <content:encoded><![CDATA[<img width="1" height="1" src="/pixel"><img src="/a.jpg">]]></content:encoded></item>`,
        '<image><url>/logo.png</url><title>Logo</title></image>',
      ),
      FEED,
      FEED,
      NOW,
    )!
    expect(info).toEqual({ name: 'Town & news', avatar: 'https://example.com/logo.png', url: 'https://example.com/' })
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({
      site: 'rss',
      handle: FEED,
      url: 'https://example.com/a?x=1&y=2',
      title: 'Power & water',
      text: 'Off on Monday.\n\nBack…',
      image: 'https://example.com/a.jpg',
      media: [],
      createdAtMs: Date.UTC(2026, 11, 29, 9),
    })
    // A number is only the item's in its own feed.
    const other = parseWebFeed(rss('<item><title>b</title><guid>12</guid></item>'), 'https://other.example/', FEED, NOW)!
    expect(other.posts[0].id).not.toBe(posts[0].id)
  })

  it('reads the photos of a post without a title, and one that is only a link', () => {
    const { posts } = parseWebFeed(
      rss(`<item><guid>https://m.example/1</guid><link>https://m.example/1</link><description>&lt;p&gt;Puppy&lt;/p&gt;</description><pubDate>Tue, 29 Dec 2026 10:00:00 GMT</pubDate>
        <media:content url="https://m.example/1.jpg" type="image/jpeg" medium="image"/></item>
        <item><link>https://www.example.com/only</link><pubDate>Mon, 28 Dec 2026 10:00:00 GMT</pubDate></item>`),
      FEED,
      FEED,
      NOW,
    )!
    expect(posts[0]).toMatchObject({ text: 'Puppy', media: [{ type: 'image', url: 'https://m.example/1.jpg' }] })
    expect(posts[0].title).toBeUndefined()
    expect(posts[1]).toMatchObject({ title: 'example.com/only', text: '', url: 'https://www.example.com/only' })
  })

  it('keeps every photo of a post that has no text either', () => {
    const { posts } = parseWebFeed(
      rss('<item><link>https://m.example/1</link><media:content url="/1.jpg" medium="image"/><media:content url="/2.jpg" medium="image"/></item>'),
      FEED,
      FEED,
      NOW,
    )!
    expect(posts[0].title).toBeUndefined()
    expect(posts[0].media?.map((item) => item.url)).toEqual(['https://example.com/1.jpg', 'https://example.com/2.jpg'])
  })

  it('takes only formatting out of the titles of RSS', () => {
    const titles = ['Option&lt;T&gt; and Result&lt;T, E&gt;', 'Fix a&lt;b comparison', 'if a&lt;b &amp;&amp; c&gt;d', 'The &lt;dialog&gt; element', '&lt;b class="x"&gt;Bold&lt;/b&gt; it&amp;#8217;s']
    const { posts } = parseWebFeed(rss(titles.map((title) => `<item><title>${title}</title></item>`).join('')), FEED, FEED, NOW)!
    expect(posts.map((post) => post.title)).toEqual(['Option<T> and Result<T, E>', 'Fix a<b comparison', 'if a<b && c>d', 'The <dialog> element', 'Bold it’s'])
  })

  it('reads Atom with a prefix or MIME types, and RSS 1.0 without a prefix', () => {
    const atom = parseWebFeed(
      `<atom:feed xmlns:atom="http://www.w3.org/2005/Atom"><atom:title>Prefixed</atom:title><atom:entry><atom:id>1</atom:id><atom:title>One</atom:title><atom:link href="/1"/><atom:content type="text/html">&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;</atom:content><media:thumbnail url="/1.jpg"/></atom:entry>
      <atom:entry><atom:title>Two</atom:title><atom:content type="application/xhtml+xml"><div>Hi <img src="/2.jpg"/></div></atom:content></atom:entry></atom:feed>`,
      FEED,
      FEED,
      NOW,
    )!
    expect(atom.info.name).toBe('Prefixed')
    expect(atom.posts[0]).toMatchObject({ title: 'One', text: 'Hello world', url: 'https://example.com/1', image: 'https://example.com/1.jpg' })
    expect(atom.posts[1]).toMatchObject({ text: 'Hi', image: 'https://example.com/2.jpg' })
    const rdf = parseWebFeed('<RDF><channel><title>Old</title></channel><item><title>One</title></item></RDF>', FEED, FEED, NOW)!
    expect(rdf.posts[0].title).toBe('One')
  })

  it('reads Atom, as of a YouTube channel', () => {
    const { info, posts } = parseWebFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom"><link rel="self" href="https://yt.example/feed"/><title>Channel</title><link rel="alternate" href="https://yt.example/c"/>
      <entry><id>yt:video:abc</id><title>A &lt;b&gt; tag</title><link rel="alternate" href="https://yt.example/watch?v=abc"/><published>2026-12-29T10:00:00+00:00</published><updated>2026-12-30T00:00:00+00:00</updated>
      <media:group><media:content url="https://yt.example/v/abc" type="application/x-shockwave-flash"/><media:thumbnail url="https://yt.example/abc.jpg"/><media:description>One
two</media:description></media:group></entry>
      <entry><id>urn:2</id><title type="html">&lt;i&gt;Two&lt;/i&gt;</title><link href="/2"/><updated>2026-12-28T10:00:00Z</updated><content type="xhtml"><div><p>In <b>XHTML</b></p></div></content></entry></feed>`,
      FEED,
      FEED,
      NOW,
    )!
    expect(info).toMatchObject({ name: 'Channel', url: 'https://yt.example/c' })
    expect(posts[0]).toMatchObject({
      id: 'yt:video:abc',
      title: 'A <b> tag',
      text: 'One\ntwo',
      image: 'https://yt.example/abc.jpg',
      media: [],
      createdAtMs: Date.UTC(2026, 11, 29, 10),
    })
    expect(posts[1]).toMatchObject({ title: 'Two', text: 'In XHTML', url: 'https://example.com/2' })
  })

  it('reads JSON Feed and RSS 1.0', () => {
    const json = parseWebFeed(
      JSON.stringify({
        version: 'https://jsonfeed.org/version/1.1',
        title: 'JSON',
        home_page_url: 'https://example.com/',
        items: [{ id: 1, url: 'https://example.com/1', title: 'One', content_html: '<p>Text</p>', date_published: '2026-12-29T10:00:00Z', image: '/1.png' }],
      }),
      FEED,
      FEED,
      NOW,
    )!
    expect(json.info).toMatchObject({ name: 'JSON', url: 'https://example.com/' })
    expect(json.posts[0]).toMatchObject({ title: 'One', text: 'Text', image: 'https://example.com/1.png' })

    const rdf = parseWebFeed(
      '<rdf:RDF><channel><title>Old</title></channel><item rdf:about="https://example.com/1"><title>One</title><link>https://example.com/1</link><dc:date>2026-12-29T10:00:00Z</dc:date></item></rdf:RDF>',
      FEED,
      FEED,
      NOW,
    )!
    expect(rdf.info.name).toBe('Old')
    expect(rdf.posts[0]).toMatchObject({ title: 'One', createdAtMs: Date.UTC(2026, 11, 29, 10) })
  })

  it('does not turn an opaque JSON Feed item ID into an article link', () => {
    const source = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      title: 'JSON',
      items: [{ id: 'story-42', content_text: 'A story with no article URL' }],
    })
    const { posts } = parseWebFeed(source, FEED, FEED, NOW)!
    expect(posts[0].id).toEndWith('-story-42')
    expect(posts[0].url).toBe('https://example.com/')
  })

  it('does not use an Atom ID as an alternate link even when it looks like a URL', () => {
    const { posts } = parseWebFeed(
      '<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>https://example.com/ids/42</id><title>A story</title></entry></feed>',
      FEED,
    )!
    expect(posts[0]).toMatchObject({ id: 'https://example.com/ids/42', url: 'https://example.com/' })
  })

  it('only uses an RSS GUID as a link when it is a permalink', () => {
    const { posts } = parseWebFeed(
      rss('<item><guid isPermaLink="false">https://example.com/ids/42</guid><title>One</title></item>' +
        '<item><guid>https://example.com/articles/43</guid><title>Two</title></item>'),
      FEED,
    )!
    expect(posts.map((post) => post.url)).toEqual(['https://example.com/', 'https://example.com/articles/43'])
  })

  it('uses a JSON Feed item ID that is a whole address as its link', () => {
    const source = JSON.stringify({
      version: 'https://jsonfeed.org/version/1.1',
      items: [{ id: 'https://example.com/posts/42', content_text: 'Hello' }],
    })
    expect(parseWebFeed(source, FEED, FEED, NOW)!.posts[0].url).toBe('https://example.com/posts/42')
  })

  it('does not give away the address of a private feed in an item without a link', () => {
    const feed = 'https://reader:SECRET@example.com/feed.xml?token=SECRET'
    const item = '<item><guid isPermaLink="false">42</guid></item>'
    const read = (channel: string) =>
      parseWebFeed(`<rss version="2.0"><channel>${channel}${item}</channel></rss>`, feed, feed, NOW)!.posts[0]
    expect(read('<link>https://example.com/show</link>')).toMatchObject({ url: 'https://example.com/show', title: 'example.com/show' })
    expect(read('<link>/show</link>')).toMatchObject({ url: 'https://example.com/show', title: 'example.com/show' })
    expect(read('')).toMatchObject({ url: 'https://example.com/', title: 'example.com/' })
  })

  it('keeps the time an item without a date was first read', () => {
    const read = (items: string, now: number) => parseWebFeed(rss(items), FEED, FEED, now)!.posts
    const one = '<item><title>One</title><link>https://example.com/1</link></item>'
    const two = '<item><title>Two</title><link>https://example.com/2</link></item>'
    const first = mergeWatchPosts([], read(one, NOW), { now: NOW, initial: true }).posts
    const later = mergeWatchPosts(first, read(two + one, NOW + 5000), { now: NOW + 5000, initial: false })
    expect(later.posts.map((post) => [post.title, post.createdAtMs])).toEqual([['Two', NOW + 5000], ['One', NOW]])
    expect(later.fresh.map((post) => post.title)).toEqual(['Two'])
  })

  it('reads dates as feeds write them', () => {
    expect(parseFeedDate('Tue, 29 Dec 2026 10:00:00 EST')).toBe(Date.UTC(2026, 11, 29, 15))
    expect(parseFeedDate('9 December 26 1:05 +0530')).toBe(Date.UTC(2026, 11, 8, 19, 35))
    expect(parseFeedDate('2026-12-29 10:00:00 +0100')).toBe(Date.UTC(2026, 11, 29, 9))
    expect(parseFeedDate('2026-12-29 10:00:00 UTC')).toBe(Date.UTC(2026, 11, 29, 10))
    expect(parseFeedDate('2026-12-29T10:00:00.123456+01:00')).toBe(Date.UTC(2026, 11, 29, 9, 0, 0, 123))
    expect(parseFeedDate('2026-12-29T10:00Z')).toBe(Date.UTC(2026, 11, 29, 10))
    expect(parseFeedDate('2026-12-29')).toBe(Date.UTC(2026, 11, 29))
    expect(parseFeedDate('soon')).toBe(0)
  })

  it('finds the feed of a page, which is not one itself', () => {
    const html = '<!doctype html><html><head><link rel="stylesheet" href="/a.css"><link rel="alternate" type="application/rss+xml" href="/feed/"><link rel="alternate" type="application/rss+xml" href="/comments/feed/"></head></html>'
    expect(parseWebFeed(html, FEED)).toBeNull()
    expect(findFeedLink(html, 'https://blog.example/post')).toBe('https://blog.example/feed/')
    expect(findFeedLink('<html></html>', FEED)).toBeUndefined()
  })
})
