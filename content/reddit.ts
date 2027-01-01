const reloadedKey = '_nora_reddit_redesign_reload'

/**
 * Visiting old Reddit, or an account set to default to it, leaves a `redesign_optout`
 * cookie on the whole of reddit.com, and www.reddit.com then serves signed-in users the old
 * design too. In the app the old design is what old.reddit.com and "Redirect to Old Reddit"
 * are for, so drop the cookie. Desktop has no such setting and is left alone.
 *
 * Returns whether the page is being reloaded.
 */
export function keepNewReddit(): boolean {
  const { hostname } = document.location
  if (!window.NoraI || window.top !== window || (hostname !== 'www.reddit.com' && hostname !== 'old.reddit.com')) {
    return false
  }
  const optedOut = document.cookie.split(/;\s*/).includes('redesign_optout=true')
  if (optedOut) {
    for (const domain of ['', '; domain=.reddit.com']) {
      document.cookie = `redesign_optout=; Max-Age=0; path=/${domain}`
    }
  }
  if (hostname !== 'www.reddit.com') {
    return false
  }
  try {
    if (!optedOut) {
      sessionStorage.removeItem(reloadedKey)
      return false
    }
    // Reload once only, in case Reddit sets the cookie again with every page.
    if (sessionStorage.getItem(reloadedKey)) {
      return false
    }
    sessionStorage.setItem(reloadedKey, '1')
  } catch {
    // Without storage a reload could repeat forever; the next page is without the cookie anyway.
    return false
  }
  document.location.reload()
  return true
}
