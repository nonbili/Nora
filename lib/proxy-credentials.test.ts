import { expect, it } from 'bun:test'
import { createMMKV } from 'react-native-mmkv'
import { settings$ } from '@/states/settings'
import { loadProxyCredentials, migrateProxyCredentials } from './proxy-credentials'

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

it('saves the proxy credentials apart from the settings', async () => {
  settings$.proxyHost.set('proxy.example')
  settings$.proxyUsername.set('user')
  settings$.proxyPassword.set('hunter2')
  await nextTask()

  const saved = createMMKV().getString('settings')!
  expect(JSON.parse(saved)).toMatchObject({ proxyHost: 'proxy.example', proxyUsername: '', proxyPassword: '' })
  expect(saved).not.toContain('hunter2')
  expect(loadProxyCredentials()).toEqual({ proxyUsername: 'user', proxyPassword: 'hunter2' })

  // Setting everything at once, as importing a backup or syncing does.
  settings$.assign({ proxyHost: 'other.example', proxyPassword: 'hunter3' })
  await nextTask()
  expect(createMMKV().getString('settings')).not.toContain('hunter3')
  expect(loadProxyCredentials().proxyPassword).toBe('hunter3')

  settings$.assign({ proxyHost: '', proxyUsername: '', proxyPassword: '' })
})

it('moves the credentials earlier versions kept among the settings', () => {
  const storage = createMMKV()
  storage.set('other-store', '{"kept":true}')
  storage.set('old-settings', JSON.stringify({ proxyHost: 'h', proxyUsername: 'old', proxyPassword: 'secret' }))
  migrateProxyCredentials('old-settings')
  expect(JSON.parse(storage.getString('old-settings')!)).toEqual({ proxyHost: 'h', proxyUsername: '', proxyPassword: '' })
  expect(loadProxyCredentials()).toEqual({ proxyUsername: 'old', proxyPassword: 'secret' })

  expect(storage.getString('other-store')).toBe('{"kept":true}')

  // Once moved, there is nothing to overwrite the current ones with.
  const secrets = createMMKV({ id: 'device-secrets' })
  secrets.set('proxyCredentials', JSON.stringify({ proxyUsername: 'new', proxyPassword: 'newer' }))
  migrateProxyCredentials('old-settings')
  expect(loadProxyCredentials()).toEqual({ proxyUsername: 'new', proxyPassword: 'newer' })
})

it('finishes moving them when the app was killed halfway', () => {
  const storage = createMMKV()
  const secrets = createMMKV({ id: 'device-secrets' })
  const everything = Object.fromEntries(storage.getAllKeys().map((key) => [key, storage.getString(key)]))
  secrets.set('settingsRewrite', JSON.stringify({ ...everything, 'other-store': 'copied' }))
  storage.clearAll()
  migrateProxyCredentials('old-settings')
  expect(storage.getString('other-store')).toBe('copied')
  expect(storage.getAllKeys().sort()).toEqual([...new Set([...Object.keys(everything), 'other-store'])].sort())
  expect(secrets.contains('settingsRewrite')).toBe(false)
  storage.remove('other-store')
  storage.remove('old-settings')
})
