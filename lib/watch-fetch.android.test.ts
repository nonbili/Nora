import { afterEach, expect, it, mock } from 'bun:test'
import { settings$ } from '@/states/settings'
import type NativeModule from '@/modules/nora-view/src/NoraViewModule'
const NoraViewModule = {} as typeof NativeModule
mock.module('@/modules/nora-view/src/NoraViewModule', () => ({ default: NoraViewModule }))
const { watchFetch } = await import('./watch-fetch.android')

const originalFetch = globalThis.fetch
const originalSettings = settings$.peek()
afterEach(() => {
  globalThis.fetch = originalFetch
  settings$.assign(originalSettings)
})

const answer = { status: 200, url: 'https://feed.example', headers: {}, body: 'proxied' }

it('sends feed requests through the proxy, and directly only without one', async () => {
  const native = mock(async () => answer)
  const direct = mock(async () => new Response('direct'))
  NoraViewModule.watchFetch = native
  globalThis.fetch = direct as unknown as typeof fetch

  settings$.assign({ proxyEnabled: true, proxyHost: 'proxy.example' })
  expect(await (await watchFetch('https://feed.example')).text()).toBe('proxied')
  expect(direct).not.toHaveBeenCalled()

  settings$.proxyEnabled.set(false)
  expect(await (await watchFetch('https://feed.example')).text()).toBe('direct')
  expect(native).toHaveBeenCalledTimes(1)
})

it('does not connect directly when the proxy fails', async () => {
  const direct = mock(async () => new Response('direct'))
  NoraViewModule.watchFetch = mock(async () => { throw new Error('unreachable') })
  globalThis.fetch = direct as unknown as typeof fetch
  settings$.assign({ proxyEnabled: true, proxyHost: 'proxy.example' })
  await expect(watchFetch('https://feed.example')).rejects.toThrow('unreachable')
  expect(direct).not.toHaveBeenCalled()
})
