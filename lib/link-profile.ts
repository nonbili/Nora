import { autoProfiles$ } from '@/states/auto-profiles'
import { settings$ } from '@/states/settings'
import type { ProfileLinkTarget } from './profile-link'
import { getSiteProfileId, isSiteProfileId } from './site-profile'

// The profile may have been deleted since the notification, and the one a site has to itself is
// for that site only, whatever a link from another app says.
export function resolveLinkProfile({ profileId, url }: ProfileLinkTarget) {
  const known = isSiteProfileId(profileId)
    ? profileId === getSiteProfileId(url) && autoProfiles$.profiles.get().some((p) => p?.id === profileId)
    : settings$.profiles.get().some((p) => p?.id === profileId)
  return known ? profileId : undefined
}
