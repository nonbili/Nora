import { getEnabledUserStyleCss } from '../lib/user-styles'
import { getAnonymousCss } from './anonymous'
import { noraSettingsEvent, noraUserStylesEvent } from './nora'
import { isPinterestHost } from './services/pinterest'

export const hostHomes: Record<string, string> = {
  'bsky.app': 'bluesky',
  'm.facebook.com': 'facebook',
  'www.facebook.com': 'facebook-messenger',
  'www.instagram.com': 'instagram',
  'www.linkedin.com': 'linkedin',
  'chat.reddit.com': 'reddit',
  'old.reddit.com': 'reddit',
  'www.reddit.com': 'reddit',
  'www.threads.com': 'threads',
  'www.tumblr.com': 'tumblr',
  'm.vk.com': 'vk',
  'x.com': 'x',
}

export const getHostHome = (host: string): string | undefined => {
  if (hostHomes[host]) return hostHomes[host]
  // Pinterest moves signed-in users to a country subdomain (jp.pinterest.com, ...).
  if (isPinterestHost(host)) return 'pinterest'
  // Xueqiu spreads its pages over subdomains (broker.xueqiu.com, ...).
  if (host === 'xueqiu.com' || host.endsWith('.xueqiu.com')) return 'xueqiu'
}

const injectedStyleId = '_nora_injected_css'

const css = (raw: ArrayLike<string>, ...values: any[]) => String.raw({ raw }, ...values)

// The blocklist's own cosmetic rules already drop out for an excluded site (see
// `getCosmeticCssForHost`); these hand-written ad rules have to honour the same
// switch, while the app-promo and layout fixes below stay regardless.
const adCss = (settings: any, rules: string) => (settings.adBlockingEnabled === false ? '' : rules)

const styles: Record<string, (settings: any) => string> = {
  base: (settings) => css`
    ._nora_hidden_ {
      display: none !important;
    }

    img {
      pointer-events: initial !important;
    }

    ${settings.cosmeticCss || ''}
  `,

  facebook: (settings) => css`
    .native-text,
    .native-text * {
      user-select: text !important;
      pointer-events: initial !important;
    }
  `,

  instagram: (settings) => css`
    /* Open in app */
    ._acc8._abpk,
    ._acc8._ag6v {
      display: none !important;
    }

    ${adCss(
      settings,
      css`
        /* Server-rendered ads */
        article:has(.x1fhwpqd.x132q4wb.x5n08af) {
          visibility: hidden !important;
          pointer-events: none !important;
        }

        article:has(.x1fhwpqd.x132q4wb.x5n08af) video {
          display: none !important;
        }
      `,
    )}

    /* blocking div */
    ._aagv + div {
      pointer-events: none !important;
    }
  `,

  reddit: (settings) => css`
    .sitetable .rank,
    #xpromo-small-header,
    .configured-xpromo {
      display: none !important;
    }

    /* Blocking "Get the Reddit App" sheet locks page scroll */
    body.rpl-scroll-lock:has(.configured-xpromo) {
      overflow: auto !important;
    }

    ${adCss(
      settings,
      css`
        .promotedlink,
        li:has(ad-event-tracker),
        shreddit-ad-post,
        shreddit-comments-page-ad {
          display: none !important;
        }
      `,
    )}

    .sitetable .midcol {
      width: 1rem !important;
    }
  `,

  threads: (settings) => css`
    /* Open in app */
    .x6s0dn4.x78zum5.xdt5ytf.x1mk1bxn.xaw7rza.xvc5jky,
    div:has(> div > div > div > div > a[href^='intent://']),
    /* Suggested for you */
    .x16xn7b0.xwib8y2 {
      display: none !important;
    }
  `,

  x: (settings) => css`
    ${adCss(
      settings,
      css`
        /* Ads on search page */
        [data-testid='eventHero'],
        [data-testid='cellInnerDiv']:has(.css-175oi2r.r-xoduu5.r-1awozwy.r-18u37iz),
        /* Ads in the new client's server-rendered posts, which no response filter sees.
           Only a promoted post has this element, its "Ad" label. */
        [role='article']:has([id$='-promoted']) {
          display: none !important;
        }
      `,
    )}

    /* Subscribe */
    a[href="/i/premium_sign_up"],
    /* Upgrade */
    [data-testid='super-upsell-UpsellButtonRenderProperties'] {
      display: none !important;
    }
  `,
}

export const getCoreCss = (host: string, settings: any) => {
  const key = getHostHome(host)
  return styles.base(settings) + ((key && styles[key]?.(settings)) || '') + getAnonymousCss(host, settings.anonymousMode === true)
}

export const getInjectedCss = (host: string, settings: any, userStyles: any, pageUrl = '') => {
  const coreCss = getCoreCss(host, settings)
  const userStyleCss = getEnabledUserStyleCss(host, userStyles, pageUrl)
  return [coreCss, userStyleCss].filter(Boolean).join('\n\n')
}

export function injectCSS(includeUserStyles = true) {
  const style = document.querySelector<HTMLStyleElement>(`#${injectedStyleId}`) || document.createElement('style')
  const { host } = document.location

  const append = () => {
    if (style.isConnected) {
      return
    }
    ;(document.head || document.documentElement).appendChild(style)
  }

  const update = () => {
    const settings = window.Nora?.getSettings?.() || {}
    const userStyles = window.Nora?.getUserStyles?.()
    // Read the URL each time: the app resends user styles on every navigation, single-page
    // ones included, so exclusions follow the route.
    const content = includeUserStyles
      ? getInjectedCss(host, settings, userStyles, document.location.href)
      : getCoreCss(host, settings)
    style.textContent = content
    append()
  }

  style.id = injectedStyleId
  style.type = 'text/css'
  update()
  // The style only ever sits in <head> or <html>, so those are the only children lists
  // that can drop it. Watching the whole subtree would run this on every feed update.
  let observedHead: HTMLHeadElement | null = null
  const observeHead = () => {
    const { head } = document
    if (head && head !== observedHead) {
      observedHead = head
      observer.observe(head, { childList: true })
    }
  }
  const observer = new MutationObserver(() => {
    append()
    observeHead()
  })
  observer.observe(document.documentElement, { childList: true })
  observeHead()
  window.addEventListener(noraSettingsEvent, () => update())
  window.addEventListener(noraUserStylesEvent, () => update())
}
