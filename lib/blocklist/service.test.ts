import { afterAll, afterEach, expect, it, mock } from 'bun:test'
import '../../test/component'
import { blocklist$ } from '@/states/blocklist'
import { BLOCKLIST_SOURCE_IDS } from './types'

const files = new Map<string, string>()
const storage = { ...(await import('./storage')) }
mock.module('./storage', () => ({
  ...storage,
  readBlocklistSourceFile: async (id: string) => files.get(id) ?? null,
  writeBlocklistSourceFile: async (id: string, body: string) => void files.set(id, body),
  readBlocklistMatcherSnapshot: async () => null,
  writeBlocklistMatcherSnapshot: async () => {},
  hasBlocklistSourceFiles: async (ids: readonly string[]) => ids.every((id) => files.has(id)),
}))
const { refreshBlocklist } = await import('./service')

const originalFetch = globalThis.fetch
afterAll(() => void mock.module('./storage', () => storage))
afterEach(() => {
  globalThis.fetch = originalFetch
})

it('downloads nothing by itself while the blocklist is off', async () => {
  const request = mock(async () => new Response(''))
  globalThis.fetch = request as unknown as typeof fetch
  blocklist$.assign({ enabled: false, hasSnapshot: true, phase: 'ready' })
  expect(await refreshBlocklist()).toBe(false)
  expect(request).not.toHaveBeenCalled()
  blocklist$.enabled.set(true)
})

it('downloads the lists again when a restored backup has their ETags but not the files', async () => {
  for (const id of BLOCKLIST_SOURCE_IDS) blocklist$.sources[id].etag.set('"saved"')
  blocklist$.assign({ hasSnapshot: true, lastUpdatedAt: Date.now(), phase: 'ready' })
  const conditional: boolean[] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const known = 'If-None-Match' in (init.headers as Record<string, string>)
    conditional.push(known)
    return known ? new Response(null, { status: 304 }) : new Response('||ads.example^\n', { headers: { etag: '"new"' } })
  }) as unknown as typeof fetch

  await refreshBlocklist()
  expect(files.size).toBe(BLOCKLIST_SOURCE_IDS.length)
  expect(blocklist$.phase.get()).toBe('ready')

  // With the files there, they are only asked about.
  await refreshBlocklist({ manual: true })
  expect(conditional).toEqual([...BLOCKLIST_SOURCE_IDS.map(() => false), ...BLOCKLIST_SOURCE_IDS.map(() => true)])
})

it('does not claim a list that a restored backup left out when it cannot be downloaded', async () => {
  files.clear()
  blocklist$.assign({ enabled: true, hasSnapshot: true, lastUpdatedAt: Date.now(), phase: 'ready' })
  globalThis.fetch = (async () => {
    throw new Error('offline')
  }) as unknown as typeof fetch
  expect(await refreshBlocklist()).toBe(false)
  expect(blocklist$.hasSnapshot.get()).toBe(false)
  expect(blocklist$.lastUpdatedAt.get()).toBeUndefined()
  expect(blocklist$.phase.get()).toBe('error')
})

it('keeps the list it has when an update fails', async () => {
  for (const id of BLOCKLIST_SOURCE_IDS) files.set(id, '||ads.example^\n')
  const lastUpdatedAt = Date.now()
  blocklist$.assign({ enabled: true, hasSnapshot: true, lastUpdatedAt, phase: 'ready' })
  globalThis.fetch = (async () => {
    throw new Error('offline')
  }) as unknown as typeof fetch
  expect(await refreshBlocklist({ manual: true })).toBe(false)
  expect(blocklist$.hasSnapshot.get()).toBe(true)
  expect(blocklist$.lastUpdatedAt.get()).toBe(lastUpdatedAt)
})
