import { describe, expect, it } from 'bun:test'
import {
  builtinSearchProviders,
  defaultEnabledSearchProviderIds,
  resolveSearchUrl,
  searchSettingsProviderIds,
} from './search'

describe('Xueqiu search provider', () => {
  it('registers the built-in site search', () => {
    expect(builtinSearchProviders.xueqiu).toEqual({
      id: 'xueqiu',
      name: 'Xueqiu',
      kind: 'builtin',
      templateUrl: 'https://www.xueqiu.com/k?q=%s',
      serviceId: 'xueqiu',
    })
  })

  it('encodes Chinese and characters that would otherwise change the query', () => {
    const url = new URL(resolveSearchUrl('xueqiu', '  茅台 & 港股 #热门  ', [])!)
    expect(url.origin).toBe('https://www.xueqiu.com')
    expect(url.pathname).toBe('/k')
    expect(url.searchParams.get('q')).toBe('茅台 & 港股 #热门')
    expect([...url.searchParams.keys()]).toEqual(['q'])
  })

  it('is available as an opt-in search provider', () => {
    expect(searchSettingsProviderIds).toContain('xueqiu')
    expect(defaultEnabledSearchProviderIds as readonly string[]).not.toContain('xueqiu')
  })
})
