import { describe, expect, it } from 'bun:test'
import { load } from 'cheerio'
import { getInjectedCss } from '../content/css'
import {
  buildUserScriptExecutionSource,
  buildUserScriptFunctionSource,
  builtinUserStyleDefinitionById,
  type BuiltinUserStyleId,
  getEnabledUserScripts,
  getEnabledUserStyleCss,
  isUserScriptExcludedResult,
  matchesAnyExcludeGlob,
  matchesAnyHostGlob,
  matchesAnyStyleHostGlob,
  matchesHostGlob,
  normalizeUserStyles,
  parseUserscriptMetadata,
  stripUserscriptMetadata,
} from './user-styles'

const withBuiltinEnabled = (id: BuiltinUserStyleId) =>
  normalizeUserStyles({
    builtins: {
      [id]: { enabled: true },
    } as any,
    customStyles: [],
  })

describe('user style host matching', () => {
  it('matches exact hosts and wildcards', () => {
    expect(matchesHostGlob('x.com', 'x.com')).toBe(true)
    expect(matchesHostGlob('www.reddit.com', '*.reddit.com')).toBe(true)
    expect(matchesHostGlob('chat.reddit.com', '*.reddit.com')).toBe(true)
    expect(matchesHostGlob('reddit.com', '*.reddit.com')).toBe(false)
  })

  it('covers the www host of a plain domain for styles only, and no other subdomain', () => {
    expect(matchesAnyStyleHostGlob('www.facebook.com', ['facebook.com'])).toBe(true)
    expect(matchesAnyStyleHostGlob('facebook.com', ['facebook.com'])).toBe(true)
    expect(matchesAnyStyleHostGlob('m.facebook.com', ['facebook.com'])).toBe(false)
    expect(matchesAnyStyleHostGlob('facebook.com', ['www.facebook.com'])).toBe(false)
    expect(matchesAnyStyleHostGlob('www.facebook.com', ['m.facebook.com'])).toBe(false)
    expect(matchesHostGlob('www.facebook.com', 'facebook.com')).toBe(false)
  })

  it('matches any glob in a style entry', () => {
    expect(matchesAnyHostGlob('m.facebook.com', ['x.com', '*.facebook.com'])).toBe(true)
    expect(matchesAnyHostGlob('x.com', ['*.facebook.com', 'reddit.com'])).toBe(false)
  })
})

