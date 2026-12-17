const DOWNLOAD_DOMAINS = ['facebook.com', 'instagram.com', 'tiktok.com']

/** Whether this is a page of a site whose download window runs Nora's content script. */
export function isDownloadPageUrl(rawUrl?: string): boolean {
  try {
    const { protocol, hostname } = new URL(rawUrl || '')
    return (
      protocol === 'https:' && DOWNLOAD_DOMAINS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))
    )
  } catch {
    return false
  }
}
