import '../../test/component'
import { afterAll, expect, it, mock } from 'bun:test'
import { act } from 'react'
import TestRenderer from 'react-test-renderer'
import { blocklist$ } from '@/states/blocklist'
import en from '@/locales/en.json'

const blocklist = { ...(await import('@/lib/blocklist')) }
mock.module('@/lib/blocklist', () => ({ ...blocklist, supportsRuntimeBlocklist: () => true }))
const { BlocklistSection } = await import('./BlocklistSection')
const { enabled, phase, hasSnapshot, lastError, lastUpdatedAt } = blocklist$.peek()
afterAll(() => {
  mock.module('@/lib/blocklist', () => blocklist)
  blocklist$.assign({ enabled, phase, hasSnapshot, lastError, lastUpdatedAt })
})

const render = async (state: Partial<ReturnType<typeof blocklist$.peek>>) => {
  blocklist$.assign({ enabled: true, phase: 'ready', hasSnapshot: true, lastError: undefined, lastUpdatedAt: undefined, ...state })
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => void (renderer = TestRenderer.create(<BlocklistSection />)))
  const shown = JSON.stringify(renderer.toJSON())
  await act(async () => renderer.unmount())
  return { noList: shown.includes(en.blocklist.noList), failed: shown.includes(en.blocklist.updateFailed), shown }
}

it('tells that nothing is blocked while it is on without a list', async () => {
  expect(await render({ phase: 'idle', hasSnapshot: false })).toMatchObject({ noList: true, failed: false })
  expect(await render({})).toMatchObject({ noList: false, failed: false })
  expect(await render({ phase: 'fetching', hasSnapshot: false })).toMatchObject({ noList: false })
})

it('tells that an update failed without the raw error, and nothing while it is off', async () => {
  const lastError = 'fetch failed: java.net.UnknownHostException'
  const { shown, ...told } = await render({ phase: 'error', lastError })
  expect(told).toEqual({ noList: false, failed: true })
  expect(shown).not.toContain('UnknownHostException')
  expect(await render({ enabled: false, phase: 'error', hasSnapshot: false, lastError })).toMatchObject({ noList: false, failed: false })
})