describe('normalizeUserStyles', () => {
  it('fills builtin defaults and drops invalid custom styles', () => {
    const snapshot = normalizeUserStyles({
      builtins: {
        'hide-reddit-game': { enabled: false },
      } as any,
      customStyles: [
        {
          id: 'one',
          name: 'Reddit',
          enabled: true,
          hostGlobs: ['*.reddit.com'],
          css: 'body { color: red; }',
        },
        {
          id: 'two',
          name: '',
          enabled: true,
          hostGlobs: ['https://example.com'],
          css: 'body { color: blue; }',
        },
        {
          id: 'three',
          name: 'Empty CSS',
          enabled: true,
          hostGlobs: ['x.com'],
          css: '   ',
        },
      ],
    })

    expect(snapshot.builtins['hide-reddit-game'].enabled).toBe(false)
    expect(snapshot.builtins['hide-facebook-feed'].enabled).toBe(false)
    expect(snapshot.builtins['hide-x-bottom-nav'].enabled).toBe(true)
    expect(snapshot.builtins['hide-x-home-tabs'].enabled).toBe(false)
    expect(snapshot.customStyles).toHaveLength(1)
    expect(snapshot.customStyles[0]).toMatchObject({
      id: 'one',
      name: 'Reddit',
      hostGlobs: ['*.reddit.com'],
    })
  })

  it('normalizes custom scripts and drops invalid entries', () => {
    const snapshot = normalizeUserStyles({
      customScripts: [
        {
          id: 'one',
          name: 'Reddit script',
          enabled: true,
          hostGlobs: ['*.reddit.com'],
          pinToHeader: true,
          js: 'document.body.dataset.test = "1"',
        },
        {
          id: 'two',
          name: 'Invalid host',
          enabled: true,
          hostGlobs: ['https://example.com'],
          pinToHeader: false,
          js: 'console.log(1)',
        },
        {
          id: 'three',
          name: 'Empty JS',
          enabled: true,
          hostGlobs: ['x.com'],
          pinToHeader: false,
          js: '   ',
        },
      ],
    })

    expect(snapshot.customScripts).toHaveLength(1)
    expect(snapshot.customScripts[0]).toMatchObject({
      id: 'one',
      name: 'Reddit script',
      hostGlobs: ['*.reddit.com'],
      pinToHeader: true,
    })
  })

  it('defaults legacy custom scripts to not pinned', () => {
    const snapshot = normalizeUserStyles({
      customScripts: [
        {
          id: 'legacy',
          name: 'Legacy',
          enabled: true,
          hostGlobs: ['x.com'],
          js: 'console.log("legacy")',
        } as any,
      ],
    })

    expect(snapshot.customScripts[0].pinToHeader).toBe(false)
  })

  it('defaults the enter-as-shift-enter builtin script to off and respects an explicit value', () => {
    const defaults = normalizeUserStyles({})
    expect(defaults.builtinScripts['enter-as-shift-enter'].enabled).toBe(false)

    const enabled = normalizeUserStyles({
      builtinScripts: {
        'enter-as-shift-enter': { enabled: true },
      } as any,
    })
    expect(enabled.builtinScripts['enter-as-shift-enter'].enabled).toBe(true)
  })

  it('includes the builtin script globally only when enabled', () => {
    const off = normalizeUserStyles({})
    expect(getEnabledUserScripts('example.com', off)).toHaveLength(0)

    const on = normalizeUserStyles({
      builtinScripts: {
        'enter-as-shift-enter': { enabled: true },
      } as any,
    })
    const scripts = getEnabledUserScripts('example.com', on)
    expect(scripts).toHaveLength(1)
    expect(scripts[0].id).toBe('enter-as-shift-enter')
    expect(getEnabledUserScripts('chatgpt.com', on)).toHaveLength(1)
  })
})

describe('user style css composition', () => {
  it('includes builtin css only on matching hosts', () => {
    const snapshot = withBuiltinEnabled('hide-reddit-game')

    expect(getEnabledUserStyleCss('www.reddit.com', snapshot)).toContain('shreddit-post[game]')
    expect(getEnabledUserStyleCss('x.com', snapshot)).not.toContain("[role='tablist']")
    expect(getEnabledUserStyleCss('example.com', snapshot)).not.toContain('shreddit-post[game]')
  })

  it('appends matching custom css after builtin css', () => {
    const snapshot = normalizeUserStyles({
      builtins: {
        'hide-reddit-game': { enabled: true },
      } as any,
      customStyles: [
        {
          id: 'custom',
          name: 'Reddit custom',
          enabled: true,
          hostGlobs: ['*.reddit.com'],
          css: '.custom-rule { color: red; }',
        },
      ],
    })

    const css = getInjectedCss('www.reddit.com', {}, snapshot)
    expect(css).toContain('shreddit-post[game]')
    expect(css).toContain('.custom-rule { color: red; }')
    expect(css.indexOf('.custom-rule { color: red; }')).toBeGreaterThan(css.indexOf('shreddit-post[game]'))
  })

  it('keeps always-on site css even when user styles are disabled', () => {
    const snapshot = normalizeUserStyles({
      builtins: {
        'hide-facebook-feed': { enabled: false },
        'hide-reddit-game': { enabled: false },
        'hide-x-bottom-nav': { enabled: false },
        'hide-x-home-tabs': { enabled: false },
        'hide-x-grok': { enabled: false },
        'hide-x-recommendations': { enabled: false },
        'hide-x-engagement-counts': { enabled: false },
      },
      customStyles: [],
    })

    const css = getInjectedCss('www.instagram.com', {}, snapshot)
    expect(css).toContain('._acc8._abpk')
    expect(css).toContain('article:has(.x1fhwpqd.x132q4wb.x5n08af)')
    expect(css).not.toContain('shreddit-post[game]')
  })

  it('includes x home tab css when the builtin is enabled', () => {
    const snapshot = withBuiltinEnabled('hide-x-home-tabs')

    expect(getEnabledUserStyleCss('x.com', snapshot)).toContain("[role='tablist']")
  })

  it('includes Facebook feed CSS on mobile and desktop Facebook hosts only when enabled', () => {
    const off = normalizeUserStyles({})
    const on = withBuiltinEnabled('hide-facebook-feed')

    expect(getEnabledUserStyleCss('m.facebook.com', off)).not.toContain("[role='feed']")
    expect(getEnabledUserStyleCss('m.facebook.com', on)).toContain("[role='feed']")
    expect(getEnabledUserStyleCss('m.facebook.com', on)).toContain('[data-tracking-duration-id]')
    expect(getEnabledUserStyleCss('m.facebook.com', on)).toContain("[data-type='vscroller']")
    expect(getEnabledUserStyleCss('www.facebook.com', on)).toContain("[role='feed']")
    expect(getEnabledUserStyleCss('messenger.com', on)).not.toContain("[role='feed']")
  })
})

