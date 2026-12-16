import { nanoid } from 'nanoid'

export const USER_STYLES_SCHEMA_VERSION = 1

export const builtinUserStyleIds = [
  'hide-facebook-feed',
  'hide-reddit-game',
  'hide-x-bottom-nav',
  'hide-x-home-tabs',
  'hide-x-grok',
  'hide-x-recommendations',
  'hide-x-engagement-counts',
] as const

export type BuiltinUserStyleId = (typeof builtinUserStyleIds)[number]

export const builtinUserScriptIds = ['enter-as-shift-enter'] as const

export type BuiltinUserScriptId = (typeof builtinUserScriptIds)[number]

export interface BuiltinUserStyleState {
  enabled: boolean
}

export interface CustomUserStyle {
  id: string
  name: string
  enabled: boolean
  hostGlobs: string[]
  /** Path and query globs (e.g. `/groups/*`) where the style is not applied. */
  excludeGlobs?: string[]
  css: string
}

export interface CustomUserScript {
  id: string
  name: string
  enabled: boolean
  hostGlobs: string[]
  /** Path and query globs (e.g. `/groups/*`) where the script does not run. */
  excludeGlobs?: string[]
  pinToHeader: boolean
  js: string
}

export interface UserStylesSnapshot {
  schemaVersion: number
  builtins: Record<BuiltinUserStyleId, BuiltinUserStyleState>
  builtinScripts: Record<BuiltinUserScriptId, BuiltinUserStyleState>
  customStyles: CustomUserStyle[]
  customScripts: CustomUserScript[]
}

export interface BuiltinUserStyleDefinition {
  id: BuiltinUserStyleId
  labelKey: string
  hostGlobs: string[]
  css: string
}

export interface BuiltinUserScriptDefinition {
  id: BuiltinUserScriptId
  labelKey: string
  hostGlobs: string[]
  js: string
}

const css = (raw: ArrayLike<string>, ...values: any[]) => String.raw({ raw }, ...values)

