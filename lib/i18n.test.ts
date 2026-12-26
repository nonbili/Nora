import { expect, test } from 'bun:test'
import i18n from 'i18next'
import './i18n'

test('shows names in translated text as they are, not escaped for HTML', async () => {
  const name = `Tech & Web <"it's"/>`
  expect(i18n.t('feed.inTimeline', { lng: 'en', name })).toBe(`In ${name}`)
})
