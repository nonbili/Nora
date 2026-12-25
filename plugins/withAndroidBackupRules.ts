import { mkdir, writeFile } from 'fs/promises'
import path from 'path'
import { AndroidConfig, ConfigPlugin, withAndroidManifest, withDangerousMod } from '@expo/config-plugins'

const exclude = (domain: 'file' | 'root', path: string) => `<exclude domain="${domain}" path="${path}" />`

const NEVER = [
  // The proxy credentials, see PROXY_CREDENTIALS_STORE in lib/proxy-credentials.ts. MMKV keeps a
  // checksum file next to each store.
  exclude('file', 'mmkv/device-secrets'),
  exclude('file', 'mmkv/device-secrets.crc'),
  // Megabytes of the 25 MB a cloud backup may have, and downloaded again when missing.
  exclude('file', 'blocklist'),
]

// The webviews' data, of every profile: the cookies in it are the user's logins. They only go
// straight from one phone to another.
const NOT_IN_THE_CLOUD = [...NEVER, exclude('root', 'app_webview')]

const lines = (rules: string[]) => rules.join('\n    ')

// Android 11 and earlier, with one set of rules for both.
const BACKUP_RULES = `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    ${lines(NOT_IN_THE_CLOUD)}
</full-backup-content>
`

// Android 12 and later, where moving to a new phone has rules of its own.
const DATA_EXTRACTION_RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
    ${lines(NOT_IN_THE_CLOUD)}
  </cloud-backup>
  <device-transfer>
    ${lines(NEVER)}
  </device-transfer>
</data-extraction-rules>
`

/** Keeps the proxy credentials, and logins in the cloud, out of Android's own backups. */
const withAndroidBackupRules: ConfigPlugin = (config) => {
  config = withAndroidManifest(config, (config) => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults)
    const attributes = application.$ as Record<string, string>
    attributes['android:fullBackupContent'] = '@xml/nora_backup_rules'
    attributes['android:dataExtractionRules'] = '@xml/nora_data_extraction_rules'
    return config
  })

  return withDangerousMod(config, [
    'android',
    async (config) => {
      const directory = path.join(config.modRequest.platformProjectRoot, 'app/src/main/res/xml')
      await mkdir(directory, { recursive: true })
      await writeFile(path.join(directory, 'nora_backup_rules.xml'), BACKUP_RULES)
      await writeFile(path.join(directory, 'nora_data_extraction_rules.xml'), DATA_EXTRACTION_RULES)
      return config
    },
  ])
}

export default withAndroidBackupRules