export const builtinUserStyleDefinitions: BuiltinUserStyleDefinition[] = [
  {
    id: 'hide-facebook-feed',
    labelKey: 'settings.userStyles.builtin.hideFacebookFeed.label',
    hostGlobs: ['m.facebook.com', 'www.facebook.com'],
    css: css`
      /* News feed */
      :root._nora_hide_facebook_feed_ [role='main'] [role='feed'],
      :root._nora_hide_facebook_feed_ [data-pagelet='MainFeed'],
      :root._nora_hide_facebook_feed_ [data-testid='newsFeedStream'],
      :root._nora_hide_facebook_feed_ #m_newsfeed_stream,
      :root._nora_hide_facebook_feed_ [data-dcm-id][data-tracking-duration-id],
      :root._nora_hide_facebook_feed_
        [data-type='vscroller']
        > [data-dcm-id][data-tracking-duration-id]
        ~ * {
        display: none !important;
      }

      /* Fallback for Facebook's current hash classes, scoped to main content. */
      :root._nora_hide_facebook_feed_ [role='main'] div.x1hc1fzr.x1unhpq9.x6o7n8i {
        display: none !important;
      }
    `,
  },
  {
    id: 'hide-reddit-game',
    labelKey: 'settings.userStyles.builtin.hideRedditGame.label',
    hostGlobs: ['www.reddit.com'],
    css: css`
      /* The SSR header slot is shared by ordinary posts too. */
      article:has(> shreddit-post[game]) {
        display: none !important;
      }
    `,
  },
  {
    id: 'hide-x-bottom-nav',
    labelKey: 'settings.userStyles.builtin.hideXBottomNav.label',
    hostGlobs: ['x.com'],
    css: css`
      /* Bottom nav bar */
      [style*='opacity: 0.3'] {
        display: none !important;
      }
    `,
  },
  {
    id: 'hide-x-home-tabs',
    labelKey: 'settings.userStyles.builtin.hideXHomeTabs.label',
    hostGlobs: ['x.com'],
    css: css`
      /* Home timeline tabs wrapper */
      [role='tablist']:has(
        [role='tab'][aria-label*='For you'],
        [role='tab'][data-testid*='For you'],
        [role='tab'][aria-label*='Following'],
        [role='tab'][data-testid*='Following']
      ),
      [role='tablist']:has(
        [role='tab'][aria-label*='for you'],
        [role='tab'][data-testid*='for you'],
        [role='tab'][aria-label*='following'],
        [role='tab'][data-testid*='following']
      ) {
        display: none !important;
      }

      [role='tablist']:has(
          [role='tab'][aria-label*='For you'],
          [role='tab'][data-testid*='For you'],
          [role='tab'][aria-label*='Following'],
          [role='tab'][data-testid*='Following']
        )
        > *,
      [role='tablist']:has(
          [role='tab'][aria-label*='for you'],
          [role='tab'][data-testid*='for you'],
          [role='tab'][aria-label*='following'],
          [role='tab'][data-testid*='following']
        )
        > * {
        display: none !important;
      }
    `,
  },
  // Target UI, not posts mentioning Grok, trends, or recommendations.
  {
    id: 'hide-x-grok',
    labelKey: 'settings.userStyles.builtin.hideXGrok.label',
    hostGlobs: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    css: css`
      [data-testid='AppTabBar_Grok_Link'],
      header a[href='/i/grok'],
      nav a[href='/i/grok'],
      [role='navigation'] a[href='/i/grok'],
      [data-testid='GrokDrawer'],
      [data-testid='grok-drawer'],
      [data-testid='grok-button'],
      [data-testid='grokActions'],
      [data-testid='tweet'] button[aria-label='Grok actions'],
      [data-testid='tweet'] [role='button'][aria-label='Grok actions'] {
        display: none !important;
      }
    `,
  },
  {
    id: 'hide-x-recommendations',
    labelKey: 'settings.userStyles.builtin.hideXRecommendations.label',
    hostGlobs: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    css: css`
      /* Markers cover heading-identified mobile modules, including Discover more cells.
         Never hide a timeline merely because it contains a recommendation or follow button. */
      [data-nora-x-recommendation],
      [data-testid='whoToFollow'],
      [data-testid='WhoToFollow'],
      [data-testid='sidebarColumn'] [data-testid='trend'],
      [data-testid='sidebarColumn'] [data-testid='trends'],
      [data-testid='discoverMore'],
      [data-testid='DiscoverMore'],
      aside[aria-label='Who to follow'],
      [role='complementary'][aria-label='Who to follow'],
      [data-testid='sidebarColumn'] [aria-label='Timeline: Trending now'],
      [aria-label='Timeline: Who to follow'],
      [aria-label='Timeline: Discover more'] {
        display: none !important;
      }
    `,
  },
  {
    id: 'hide-x-engagement-counts',
    labelKey: 'settings.userStyles.builtin.hideXEngagementCounts.label',
    hostGlobs: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
    css: css`
      /* Hide only count text. Keep buttons, icons, layout, and accessible labels intact. */
      [data-testid='tweet'] :is(
          [data-testid='reply'],
          [data-testid='retweet'],
          [data-testid='unretweet'],
          [data-testid='like'],
          [data-testid='unlike'],
          [data-testid='bookmark'],
          [data-testid='removeBookmark']
        ) [data-testid='app-text-transition-container'],
      [data-testid='tweet'] a[href*='/status/'][href$='/analytics']:not([data-testid='tweetText'] *) span,
      [data-testid='tweet'] a[href*='/status/'][href$='/retweets']:not([data-testid='tweetText'] *) span,
      [data-testid='tweet'] a[href*='/status/'][href$='/retweets/with_comments']:not([data-testid='tweetText'] *) span,
      [data-testid='tweet'] a[href*='/status/'][href$='/likes']:not([data-testid='tweetText'] *) span,
      [data-testid='tweet'] a[href*='/status/'][href$='/quotes']:not([data-testid='tweetText'] *) span {
        visibility: hidden !important;
      }
    `,
  },
]

export const builtinUserStyleDefinitionById = builtinUserStyleDefinitions.reduce(
  (acc, definition) => {
    acc[definition.id] = definition
    return acc
  },
  {} as Record<BuiltinUserStyleId, BuiltinUserStyleDefinition>,
)

export const createDefaultBuiltinUserStyles = (): Record<BuiltinUserStyleId, BuiltinUserStyleState> => ({
  'hide-facebook-feed': { enabled: false },
  'hide-reddit-game': { enabled: false },
  'hide-x-bottom-nav': { enabled: true },
  'hide-x-home-tabs': { enabled: false },
  'hide-x-grok': { enabled: false },
  'hide-x-recommendations': { enabled: false },
  'hide-x-engagement-counts': { enabled: false },
})

