import { expect, test } from 'bun:test'
import { resolveServiceFromUrl } from './usage-limits'

test('counts Xueqiu subdomains as Xueqiu', () => {
  expect(resolveServiceFromUrl('https://xueqiu.com/')).toBe('xueqiu')
  expect(resolveServiceFromUrl('https://www.xueqiu.com/k?q=a')).toBe('xueqiu')
  expect(resolveServiceFromUrl('https://broker.xueqiu.com/open/pingan')).toBe('xueqiu')
  expect(resolveServiceFromUrl('https://notxueqiu.com/')).toBeNull()
  expect(resolveServiceFromUrl('https://xueqiu.com.evil.net/')).toBeNull()
})
