import { createMMKV } from 'react-native-mmkv'
import { isWeb } from '@/lib/utils'

/**
 * The proxy's credentials are kept in a file of their own, which the backup rules of
 * plugins/withAndroidBackupRules.ts leave out of Android's backups and device transfers.
 */
export const PROXY_CREDENTIALS_STORE = 'device-secrets'
const KEY = 'proxyCredentials'

export interface ProxyCredentials {
  proxyUsername: string
  proxyPassword: string
}

const NAMES = ['proxyUsername', 'proxyPassword'] as const
const storage = isWeb ? undefined : createMMKV({ id: PROXY_CREDENTIALS_STORE })
const text = (value: unknown) => (typeof value === 'string' ? value : '')

export const loadProxyCredentials = (): Partial<ProxyCredentials> => {
  if (!storage) return {}
  try {
    const saved = JSON.parse(storage.getString(KEY) || '{}')
    return { proxyUsername: text(saved.proxyUsername), proxyPassword: text(saved.proxyPassword) }
  } catch {
    return {}
  }
}

export const saveProxyCredentials = ({ proxyUsername, proxyPassword }: ProxyCredentials) => {
  storage?.set(KEY, JSON.stringify({ proxyUsername, proxyPassword }))
}

/** What the settings file gets in the place of the credentials. On desktop, which has no other file, they stay. */
export const withoutProxyCredentials = <T extends object>(value: T): T => {
  if (isWeb) return value
  const result = { ...value } as Record<string, unknown>
  for (const name of NAMES) {
    if (name in result) result[name] = ''
  }
  return result as T
}

// A copy of the settings file while it is rewritten, in the store that is not backed up.
const REWRITE_KEY = 'settingsRewrite'

/**
 * Moves credentials that earlier versions saved among the settings. Run before the settings are
 * loaded. MMKV appends, and even `trim` can leave the old value in the file, so everything in it
 * is written again after clearing it, from a copy that survives the app being killed meanwhile.
 */
export const migrateProxyCredentials = (table: string) => {
  if (!storage) return
  try {
    // The file Legend State keeps every observable in.
    const settingsStorage = createMMKV({ id: 'obsPersist' })
    if (!storage.contains(REWRITE_KEY)) {
      const settings = JSON.parse(settingsStorage.getString(table) || 'null')
      if (!settings || !NAMES.some((name) => settings[name])) return
      const entries: Record<string, string> = {}
      for (const key of settingsStorage.getAllKeys()) {
        const value = settingsStorage.getString(key)
        if (value === undefined) throw new Error(`Unexpected value of ${key}`)
        entries[key] = value
      }
      entries[table] = JSON.stringify(withoutProxyCredentials(settings))
      saveProxyCredentials({ proxyUsername: text(settings.proxyUsername), proxyPassword: text(settings.proxyPassword) })
      storage.set(REWRITE_KEY, JSON.stringify(entries))
    }
    const entries = JSON.parse(storage.getString(REWRITE_KEY)!) as Record<string, string>
    settingsStorage.clearAll()
    for (const [key, value] of Object.entries(entries)) settingsStorage.set(key, value)
    storage.remove(REWRITE_KEY)
  } catch (error) {
    console.error('Could not move the proxy credentials', error)
  }
}