export const builtinUserScriptDefinitions: BuiltinUserScriptDefinition[] = [
  {
    id: 'enter-as-shift-enter',
    labelKey: 'settings.enterInsertsNewline',
    hostGlobs: ['*'],
    js: `
      const isEditable = (el) => {
        if (!el) return false
        const tag = el.tagName
        if (tag === 'TEXTAREA') return true
        if (tag === 'INPUT') {
          const type = (el.getAttribute('type') || 'text').toLowerCase()
          return ['text', 'search', 'url', 'email', 'tel', 'password', ''].includes(type)
        }
        return el.isContentEditable === true
      }

      const insertNewline = (el) => {
        if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
          const start = el.selectionStart
          const end = el.selectionEnd
          if (typeof start === 'number' && typeof end === 'number') {
            const value = el.value
            el.value = value.slice(0, start) + '\\n' + value.slice(end)
            el.selectionStart = el.selectionEnd = start + 1
          } else {
            el.value += '\\n'
          }
          el.dispatchEvent(new Event('input', { bubbles: true }))
          return
        }
        try {
          if (!document.execCommand('insertLineBreak')) {
            document.execCommand('insertText', false, '\\n')
          }
        } catch (e) {
          document.execCommand('insertText', false, '\\n')
        }
      }

      document.addEventListener(
        'keydown',
        (e) => {
          if (e.key !== 'Enter') return
          if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
          const target = e.target
          if (!isEditable(target)) return

          e.preventDefault()
          e.stopImmediatePropagation()

          const synthetic = new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          })
          const notCancelled = target.dispatchEvent(synthetic)
          if (notCancelled) {
            insertNewline(target)
          }
        },
        true,
      )
    `,
  },
]

export const builtinUserScriptDefinitionById = builtinUserScriptDefinitions.reduce(
  (acc, definition) => {
    acc[definition.id] = definition
    return acc
  },
  {} as Record<BuiltinUserScriptId, BuiltinUserScriptDefinition>,
)

export const createDefaultBuiltinUserScripts = (): Record<BuiltinUserScriptId, BuiltinUserStyleState> => ({
  'enter-as-shift-enter': { enabled: false },
})

export const createDefaultUserStylesSnapshot = (): UserStylesSnapshot => ({
  schemaVersion: USER_STYLES_SCHEMA_VERSION,
  builtins: createDefaultBuiltinUserStyles(),
  builtinScripts: createDefaultBuiltinUserScripts(),
  customStyles: [],
  customScripts: [],
})

export const normalizeHostGlob = (value: string) => {
  const normalized = value.trim().toLowerCase()
  if (!normalized || normalized.includes('://') || normalized.includes('/') || /\s/.test(normalized)) {
    return ''
  }
  if (!/^[a-z0-9.*-]+$/.test(normalized)) {
    return ''
  }
  return normalized
}

