import { afterEach, expect, test } from 'bun:test'
import { isDownloadPageUrl } from '../desktop/src/main/lib/download-hosts'
import {
  isPageUrl,
  isSystemUrl,
  normalizeExternalTargetUrl,
  setLinkHandlingSettings,
  shouldOpenInSystemBrowser,
} from '../desktop/src/main/lib/link-handling'

afterEach(() => setLinkHandlingSettings({}))

test('keeps Xueqiu subdomains in Nora when external links go to the system browser', () => {
  setLinkHandlingSettings({ openExternalLinkInSystemBrowser: true })
  expect(shouldOpenInSystemBrowser('https://xueqiu.com/')).toBe(false)
  expect(shouldOpenInSystemBrowser('https://broker.xueqiu.com/open/pingan')).toBe(false)
  expect(shouldOpenInSystemBrowser('https://notxueqiu.com/')).toBe(true)
  expect(shouldOpenInSystemBrowser('https://xueqiu.com.evil.net/')).toBe(true)
})

test('hands only web, mail and phone links to the system', () => {
  for (const url of ['mailto:a@example.com', 'tel:+123']) expect(shouldOpenInSystemBrowser(url)).toBe(true)
  for (const url of ['smb://host/share', 'ms-msdt:/id', 'vscode://file/x', 'file:///etc/passwd', 'javascript:1', 'nora:x']) {
    expect(shouldOpenInSystemBrowser(url)).toBe(false)
    expect(isSystemUrl(url)).toBe(false)
  }
  const unwrapped = normalizeExternalTargetUrl('https://l.threads.com/?u=smb%3A%2F%2Fhost%2Fshare')
  expect(unwrapped).toBe('smb://host/share')
  expect(shouldOpenInSystemBrowser(unwrapped)).toBe(false)
})

test('keeps tabs from navigating to local files and app links', () => {
  for (const url of ['https://x.com/', 'about:blank', 'blob:https://x.com/1']) expect(isPageUrl(url)).toBe(true)
  for (const url of ['file:///etc/passwd', 'smb://host/share', 'not a url']) expect(isPageUrl(url)).toBe(false)
})

test('recognizes the pages of the download window', () => {
  expect(isDownloadPageUrl('https://www.instagram.com/reel/1/embed/')).toBe(true)
  expect(isDownloadPageUrl('https://m.facebook.com/reel/1/')).toBe(true)
  for (const url of ['http://www.instagram.com/', 'https://evilinstagram.com/', 'https://instagram.com.evil.net/', 'file:///a', undefined]) {
    expect(isDownloadPageUrl(url)).toBe(false)
  }
})
