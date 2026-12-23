// The link of a notification about an account: its url, and the profile signed in to that account.
const PROFILE_LINK_PREFIX = 'nora://profile'

export interface ProfileLinkTarget {
  profileId: string
  url: string
}

export function buildProfileLink({ profileId, url }: ProfileLinkTarget) {
  return `${PROFILE_LINK_PREFIX}?id=${encodeURIComponent(profileId)}&url=${encodeURIComponent(url)}`
}

export function parseProfileLink(link: string): ProfileLinkTarget | null {
  const [base, query] = link.split('?')
  if (base.toLowerCase() !== PROFILE_LINK_PREFIX || !query) {
    return null
  }
  const params = new URLSearchParams(query)
  const profileId = params.get('id')
  const url = params.get('url')
  // Any app can send a link: only web pages are opened from one.
  return profileId && url && /^https?:\/\//i.test(url) ? { profileId, url } : null
}