export const sanitizeHostGlobs = (values?: string[]) => {
  const seen = new Set<string>()
  const result: string[] = []

  for (const value of values || []) {
    const normalized = normalizeHostGlob(value)
    if (!normalized || seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    result.push(normalized)
  }

  return result
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A path pattern (`/groups/*`, `*search_results*`) matches the page's path plus query, so one
 * rule can cover a host while skipping some of its routes. A full URL pattern, as a userscript's
 * `@exclude` gives, matches the whole URL and so keeps its host.
 */
export const normalizeExcludeGlob = (value: string) => {
  const normalized = value.trim()
  if (!normalized || /\s/.test(normalized)) {
    return ''
  }
  return normalized
}

export const sanitizeExcludeGlobs = (values?: string[]) => {
  const seen = new Set<string>()
  const result: string[] = []

  for (const value of Array.isArray(values) ? values : []) {
    if (typeof value !== 'string') {
      continue
    }
    const normalized = normalizeExcludeGlob(value)
    if (!normalized || seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    result.push(normalized)
  }

  return result
}

const isUrlExcludeGlob = (glob: string) => /^[a-z*]+:\/\//i.test(glob)

const excludeGlobPatternSource = (glob: string) => `^${escapeRegExp(glob).replace(/\\\*/g, '.*')}$`

const compileExcludeGlobs = (excludeGlobs?: string[]) =>
  sanitizeExcludeGlobs(excludeGlobs).map((glob) => ({ url: isUrlExcludeGlob(glob), source: excludeGlobPatternSource(glob) }))

/** `pageUrl` is the page's full URL; its hash never counts. */
export const matchesAnyExcludeGlob = (pageUrl: string, excludeGlobs?: string[]) => {
  let url: URL
  try {
    url = new URL(pageUrl)
  } catch {
    return false
  }
  const path = url.pathname + url.search
  const full = url.origin + path
  return compileExcludeGlobs(excludeGlobs).some((glob) => new RegExp(glob.source, 'i').test(glob.url ? full : path))
}

/** A JS expression for a function telling whether the page's current URL is excluded. */
const buildExcludedCheckSource = (excludeGlobs?: string[]) => {
  const globs = compileExcludeGlobs(excludeGlobs)
  if (!globs.length) {
    return '() => false'
  }
  return `(() => { const globs = ${JSON.stringify(globs)}.map((glob) => ({ url: glob.url, pattern: new RegExp(glob.source, 'i') })); return () => { const path = location.pathname + location.search; const full = location.origin + path; return globs.some((glob) => glob.pattern.test(glob.url ? full : path)) } })()`
}

export const matchesHostGlob = (host: string, glob: string) => {
  const normalizedHost = host.trim().toLowerCase()
  const normalizedGlob = normalizeHostGlob(glob)
  if (!normalizedHost || !normalizedGlob) {
    return false
  }
  const pattern = `^${escapeRegExp(normalizedGlob).replace(/\\\*/g, '.*')}$`
  return new RegExp(pattern, 'i').test(normalizedHost)
}

export const matchesAnyHostGlob = (host: string, hostGlobs: string[]) => {
  return hostGlobs.some((glob) => matchesHostGlob(host, glob))
}

/**
 * For styles a plain domain also covers its `www.` host, which is where most sites end up; other
 * subdomains need `*.`. Scripts stay exact, so one never runs outside the hosts its `@match` gives.
 */
export const matchesAnyStyleHostGlob = (host: string, hostGlobs: string[]) => {
  const apexHost = host.trim().toLowerCase().replace(/^www\./, '')
  return matchesAnyHostGlob(host, hostGlobs) || hostGlobs.some((glob) => normalizeHostGlob(glob) === apexHost)
}

export const getEnabledUserStyleCss = (host: string, snapshot?: UserStylesSnapshot, pageUrl = '') => {
  const normalizedHost = host.trim().toLowerCase()
  const userStyles = snapshot || createDefaultUserStylesSnapshot()
  const builtinCss = builtinUserStyleDefinitions
    .filter(
      (definition) =>
        (userStyles.builtins[definition.id]?.enabled ?? createDefaultBuiltinUserStyles()[definition.id].enabled) === true,
    )
    .filter((definition) => matchesAnyHostGlob(normalizedHost, definition.hostGlobs))
    .map((definition) => definition.css.trim())
    .filter(Boolean)

  const customCss = (userStyles.customStyles || [])
    .filter((style) => style.enabled)
    .filter((style) => style.css.trim())
    .filter((style) => matchesAnyStyleHostGlob(normalizedHost, style.hostGlobs))
    .filter((style) => !pageUrl || !matchesAnyExcludeGlob(pageUrl, style.excludeGlobs))
    .map((style) => style.css.trim())
    .filter(Boolean)

  return [...builtinCss, ...customCss].join('\n\n')
}

/** Without `pageUrl` exclusions are left for the page to check when the script runs. */
export const getEnabledUserScripts = (host: string, snapshot?: UserStylesSnapshot, pageUrl = '') => {
  const normalizedHost = host.trim().toLowerCase()
  const userStyles = snapshot || createDefaultUserStylesSnapshot()

  const builtinScripts = builtinUserScriptDefinitions
    .filter((definition) => userStyles.builtinScripts?.[definition.id]?.enabled)
    .filter((definition) => definition.js.trim())
    .filter((definition) => matchesAnyHostGlob(normalizedHost, definition.hostGlobs))
    .map((definition) => ({
      id: definition.id,
      name: definition.labelKey,
      hostGlobs: definition.hostGlobs,
      excludeGlobs: [] as string[],
      pinToHeader: false,
      js: definition.js.trim(),
    }))

  const customScripts = (userStyles.customScripts || [])
    .filter((script) => script.enabled)
    .filter((script) => script.js.trim())
    .filter((script) => matchesAnyHostGlob(normalizedHost, script.hostGlobs))
    .filter((script) => !pageUrl || !matchesAnyExcludeGlob(pageUrl, script.excludeGlobs))
    .map((script) => ({
      ...script,
      excludeGlobs: sanitizeExcludeGlobs(script.excludeGlobs),
      js: script.js.trim(),
    }))

  return [...builtinScripts, ...customScripts]
}

/**
 * Wraps a script body so it can call `noraUserScript.isExcluded()`: a script that keeps
 * working after it ran (an observer, say) checks it to stand down when a single-page app
 * moves to an excluded route.
 */
export const buildUserScriptFunctionSource = (body: string) => {
  // The inner block lets a script's own `const noraUserScript` shadow the parameter instead of
  // failing to parse, which would stop every script bundled with it. A leading 'use strict'
  // stays outside it, where it still counts as a directive.
  const strict = /^\s*(['"])use strict\1;?/.test(body)
  return `function(noraUserScript) {\n${strict ? "'use strict';\n" : ''}{\n${body}\n}\n}`
}

export const buildUserScriptContextSource = (script: Pick<CustomUserScript, 'excludeGlobs'>) => {
  return `{ isExcluded: ${buildExcludedCheckSource(script.excludeGlobs)} }`
}

/** What a manual run evaluates to when the live page turned out to be excluded. */
export const userScriptExcludedResult = 'nora:user-script-excluded'

/** Rechecks exclusions in the page, whose URL can be ahead of the tab's recorded one. */
export const buildUserScriptExecutionSource = (script: Pick<CustomUserScript, 'name' | 'js' | 'excludeGlobs'>) => {
  const body = `try {\n${script.js}\n} catch (error) { console.error(${JSON.stringify('[Nora user script run] ' + script.name)}, error); throw error }`
  return `(() => { const context = ${buildUserScriptContextSource(script)}; if (context.isExcluded()) return ${JSON.stringify(userScriptExcludedResult)}; return (${buildUserScriptFunctionSource(body)}).call(window, context) })();`
}

/** Platforms hand the result back raw or JSON-encoded, so look for the marker in either. */
export const isUserScriptExcludedResult = (result: unknown) => String(result ?? '').includes(userScriptExcludedResult)

const genId = (size = 6) => nanoid(size)

const normalizeCustomUserStyle = (
  style: Partial<CustomUserStyle> | null | undefined,
  index: number,
): CustomUserStyle | null => {
  if (!style) {
    return null
  }

  const hostGlobs = sanitizeHostGlobs(style.hostGlobs)
  const excludeGlobs = sanitizeExcludeGlobs(style.excludeGlobs)
  const css = typeof style.css === 'string' ? style.css.replace(/\s+$/, '') : ''
  if (!hostGlobs.length || !css.trim()) {
    return null
  }

  const name = typeof style.name === 'string' && style.name.trim() ? style.name.trim() : `Style ${index + 1}`

  return {
    id: typeof style.id === 'string' && style.id ? style.id : genId(),
    name,
    enabled: typeof style.enabled === 'boolean' ? style.enabled : true,
    hostGlobs,
    ...(excludeGlobs.length ? { excludeGlobs } : {}),
    css,
  }
}

const normalizeCustomUserScript = (
  script: Partial<CustomUserScript> | null | undefined,
  index: number,
): CustomUserScript | null => {
  if (!script) {
    return null
  }

  const hostGlobs = sanitizeHostGlobs(script.hostGlobs)
  const excludeGlobs = sanitizeExcludeGlobs(script.excludeGlobs)
  const js = typeof script.js === 'string' ? script.js.replace(/\s+$/, '') : ''
  if (!hostGlobs.length || !js.trim()) {
    return null
  }

  const name = typeof script.name === 'string' && script.name.trim() ? script.name.trim() : `Script ${index + 1}`

  return {
    id: typeof script.id === 'string' && script.id ? script.id : genId(),
    name,
    enabled: typeof script.enabled === 'boolean' ? script.enabled : true,
    hostGlobs,
    ...(excludeGlobs.length ? { excludeGlobs } : {}),
    pinToHeader: typeof script.pinToHeader === 'boolean' ? script.pinToHeader : false,
    js,
  }
}

const metadataBlockPattern = /\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/

const parseMetadataLine = (line: string) => {
  const match = line.match(/^\s*\/\/\s*@(\S+)\s+(.+?)\s*$/)
  if (!match) {
    return null
  }
  return {
    key: match[1],
    value: match[2],
  }
}

const hostGlobFromUrlPattern = (pattern: string) => {
  const trimmed = pattern.trim()
  if (!trimmed || trimmed === '*') {
    return ''
  }

  const withProtocol = trimmed.includes('://') ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(withProtocol.replace(/\\\*/g, '*'))
    return normalizeHostGlob(url.hostname)
  } catch {
    const host = trimmed
      .replace(/^[a-z*]+:\/\//i, '')
      .split('/')[0]
      .split(':')[0]
    return normalizeHostGlob(host)
  }
}

export const parseUserscriptMetadata = (source: string) => {
  const block = source.match(metadataBlockPattern)?.[1]
  if (!block) {
    return {
      name: '',
      hostGlobs: [] as string[],
      excludeGlobs: [] as string[],
    }
  }

  const hostPatterns: string[] = []
  const excludePatterns: string[] = []
  let name = ''

  for (const line of block.split('\n')) {
    const parsed = parseMetadataLine(line)
    if (!parsed) {
      continue
    }
    if (parsed.key === 'name' && !name) {
      name = parsed.value.trim()
    }
    if (parsed.key === 'match' || parsed.key === 'include') {
      hostPatterns.push(parsed.value)
    }
    if (parsed.key === 'exclude') {
      // Old-style patterns such as `*example.com/private*` describe a whole URL, not a path.
      const value = parsed.value.trim()
      excludePatterns.push(value.startsWith('/') || /^[a-z*]+:\/\//i.test(value) ? value : `*://${value}`)
    }
    if (parsed.key === 'exclude-match') {
      // In a match pattern `*.example.com` also covers example.com itself.
      excludePatterns.push(parsed.value.replace(/^([a-z*]+:\/\/)\*\./i, '$1*'))
    }
  }

  return {
    name,
    hostGlobs: sanitizeHostGlobs(hostPatterns.map(hostGlobFromUrlPattern)),
    // Exclusions are stored comma separated, so a literal comma becomes a wildcard: the
    // pattern still covers the URL the script meant to exclude.
    excludeGlobs: sanitizeExcludeGlobs(excludePatterns.map((pattern) => pattern.replace(/,/g, '*'))),
  }
}

export const stripUserscriptMetadata = (source: string) => {
  return source.replace(metadataBlockPattern, '').replace(/^\s+/, '').replace(/\s+$/, '')
}

export const normalizeUserStyles = (data?: Partial<UserStylesSnapshot>): UserStylesSnapshot => {
  const defaults = createDefaultUserStylesSnapshot()
  const builtins = createDefaultBuiltinUserStyles()

  for (const id of builtinUserStyleIds) {
    builtins[id] = {
      enabled:
        typeof data?.builtins?.[id]?.enabled === 'boolean' ? data.builtins[id].enabled : defaults.builtins[id].enabled,
    }
  }

  const builtinScripts = createDefaultBuiltinUserScripts()

  for (const id of builtinUserScriptIds) {
    builtinScripts[id] = {
      enabled:
        typeof data?.builtinScripts?.[id]?.enabled === 'boolean'
          ? data.builtinScripts[id].enabled
          : defaults.builtinScripts[id].enabled,
    }
  }

  const customStyles = (data?.customStyles || [])
    .map((style, index) => normalizeCustomUserStyle(style, index))
    .filter((style): style is CustomUserStyle => style != null)

  const customScripts = (data?.customScripts || [])
    .map((script, index) => normalizeCustomUserScript(script, index))
    .filter((script): script is CustomUserScript => script != null)

  return {
    schemaVersion: USER_STYLES_SCHEMA_VERSION,
    builtins,
    builtinScripts,
    customStyles,
    customScripts,
  }
}

export const createNormalizedCustomUserStyle = (style: Partial<CustomUserStyle> | null | undefined, index: number) => {
  return normalizeCustomUserStyle(style, index)
}

export const createNormalizedCustomUserScript = (
  script: Partial<CustomUserScript> | null | undefined,
  index: number,
) => {
  return normalizeCustomUserScript(script, index)
}
