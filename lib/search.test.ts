import { describe, expect, it } from 'bun:test'
import {
  builtinSearchProviders,
  defaultEnabledSearchProviderIds,
  normalizeCustomSearchProvider,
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

it('takes the icon of a custom provider from its own site, also when Google was saved for it', () => {
  const provider = normalizeCustomSearchProvider({
    id: 'wiki',
    name: 'Wiki',
    templateUrl: 'https://wiki.example:8443/w?q=%s',
    iconUrl: 'https://www.google.com/s2/favicons?domain_url=https%3A%2F%2Fwiki.example&sz=64',
  })
  expect(provider?.iconUrl).toBe('https://wiki.example:8443/favicon.ico')
})
