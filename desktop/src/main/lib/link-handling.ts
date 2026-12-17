const VIEW_HOSTS = new Set([
  'bsky.app',
  'www.linkedin.com',
  'www.instagram.com',
  'www.pinterest.com',
  'pin.it',
  'chat.reddit.com',
  'old.reddit.com',
  'www.reddit.com',
  'www.threads.com',
  'www.tiktok.com',
  'www.tumblr.com',
  'id.vk.com',
  'login.vk.com',
  'login.vk.ru',
  'm.vk.com',
  'vk.com',
  'x.com',
  'xueqiu.com',
  'www.xueqiu.com',
])

// What a page may hand to the system. Any other scheme would start whichever app registered
// it, with input the page chose.
const SYSTEM_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])
const PAGE_PROTOCOLS = new Set(['about:', 'blob:', 'data:', 'http:', 'https:', 'javascript:'])

const getProtocol = (rawUrl: string) => {
  try {
    return new URL(rawUrl).protocol
  } catch {
    return ''
  }
}

export const isSystemUrl = (url: string) => SYSTEM_PROTOCOLS.has(getProtocol(url))

/** Whether a tab may navigate to this itself. */
export const isPageUrl = (url: string) => PAGE_PROTOCOLS.has(getProtocol(url))

interface LinkHandlingSettings {
  openExternalLinkInSystemBrowser?: boolean
  internalHosts?: string[]
}

let settings: Required<LinkHandlingSettings> = {
  openExternalLinkInSystemBrowser: false,
  internalHosts: [],
}

export function setLinkHandlingSettings(next: LinkHandlingSettings) {
  settings = {
    openExternalLinkInSystemBrowser: next.openExternalLinkInSystemBrowser === true,
    internalHosts: Array.isArray(next.internalHosts) ? next.internalHosts.map((host) => host.toLowerCase()) : [],
  }
}

export function normalizeExternalTargetUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl)
    if (url.host === 'l.threads.com') {
      return url.searchParams.get('u') || rawUrl
    }
  } catch {}
  return rawUrl
}

export function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

const getHost = (rawUrl?: string) => {
  if (!rawUrl) {
    return ''
  }
  try {
    return new URL(rawUrl).host.toLowerCase()
  } catch {
    return ''
  }
}

export function shouldOpenInSystemBrowser(rawUrl: string, sourceUrl?: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return false
  }

  if (!isHttpUrl(url.href)) {
    return isSystemUrl(url.href)
  }
  if (!settings.openExternalLinkInSystemBrowser) {
    return false
  }

  const host = url.host.toLowerCase()
  const sourceHost = getHost(sourceUrl)
  const isFacebook = host.endsWith('.facebook.com') && host !== 'l.facebook.com'
  // Pinterest moves signed-in users to a country subdomain (jp.pinterest.com, ...).
  const isPinterest = /^(?:[a-z]{2,3}\.)?pinterest\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/.test(host)
  // Xueqiu spreads its pages over subdomains (broker.xueqiu.com, ...).
  const isXueqiu = host.endsWith('.xueqiu.com')
  const isGoogle = host.includes('google.com') || host.includes('gstatic.com') || host.includes('recaptcha.net')
  return (
    host !== sourceHost &&
    !VIEW_HOSTS.has(host) &&
    !settings.internalHosts.includes(host) &&
    !isFacebook &&
    !isPinterest &&
    !isXueqiu &&
    !isGoogle
  )
}