describe('Reddit game posts', () => {
  it('selects only game feed articles, not ordinary posts sharing the SSR header slot', () => {
    const css = builtinUserStyleDefinitionById['hide-reddit-game'].css
    const selector = css.replace(/\/\*[\s\S]*?\*\//g, '').split('{')[0].trim()
    const $ = load(`<main>
      <article id="game"><shreddit-post game post-type="customPost">
        <div slot="ssr-post-content-header"></div>
      </shreddit-post></article>
      <article id="text"><shreddit-post post-type="text">
        <div slot="ssr-post-content-header"></div>
      </shreddit-post></article>
      <article id="image"><shreddit-post post-type="image">
        <div slot="ssr-post-content-header"></div><img src="photo.jpg">
      </shreddit-post></article>
      <article id="custom"><shreddit-post post-type="customPost"></shreddit-post></article>
      </main>`)
    expect($(selector).map((_, node) => $(node).attr('id')).get()).toEqual(['game'])
    expect(css).toContain('display: none !important')
  })
})

describe('optional X controls', () => {
  const ids = ['hide-x-grok', 'hide-x-recommendations', 'hide-x-engagement-counts'] as const
  const selectorFor = (id: (typeof ids)[number]) =>
    builtinUserStyleDefinitionById[id].css.replace(/\/\*[\s\S]*?\*\//g, '').split('{')[0].trim()

  it('keeps new and legacy snapshots opted out, and preserves explicit choices', () => {
    for (const id of ids) {
      expect(normalizeUserStyles({}).builtins[id].enabled).toBe(false)
      expect(withBuiltinEnabled(id).builtins[id].enabled).toBe(true)
      expect(getEnabledUserStyleCss('x.com')).not.toContain(builtinUserStyleDefinitionById[id].css.trim())
      // Old callers may inject a snapshot before normalization during startup.
      const legacy = normalizeUserStyles({})
      delete (legacy.builtins as any)[id]
      expect(getEnabledUserStyleCss('x.com', legacy)).not.toContain(builtinUserStyleDefinitionById[id].css.trim())
    }
  })

  it('supports X and legacy Twitter hosts without affecting other sites', () => {
    for (const id of ids) {
      const css = builtinUserStyleDefinitionById[id].css.trim()
      for (const host of ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com']) {
        expect(getEnabledUserStyleCss(host, withBuiltinEnabled(id))).toContain(css)
      }
      expect(getEnabledUserStyleCss('example.com', withBuiltinEnabled(id))).not.toContain(css)
    }
  })

  it('selects Grok controls without selecting tweet text or links to Grok in posts', () => {
    const $ = load(`<header><a id="grok-nav" href="/i/grok">Grok</a></header>
      <article data-testid="tweet"><div data-testid="tweetText" id="text">Grok
        <a id="post-link" href="/i/grok">link</a></div>
        <button id="grok-action" aria-label="Grok actions"><svg></svg></button>
        <button id="reply" data-testid="reply">Reply</button></article>`)
    expect($(selectorFor('hide-x-grok')).map((_, node) => $(node).attr('id')).get()).toEqual([
      'grok-nav', 'grok-action',
    ])
  })

  it('selects mobile recommendation modules and marked Discover more cells, not followed posts or their timeline', () => {
    const $ = load(`<main><div aria-label="Timeline: Your Home Timeline" id="timeline">
      <div id="followed"><article data-testid="tweet"><div data-testid="tweetText">Who to follow</div>
        <button data-testid="123-follow">Follow</button></article></div>
      <aside id="who" aria-label="Who to follow"><button data-testid="456-follow">Follow</button></aside>
      <div data-testid="sidebarColumn"><div id="trend" data-testid="trend">Trending</div></div>
      <div id="discover-heading" data-nora-x-recommendation>Discover more</div>
      <div id="discover-post" data-nora-x-recommendation><article data-testid="tweet">Suggested post</article></div>
      </div></main>`)
    expect($(selectorFor('hide-x-recommendations')).map((_, node) => $(node).attr('id')).get()).toEqual([
      'who', 'trend', 'discover-heading', 'discover-post',
    ])
  })

  it('preserves intentional Explore trends while hiding sidebar trends', () => {
    const $ = load(`<main data-testid="primaryColumn">
      <section aria-label="Timeline: Trending now" id="explore"><div data-testid="trend" id="explore-trend">Trend</div></section>
      <div data-testid="trends" id="explore-trends">Trends</div></main>
      <aside data-testid="sidebarColumn"><section aria-label="Timeline: Trending now" id="sidebar-timeline">
      <div data-testid="trend" id="sidebar-trend">Trend</div></section>
      <div data-testid="trends" id="sidebar-trends">Trends</div></aside>`)
    expect($(selectorFor('hide-x-recommendations')).map((_, node) => $(node).attr('id')).get()).toEqual([
      'sidebar-timeline', 'sidebar-trend', 'sidebar-trends',
    ])
  })

  it('hides count text while preserving action buttons, SVG icons, and ordinary tweet links', () => {
    const $ = load(`<article data-testid="tweet"><div data-testid="tweetText" id="text">
      <a href="/someone/status/123/likes"><span id="post-link">a link in a post</span></a></div>
      <div role="group"><button data-testid="like" id="like" aria-label="2 Likes. Like">
      <svg id="icon"></svg><span id="count" data-testid="app-text-transition-container">2</span></button>
      <button data-testid="reply" id="reply"><svg></svg><span id="replies" data-testid="app-text-transition-container">3</span></button>
      <a href="/someone/status/123/analytics" id="views"><svg></svg><span id="view-count">40</span></a></div>
      <a href="/someone/status/123/retweets" id="reposts"><span id="repost-count">4 Reposts</span></a></article>`)
    const selected = $(selectorFor('hide-x-engagement-counts'))
    expect(selected.map((_, node) => $(node).attr('id')).get()).toEqual([
      'count', 'replies', 'view-count', 'repost-count',
    ])
    expect(selected.is('button, [role="button"], svg, a')).toBe(false)
    expect(builtinUserStyleDefinitionById['hide-x-engagement-counts'].css).toContain('visibility: hidden')
    expect(builtinUserStyleDefinitionById['hide-x-engagement-counts'].css).not.toContain('display: none')
  })
})

describe('user scripts', () => {
  it('extracts common userscript metadata', () => {
    const source = `// ==UserScript==
// @name Reddit helper
// @match https://*.reddit.com/*
// @include https://x.com/*
// @grant GM_xmlhttpRequest
// ==/UserScript==

console.log('run')`

    expect(parseUserscriptMetadata(source)).toEqual({
      name: 'Reddit helper',
      hostGlobs: ['*.reddit.com', 'x.com'],
      excludeGlobs: [],
    })
    expect(stripUserscriptMetadata(source)).toBe("console.log('run')")
  })

  it('matches enabled scripts by host', () => {
    const snapshot = normalizeUserStyles({
      customScripts: [
        {
          id: 'one',
          name: 'Matching',
          enabled: true,
          hostGlobs: ['*.reddit.com'],
          pinToHeader: true,
          js: 'console.log("match")',
        },
        {
          id: 'two',
          name: 'Disabled',
          enabled: false,
          hostGlobs: ['*.reddit.com'],
          pinToHeader: false,
          js: 'console.log("disabled")',
        },
        {
          id: 'three',
          name: 'Other host',
          enabled: true,
          hostGlobs: ['x.com'],
          pinToHeader: false,
          js: 'console.log("other")',
        },
      ],
    })

    expect(getEnabledUserScripts('www.reddit.com', snapshot).map((script) => script.id)).toEqual(['one'])
    expect(getEnabledUserScripts('x.com', snapshot).map((script) => script.id)).toEqual(['three'])
    expect(getEnabledUserScripts('www.reddit.com', snapshot)[0].pinToHeader).toBe(true)
  })

  it('wraps user script execution with named error handling', () => {
    const source = buildUserScriptExecutionSource({
      name: 'Pinned helper',
      js: 'document.body.dataset.pinned = "1"',
    })

    expect(source).toContain('document.body.dataset.pinned = "1"')
    expect(source).toContain('[Nora user script run] Pinned helper')
    expect(source).toContain('throw error')
  })
})

describe('user style path exclusions', () => {
  const snapshot = normalizeUserStyles({
    customStyles: [
      {
        id: 'fb',
        name: 'Facebook',
        enabled: true,
        hostGlobs: ['www.facebook.com'],
        excludeGlobs: ['/groups/*', '*search_results*', '  '],
        css: '.nora-fb-feed { display: none; }',
      },
    ],
    customScripts: [
      {
        id: 'fb-script',
        name: 'Facebook script',
        enabled: true,
        hostGlobs: ['www.facebook.com'],
        excludeGlobs: ['https://www.facebook.com/groups/*'],
        pinToHeader: false,
        js: 'noraUserScript.isExcluded()',
      },
    ],
  })

  it('matches the path and query, case-insensitively', () => {
    const fb = 'https://www.facebook.com'
    expect(matchesAnyExcludeGlob(`${fb}/groups/123/`, ['/groups/*'])).toBe(true)
    expect(matchesAnyExcludeGlob(`${fb}/Groups/123/`, ['/groups/*'])).toBe(true)
    expect(matchesAnyExcludeGlob(`${fb}/search/top/?q=a&search_results=1`, ['*search_results*'])).toBe(true)
    expect(matchesAnyExcludeGlob(`${fb}/`, ['/groups/*'])).toBe(false)
    expect(matchesAnyExcludeGlob(`${fb}/mygroups/1`, ['/groups/*'])).toBe(false)
    expect(matchesAnyExcludeGlob(`${fb}/#/groups/1`, ['/groups/*'])).toBe(false)
    expect(matchesAnyExcludeGlob(`${fb}/`, undefined)).toBe(false)
  })

  it('keeps the host of full URL patterns', () => {
    expect(matchesAnyExcludeGlob('https://a.example/account/1', ['https://a.example/account/*'])).toBe(true)
    expect(matchesAnyExcludeGlob('https://b.example/account/1', ['https://a.example/account/*'])).toBe(false)
    expect(matchesAnyExcludeGlob('https://b.example/account/1', ['*://*/account/*'])).toBe(true)
    expect(matchesAnyExcludeGlob('https://example.net/private/1', ['*://*example.net/private*'])).toBe(true)
    expect(matchesAnyExcludeGlob('https://a.example/go?next=https://b.example/x', ['/go?next=https://*'])).toBe(true)
  })

  it('ignores malformed exclusion lists from backups', () => {
    const style = { id: 's', name: 's', enabled: true, hostGlobs: ['x.com'], css: 'a{}' }
    expect(normalizeUserStyles({ customStyles: [{ ...style, excludeGlobs: 3 as any }] }).customStyles).toHaveLength(1)
    expect(
      normalizeUserStyles({ customStyles: [{ ...style, excludeGlobs: [null, '/a'] as any }] }).customStyles[0].excludeGlobs,
    ).toEqual(['/a'])
  })

  it('lets a script declare its own noraUserScript', () => {
    const source = buildUserScriptExecutionSource({ name: 'x', js: 'const noraUserScript = 1; return noraUserScript' })
    let result: unknown
    new Function('location', 'window', 'capture', `capture(${source.replace(/;$/, '')})`)(
      { origin: '', pathname: '/', search: '' },
      {},
      (value: unknown) => {
        result = value
      },
    )
    expect(result).toBe(1)
    expect(buildUserScriptFunctionSource("'use strict'\nfoo()")).toStartWith("function(noraUserScript) {\n'use strict';\n{")
  })

  it('keeps exclusions through normalization', () => {
    expect(snapshot.customStyles[0].excludeGlobs).toEqual(['/groups/*', '*search_results*'])
    expect(snapshot.customScripts[0].excludeGlobs).toEqual(['https://www.facebook.com/groups/*'])
    expect(normalizeUserStyles({ customStyles: [{ ...snapshot.customStyles[0], excludeGlobs: [] }] }).customStyles[0]).not.toHaveProperty(
      'excludeGlobs',
    )
  })

  it('leaves a style out on excluded paths', () => {
    const fb = 'https://www.facebook.com'
    expect(getEnabledUserStyleCss('www.facebook.com', snapshot, `${fb}/`)).toContain('.nora-fb-feed')
    expect(getEnabledUserStyleCss('www.facebook.com', snapshot, `${fb}/groups/42/`)).not.toContain('.nora-fb-feed')
    expect(getInjectedCss('www.facebook.com', {}, snapshot, `${fb}/search_results/?q=x`)).not.toContain('.nora-fb-feed')
  })

  it('filters scripts by path only when a path is given', () => {
    expect(getEnabledUserScripts('www.facebook.com', snapshot).map((script) => script.id)).toEqual(['fb-script'])
    expect(getEnabledUserScripts('www.facebook.com', snapshot, 'https://www.facebook.com/groups/1')).toHaveLength(0)
  })

  it('gives a script a live exclusion check', () => {
    const run = (path: string) => {
      const source = buildUserScriptExecutionSource({
        name: 'x',
        js: 'return noraUserScript.isExcluded()',
        excludeGlobs: ['/groups/*', 'https://a.example/b'],
      })
      const location = { origin: 'https://www.facebook.com', pathname: path, search: '' }
      let result: unknown
      new Function('location', 'window', 'capture', `capture(${source.replace(/;$/, '')})`)(location, {}, (value: unknown) => {
        result = value
      })
      return result
    }
    expect(isUserScriptExcludedResult(run('/groups/1'))).toBe(true)
    expect(run('/')).toBe(false)
    expect(isUserScriptExcludedResult(JSON.stringify(run('/groups/1')))).toBe(true)
  })

  it('reads @exclude from userscript metadata', () => {
    const metadata = parseUserscriptMetadata(`// ==UserScript==
// @name Feed filter
// @match https://www.facebook.com/*
// @exclude https://www.facebook.com/groups/*
// @exclude *://*/search_results*
// @exclude https://example.com/search?ids=1,2
// @exclude-match *://*.example.org/account/*
// @exclude *example.net/private*
// ==/UserScript==`)
    expect(metadata.excludeGlobs).toEqual([
      'https://www.facebook.com/groups/*',
      '*://*/search_results*',
      'https://example.com/search?ids=1*2',
      '*://*example.org/account/*',
      '*://*example.net/private*',
    ])
  })
})
