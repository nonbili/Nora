import { afterEach, expect, it } from 'bun:test'
import '../test/component'
import '@/lib/i18n'
import { settings$ } from '@/states/settings'

const { default: NoraViewModule } = await import('@/modules/nora-view')
const { pollAll } = await import('./mention-notifications')

const native = NoraViewModule as unknown as { getCookies?: (url: string, profile?: string | null) => Promise<string> }
const original = { fetch: globalThis.fetch, getCookies: native.getCookies, profiles: settings$.profiles.peek() }
afterEach(() => {
  globalThis.fetch = original.fetch
  native.getCookies = original.getCookies
  settings$.profiles.set(original.profiles)
})

it('names who mentioned or messaged the user on X', async () => {
  settings$.profiles.set([{ id: 'default', name: 'Default', color: '#000000' }])
  native.getCookies = async (url) => (url === 'https://x.com' ? 'ct0=csrf; auth_token=token' : '')
  globalThis.fetch = (async (url: string) =>
    Response.json(
      url.includes('/mentions.json')
        ? { globalObjects: { tweets: { 1: { user_id_str: '7', full_text: 'Hi @me' } }, users: { 7: { name: 'A & B', screen_name: 'ab' } } } }
        : {
            inbox_initial_state: {
              entries: [{ message: { id: 2, conversation_id: '7-8', message_data: { sender_id: '7', text: 'Hello' } } }],
              users: { 7: { name: 'A & B' } },
            },
          },
    )) as unknown as typeof fetch

  const { items, errors } = await pollAll()
  expect(errors).toEqual([])
  expect(items.map(({ kind, title, body }) => ({ kind, title, body })).toSorted((a, b) => b.kind.localeCompare(a.kind))).toEqual([
    { kind: 'mention', title: 'Mention from A & B', body: 'Hi @me' },
    { kind: 'dm', title: 'DM from A & B', body: 'Hello' },
  ])
})
