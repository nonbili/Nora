import { afterEach, expect, test } from 'bun:test'
import { setLinkHandlingSettings, shouldOpenInSystemBrowser } from '../desktop/src/main/lib/link-handling'

afterEach(() => setLinkHandlingSettings({}))

test('keeps Xueqiu subdomains in Nora when external links go to the system browser', () => {
  setLinkHandlingSettings({ openExternalLinkInSystemBrowser: true })
  expect(shouldOpenInSystemBrowser('https://xueqiu.com/')).toBe(false)
  expect(shouldOpenInSystemBrowser('https://broker.xueqiu.com/open/pingan')).toBe(false)
  expect(shouldOpenInSystemBrowser('https://notxueqiu.com/')).toBe(true)
  expect(shouldOpenInSystemBrowser('https://xueqiu.com.evil.net/')).toBe(true)
})
