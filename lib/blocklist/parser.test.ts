import { describe, expect, it } from 'bun:test'
import { DEFAULT_BLOCKLIST_EXPIRY_MS, getAdvertisedExpiryMs, mergeFilterListsAsync, parseFilterList, shouldBlockHost } from './parser'

describe('parseFilterList', () => {
  it('extracts host-only block and allow rules while ignoring unsupported syntax', () => {
    const parsed = parseFilterList(`
! Title: Example
! Expires: 12 hours
||ads.example.com^
@@||cdn.ads.example.com^
0.0.0.0 tracker.example
example.org
||path.example.com/foo^
example.net$image
||third-party.example^$third-party
@@||allow.third-party.example^$third-party
||amazonaws.com^$domain=animeflv.net|uploadhaven.com
||scoped.example^$third-party,domain=~foo.example
||badfilter.example^$badfilter
news.example##.promo
`)

    expect(parsed.blockedHosts).toEqual(['ads.example.com', 'example.org', 'third-party.example', 'tracker.example'])
    expect(parsed.allowedHosts).toEqual(['allow.third-party.example', 'cdn.ads.example.com'])
    expect(parsed.cosmeticFilters).toEqual(['news.example##.promo'])
    expect(parsed.cosmeticExceptions).toEqual([])
    expect(parsed.expiresInMs).toBe(12 * 60 * 60 * 1000)
  })

  it('falls back to the default expiry when the list header does not advertise one', () => {
    expect(getAdvertisedExpiryMs('! no expiry header')).toBe(DEFAULT_BLOCKLIST_EXPIRY_MS)
  })

  it('merges multiple lists without changing host semantics', async () => {
    const parsed = await mergeFilterListsAsync([
      `
||ads.example.com^
0.0.0.0 tracker.example
`,
      `
@@||cdn.ads.example.com^
ads.example.com
`,
    ])

    expect(parsed.blockedHosts).toEqual(['ads.example.com', 'tracker.example'])
    expect(parsed.allowedHosts).toEqual(['cdn.ads.example.com'])
    expect(parsed.cosmeticFilters).toEqual([])
    expect(parsed.cosmeticExceptions).toEqual([])
  })
})

describe('shouldBlockHost', () => {
  it('allows a more specific exception to override a broader block', () => {
    expect(shouldBlockHost('img.cdn.ads.example.com', new Set(['example.com']), new Set(['ads.example.com']))).toBe(
      false,
    )
  })

  it('keeps a more specific block over a broader allow', () => {
    expect(shouldBlockHost('img.ads.example.com', new Set(['ads.example.com']), new Set(['example.com']))).toBe(true)
  })

  it('blocks ad exchange subdomains from a broader host rule', () => {
    expect(shouldBlockHost('zks1-ib.adnxs.com', new Set(['adnxs.com']), new Set())).toBe(true)
  })

  it('lets an exact allow win on a tie', () => {
    expect(shouldBlockHost('ads.example.com', new Set(['ads.example.com']), new Set(['ads.example.com']))).toBe(false)
  })
})

describe('cosmetic selectors', () => {
  const kept = (selector: string) => parseFilterList(`example.com##${selector}`).cosmeticFilters.length === 1

  it('keeps quoted and escaped punctuation', () => {
    for (const selector of [
      '.ad',
      'a[style="width:100%;height:100%;"]',
      '[href*="@"]',
      '[style*="background:url(https://example.com/"]',
      '.\\[\\@media\\(min-width\\:520px\\)\\]\\:px-\\[20px\\]',
      '.row:not(:has(> [id^="a"])) > div:nth-child(2n+1)',
    ]) {
      expect(kept(selector)).toBe(true)
    }
  })

  it('drops selectors that could add CSS of their own', () => {
    for (const selector of [
      'a{} body{background:url(//evil)} b',
      '.banner {height: 1px !important}',
      'x;@import "//evil"',
      'a/*',
      'a[b="c] {} d',
      'a[b="c\\"]{} d',
      ':is(a',
      'a)',
      'url(x" ){} body{background:red} a[b="")',
      ':url(x" ){} body{background:red} a[b="")',
      'u\\72l(x" ){} body{background:red} a[b="")',
      'a\\',
    ]) {
      expect(kept(selector)).toBe(false)
    }
  })

  it('scans long selectors in linear time', () => {
    const start = performance.now()
    expect(kept('.a:not(.b)'.repeat(100_000))).toBe(true)
    expect(performance.now() - start).toBeLessThan(2_000)
  })
})
