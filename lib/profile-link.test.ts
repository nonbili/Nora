import { describe, expect, it } from 'bun:test'
import { buildProfileLink, parseProfileLink } from './profile-link'

describe('profile link', () => {
  it('round-trips the profile and a url with its own query', () => {
    const target = { profileId: 'work 1', url: 'https://www.instagram.com/direct/t/1/?a=1&b=2#c' }
    expect(parseProfileLink(buildProfileLink(target))).toEqual(target)
  })

  it('ignores other links and urls that are not web pages', () => {
    expect(parseProfileLink('https://x.com/a?id=1&url=https://x.com')).toBeNull()
    expect(parseProfileLink('nora://profile?id=1')).toBeNull()
    expect(parseProfileLink(buildProfileLink({ profileId: 'a', url: 'javascript:alert(1)' }))).toBeNull()
  })
})
