import { afterEach, expect, it } from 'bun:test'
import { fetchRss } from './rss'

const originalFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = originalFetch
})

const FEED = '<rss><channel><title>Blog</title><item><title>One</title><link>https://blog.example/1</link></item></channel></rss>'
const PAGE = '<html><head><link rel="alternate" type="application/rss+xml" href="/feed/"></head></html>'

const serve = (pages: Record<string, string>) => {
  const asked: string[] = []
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    return url in pages ? new Response(pages[url]) : new Response('', { status: 404 })
  }) as unknown as typeof fetch
  return asked
}

const read = (handle: string) => fetchRss(handle, '', 'manual', Date.now() + 5000)

it('reads the feed a page links to, and next time without the page', async () => {
  const asked = serve({ 'https://blog.example/': PAGE, 'https://blog.example/feed/': FEED })
  expect((await read('https://blog.example/')).posts[0]).toMatchObject({ title: 'One', handle: 'https://blog.example/' })
  await read('https://blog.example/')
  expect(asked).toEqual(['https://blog.example/', 'https://blog.example/feed/', 'https://blog.example/feed/'])

  // Moved: it fails once, and the page is then asked again.
  const moved = serve({ 'https://blog.example/': PAGE.replace('/feed/', '/new'), 'https://blog.example/new': FEED })
  await expect(read('https://blog.example/')).rejects.toThrow('HTTP 404')
  expect((await read('https://blog.example/')).info.name).toBe('Blog')
  expect(moved).toEqual(['https://blog.example/feed/', 'https://blog.example/', 'https://blog.example/new'])
})

it('does not ask as a browser, whose version sites can refuse as old', async () => {
  let agent = ''
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    agent = new Headers(init.headers).get('user-agent') || ''
    return new Response(FEED)
  }) as unknown as typeof fetch
  await read('https://strict.example/feed')
  expect(agent).toContain('RSS reader')
  expect(agent).not.toContain('Chrome')
})

it('tells of a page without a feed', async () => {
  serve({ 'https://plain.example/': '<html></html>' })
  await expect(read('https://plain.example/')).rejects.toThrow('no feed at this address')
})
