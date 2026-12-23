import { expect, it } from 'bun:test'
import { autoProfiles$ } from '@/states/auto-profiles'
import { settings$ } from '@/states/settings'
import { resolveLinkProfile } from './link-profile'

it('opens a link in a profile that exists, and a site profile only for its site', () => {
  const previous = autoProfiles$.profiles.get()
  const own = settings$.profiles.get()[0].id
  const instagram = 'site:instagram.com'
  try {
    autoProfiles$.profiles.set([{ id: instagram, site: 'instagram.com', createdAt: 0, lastUsedAt: 0 }])
    expect(resolveLinkProfile({ profileId: own, url: 'https://x.com/a' })).toBe(own)
    expect(resolveLinkProfile({ profileId: 'gone', url: 'https://x.com/a' })).toBeUndefined()
    expect(resolveLinkProfile({ profileId: instagram, url: 'https://www.instagram.com/p/a/' })).toBe(instagram)
    expect(resolveLinkProfile({ profileId: instagram, url: 'https://example.com/' })).toBeUndefined()
  } finally {
    autoProfiles$.profiles.set(previous)
  }
})
