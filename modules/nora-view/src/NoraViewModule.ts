import { NativeModule, requireNativeModule } from 'expo'
import type { ProfileCookie } from '@/lib/cookies'

export interface ProxySettings {
  proxyEnabled: boolean
  proxyType: 'http' | 'socks'
  proxyHost: string
  proxyPort: string
  proxyUsername: string
  proxyPassword: string
}

declare class NoraViewModule extends NativeModule {
  // Android only: the major version of the installed web view.
  readonly chromeVersion?: number
  clearProfileData(profile: string): Promise<void>
  clearHostData(profile: string, host: string): Promise<void>
  getCookies(url: string, profile?: string | null): Promise<string>
  getProfileCookies(profile: string): Promise<ProfileCookie[]>
  // Feed traffic uses the same proxy settings as the webviews.
  watchFetch?(
    id: string,
    url: string,
    method: string,
    headers: Record<string, string>,
    body: string | null,
    proxy: ProxySettings,
  ): Promise<{ status: number; url: string; headers: Record<string, string>; body: string }>
  // Downloads to a file URI through the proxy, and resolves to the file's size.
  watchDownload?(
    id: string,
    url: string,
    headers: Record<string, string>,
    destination: string,
    proxy: ProxySettings,
  ): Promise<number>
  abortWatchFetch?(id: string): Promise<void>
  openExternalUrl(url: string): Promise<boolean>
  // Android only: the iOS module has no equivalent, so these are optional.
  isPinShortcutSupported?(): boolean
  pinTabShortcut?(
    id: string,
    url: string,
    label: string,
    iconUrl: string | null,
    manifestUrl: string | null,
    profile: string,
    userAgent: string,
  ): Promise<boolean>
  pinFeedShortcut?(url: string, label: string, emoji: string): Promise<boolean>
  // Android and iOS: what the home screen widget shows.
  setFeedWidgetData?(data: string): Promise<void>
  // Android and desktop: iOS saves through the share sheet instead. Resolves to where the file
  // went, a content URI on Android and a path on desktop, or nothing when it failed.
  saveFileToDownloads?(sourceUri: string, fileName: string, mimeType: string | null, siteName: string): Promise<string | null | false>
  // Android only: opens a file saved to Downloads, by the content URI it was saved to.
  openFile?(uri: string): Promise<boolean>
  // Desktop only: reveals a saved file in the system file manager.
  showItemInFolder?(path: string): Promise<void>
  // Android only: notifications without expo-notifications, which the F-Droid build lacks.
  areNotificationsEnabled?(): boolean
  requestNotificationPermission?(): Promise<boolean>
  postNotification?(
    channelId: string,
    channelName: string,
    highImportance: boolean,
    id: number,
    title: string,
    body: string,
    url: string | null,
  ): boolean
  reloadBlocklistFromDisk?(enabled: boolean, revision: number): Promise<boolean>
  reloadBlocklistFromSourceFiles?(enabled: boolean, revision: number): Promise<boolean>
  setSettings(settings: {
    openExternalLinkInSystemBrowser?: boolean
    redirectToOldReddit?: boolean
    allowHttpWebsite?: boolean
    askDownloadDestination?: boolean
    downloadFolder?: string
    downloadFolderPerSite?: boolean
    internalHosts?: string[]
    proxyEnabled?: boolean
    proxyType?: 'http' | 'socks'
    proxyHost?: string
    proxyPort?: string
    proxyUsername?: string
    proxyPassword?: string
  }): void
  setBlocklist(blocklist: object): void
  // Newline-encoded host keys; optional so older native builds keep working.
  setBlocklistExcludedHosts?(hosts: string): Promise<void>
  setLocaleStrings(strings: object): void
  translateText(text: string, targetLanguage: string): Promise<{ text: string; sourceLanguage?: string }>
  getTranslationSupportedLanguages(): Promise<string[]>
  // iOS only: extra insets that clear the iPadOS window controls.
  getWindowControlsInsets?(): Promise<{ top: number; left: number; right: number }>
}

export default requireNativeModule<NoraViewModule>('NoraView')
