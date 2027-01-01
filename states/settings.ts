import { observable, type Observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import { genId } from '@/lib/utils'
import { normalizeXHomeTimeline, type XHomeTimeline } from '@/lib/settings/twitter'
import { normalizeI18nLanguage, type SupportedI18nLanguage } from '@/lib/i18n'
import {
  type CustomSearchProvider,
  normalizeCustomSearchProviders,
  normalizeEnabledSearchProviderIds,
  normalizeSelectedSearchProviderId,
  getFaviconUrl,
  isValidSearchTemplate,
} from '@/lib/search'
import { toBlocklistSiteKey, updateBlocklistExclusions } from '@/lib/blocklist/policy'
import { ANONYMOUS_PROFILE_COLOR, ANONYMOUS_PROFILE_ID, ANONYMOUS_PROFILE_NAME } from '@/lib/anonymous'
import { DEFAULT_PUBLIC_SEARCH_SERVICE_ID, normalizePublicSearchServiceId } from '@/lib/public-search'
import {
  loadProxyCredentials,
  migrateProxyCredentials,
  saveProxyCredentials,
  withoutProxyCredentials,
} from '@/lib/proxy-credentials'
import { normalizeVideoSpeed } from '@/lib/video-speed'
import { normalizeHiddenHeaderMenuActions, type HeaderMenuActionId } from '@/lib/settings/header-menu'

export interface Profile {
  id: string
  name: string
  color: string
  isDefault?: boolean
}

const DEFAULT_PROFILE_ID = 'default'
const DEFAULT_PROFILE: Profile = { id: DEFAULT_PROFILE_ID, name: 'Default', color: '#6366f1', isDefault: true }

/**
 * With the mode on, the profile it applies to has to be there: it is the only place it does
 * anything, and a profile that was deleted, or a backup or a synced file that has the mode on and
 * not the profile, would leave a switch that is on and has no effect.
 */
const withAnonymousProfile = (profiles: Profile[], anonymousMode: boolean) =>
  anonymousMode && !profiles.some((profile) => profile.id === ANONYMOUS_PROFILE_ID)
    ? [...profiles, { id: ANONYMOUS_PROFILE_ID, name: ANONYMOUS_PROFILE_NAME, color: ANONYMOUS_PROFILE_COLOR }]
    : profiles

const ensureProfiles = (profiles?: (Profile | null | undefined)[]) => {
  const sanitized = (profiles || []).filter((p): p is Profile => p != null)
  const defaultProfile = sanitized.find((p) => p.id === DEFAULT_PROFILE_ID)
  if (!defaultProfile) {
    return [DEFAULT_PROFILE, ...sanitized]
  }
  return sanitized
}

export type DesktopLayoutMode = 'auto' | 'on' | 'off'

const normalizeDesktopLayout = (value: unknown): DesktopLayoutMode =>
  value === 'on' || value === 'off' ? value : 'auto'

export interface Settings {
  language: SupportedI18nLanguage | null
  autoHideHeader: boolean
  doubleTapToToggleHeader: boolean
  hideToolbarWhenScrolled: boolean
  headerPosition: 'top' | 'bottom'
  theme: null | 'dark' | 'light'
  dynamicColor: boolean
  openExternalLinkInSystemBrowser: boolean
  redirectToOldReddit: boolean
  xDefaultHomeTimeline: XHomeTimeline
  xDefaultSearchLatest: boolean
  hideXHomeTimelineTabs: boolean
  allowHttpWebsite: boolean
  askDownloadDestination: boolean
  // Android: whether each site's downloads go to a folder of their own.
  downloadFolderPerSite: boolean
  inspectable: boolean
  videoEdgeLongPressTo2x: boolean
  videoDefaultSpeed: number
  pullToRefresh: boolean
  translateOnDoubleTap: boolean
  translationTargetLanguage: string | null
  doubleBackToExitApp: boolean
  closeTabsOnExit: boolean
  mentionNotificationsEnabled: boolean
  // The feed of watched profiles: when off, nothing is checked and the feed is out of the menus.
  feedEnabled: boolean
  protectWebRtcIp: boolean

  proxyEnabled: boolean
  proxyType: 'http' | 'socks'
  proxyHost: string
  proxyPort: string

  showNewTabButtonInHeader: boolean
  showBackButtonInHeader: boolean
  showForwardButtonInHeader: boolean
  showReloadButtonInHeader: boolean
  showScrollButtonInHeader: boolean
  hiddenHeaderMenuActions: HeaderMenuActionId[]
  oneHandMode: boolean
  oneTabPerSite: boolean
  oneProfilePerSite: boolean
  anonymousMode: boolean
  anonymousDisabledHosts: string[]

  deckTabWidth: number
  sidebarCollapsed: boolean
  desktopLayout: DesktopLayoutMode

  defaultZoom: number
  siteZoom: Record<string, number>

  disabledServicesArr: string[]
  /** Services in `defaultOffServices` the user turned on. */
  enabledServicesArr: string[]
  enabledSearchProviderIds: string[]
  selectedSearchProviderId: string
  selectedPublicSearchServiceId: string
  customSearchProviders: CustomSearchProvider[]
  profiles: Profile[]
}

interface Store extends Settings {
  // Device-local credentials: intentionally absent from backup and sync snapshots.
  proxyUsername: string
  proxyPassword: string
  // Android: the folder downloads go to, a tree URI only this device holds a grant for, or empty for Downloads.
  downloadFolder: string
  setLanguage: (language: SupportedI18nLanguage | null) => void
  toggleService: (service: string) => void
  toggleSearchProvider: (providerId: string) => void
  setSelectedSearchProvider: (providerId: string) => void
  setSelectedPublicSearchService: (serviceId: string) => void
  addCustomSearchProvider: (name: string, templateUrl: string) => string | null
  updateCustomSearchProvider: (id: string, name: string, templateUrl: string) => void
  deleteCustomSearchProvider: (id: string) => void
  addProfile: (name: string, color: string) => string | undefined
  ensureAnonymousProfile: () => string
  setAnonymousMode: (enabled: boolean) => void
  setAnonymousHostDisabled: (host: string, disabled: boolean) => void
  updateProfile: (id: string, name: string, color: string) => void
  deleteProfile: (id: string) => void
  setDefaultZoom: (zoom: number) => void
  setSiteZoom: (site: string, zoom: number | null) => void
}

const sanitizeProfiles = (profiles?: (Partial<Profile> | null | undefined)[]) =>
  ensureProfiles(
    (profiles || [])
      .filter((profile) => profile && typeof profile.id === 'string' && typeof profile.name === 'string')
      .map((profile) => ({
        id: profile!.id!,
        name: profile!.name!,
        color: typeof profile!.color === 'string' ? profile!.color! : DEFAULT_PROFILE.color,
        ...(profile!.isDefault ? { isDefault: true } : {}),
      })),
  )

const sanitizeSiteKeys = (hosts?: unknown) =>
  Array.from(
    new Set(
      (Array.isArray(hosts) ? hosts : []).map((host) => toBlocklistSiteKey(typeof host === 'string' ? host : '')).filter(Boolean),
    ),
  )

const sanitizeSiteZoom = (siteZoom?: Record<string, unknown>) => {
  const next: Record<string, number> = {}
  for (const [site, zoom] of Object.entries(siteZoom || {})) {
    if (typeof zoom === 'number' && Number.isFinite(zoom)) {
      next[site] = zoom
    }
  }
  return next
}

/**
 * Build a complete, validated Settings value from a partial one, so a hand
 * edited or older backup file can't leave holes in the store.
 */
export const getSettingsSnapshot = (value: Partial<Store> | undefined = settings$.get()): Settings => {
  const customSearchProviders = normalizeCustomSearchProviders(value?.customSearchProviders)
  const enabledSearchProviderIds = normalizeEnabledSearchProviderIds(
    value?.enabledSearchProviderIds,
    customSearchProviders,
  )
  const bool = (input: unknown, fallback = false) => (typeof input === 'boolean' ? input : fallback)

  return {
    language: normalizeI18nLanguage(value?.language),
    autoHideHeader: bool(value?.autoHideHeader),
    doubleTapToToggleHeader: bool(value?.doubleTapToToggleHeader),
    hideToolbarWhenScrolled: bool(value?.hideToolbarWhenScrolled),
    headerPosition: value?.headerPosition === 'bottom' ? 'bottom' : 'top',
    theme: value?.theme === 'dark' || value?.theme === 'light' ? value.theme : null,
    dynamicColor: bool(value?.dynamicColor, true),
    openExternalLinkInSystemBrowser: bool(value?.openExternalLinkInSystemBrowser),
    redirectToOldReddit: bool(value?.redirectToOldReddit),
    xDefaultHomeTimeline: normalizeXHomeTimeline(value?.xDefaultHomeTimeline),
    xDefaultSearchLatest: bool(value?.xDefaultSearchLatest),
    hideXHomeTimelineTabs: bool(value?.hideXHomeTimelineTabs),
    allowHttpWebsite: bool(value?.allowHttpWebsite, true),
    askDownloadDestination: bool(value?.askDownloadDestination),
    downloadFolderPerSite: bool(value?.downloadFolderPerSite),
    inspectable: bool(value?.inspectable),
    videoEdgeLongPressTo2x: bool(value?.videoEdgeLongPressTo2x, true),
    videoDefaultSpeed: normalizeVideoSpeed(value?.videoDefaultSpeed),
    pullToRefresh: bool(value?.pullToRefresh),
    translateOnDoubleTap: bool(value?.translateOnDoubleTap),
    translationTargetLanguage:
      typeof value?.translationTargetLanguage === 'string' && value.translationTargetLanguage.trim()
        ? value.translationTargetLanguage
        : null,
    doubleBackToExitApp: bool(value?.doubleBackToExitApp),
    closeTabsOnExit: bool(value?.closeTabsOnExit),
    mentionNotificationsEnabled: bool(value?.mentionNotificationsEnabled),
    feedEnabled: bool(value?.feedEnabled, true),
    protectWebRtcIp: bool(value?.protectWebRtcIp, true),

    proxyEnabled: bool(value?.proxyEnabled),
    proxyType: value?.proxyType === 'socks' ? 'socks' : 'http',
    proxyHost: typeof value?.proxyHost === 'string' ? value.proxyHost : '',
    proxyPort: typeof value?.proxyPort === 'string' ? value.proxyPort : '',

    showNewTabButtonInHeader: bool(value?.showNewTabButtonInHeader, true),
    showBackButtonInHeader: bool(value?.showBackButtonInHeader),
    showForwardButtonInHeader: bool(value?.showForwardButtonInHeader),
    showReloadButtonInHeader: bool(value?.showReloadButtonInHeader),
    showScrollButtonInHeader: bool(value?.showScrollButtonInHeader),
    hiddenHeaderMenuActions: normalizeHiddenHeaderMenuActions(value?.hiddenHeaderMenuActions),
    oneHandMode: bool(value?.oneHandMode),
    oneTabPerSite: bool(value?.oneTabPerSite),
    oneProfilePerSite: bool(value?.oneProfilePerSite),
    anonymousMode: bool(value?.anonymousMode),
    anonymousDisabledHosts: sanitizeSiteKeys(value?.anonymousDisabledHosts),

    deckTabWidth: typeof value?.deckTabWidth === 'number' ? value.deckTabWidth : 400,
    sidebarCollapsed: bool(value?.sidebarCollapsed),
    desktopLayout: normalizeDesktopLayout(value?.desktopLayout),

    defaultZoom: typeof value?.defaultZoom === 'number' ? value.defaultZoom : 100,
    siteZoom: sanitizeSiteZoom(value?.siteZoom),

    disabledServicesArr: (value?.disabledServicesArr || []).filter((service): service is string => typeof service === 'string'),
    enabledServicesArr: (value?.enabledServicesArr || []).filter((service): service is string => typeof service === 'string'),
    enabledSearchProviderIds,
    selectedSearchProviderId: normalizeSelectedSearchProviderId(value?.selectedSearchProviderId, enabledSearchProviderIds),
    selectedPublicSearchServiceId: normalizePublicSearchServiceId(value?.selectedPublicSearchServiceId),
    customSearchProviders,
    profiles: withAnonymousProfile(sanitizeProfiles(value?.profiles), bool(value?.anonymousMode)),
  }
}

export const normalizeSettings = <T extends Partial<Settings> | undefined>(data: T) => {
  if (!data) {
    return data
  }

  if ('profiles' in data) {
    data.profiles = withAnonymousProfile(ensureProfiles(data.profiles), data.anonymousMode === true)
  }
  data.customSearchProviders = normalizeCustomSearchProviders(data.customSearchProviders)
  data.enabledSearchProviderIds = normalizeEnabledSearchProviderIds(
    data.enabledSearchProviderIds,
    data.customSearchProviders,
  )
  data.selectedSearchProviderId = normalizeSelectedSearchProviderId(
    data.selectedSearchProviderId,
    data.enabledSearchProviderIds,
  )
  data.selectedPublicSearchServiceId = normalizePublicSearchServiceId(data.selectedPublicSearchServiceId)
  if (typeof data.videoEdgeLongPressTo2x !== 'boolean') {
    data.videoEdgeLongPressTo2x = true
  }
  data.videoDefaultSpeed = normalizeVideoSpeed(data.videoDefaultSpeed)
  if (typeof data.pullToRefresh !== 'boolean') {
    data.pullToRefresh = false
  }
  if (typeof data.translateOnDoubleTap !== 'boolean') {
    data.translateOnDoubleTap = (data as any).translateOnTwoFingerTap === true
  }
  if (typeof data.translationTargetLanguage !== 'string' || !data.translationTargetLanguage.trim()) {
    data.translationTargetLanguage = null
  }
  if (!('language' in data)) {
    data.language = null
  } else {
    data.language = normalizeI18nLanguage(data.language as string | null | undefined)
  }
  if (typeof data.doubleBackToExitApp !== 'boolean') {
    data.doubleBackToExitApp = false
  }
  if (typeof data.closeTabsOnExit !== 'boolean') {
    data.closeTabsOnExit = false
  }
  if (typeof data.mentionNotificationsEnabled !== 'boolean') {
    data.mentionNotificationsEnabled = false
  }
  if (typeof data.feedEnabled !== 'boolean') {
    data.feedEnabled = true
  }
  data.xDefaultHomeTimeline = normalizeXHomeTimeline(data.xDefaultHomeTimeline)
  if (typeof data.xDefaultSearchLatest !== 'boolean') {
    data.xDefaultSearchLatest = false
  }
  if (typeof data.hideXHomeTimelineTabs !== 'boolean') {
    data.hideXHomeTimelineTabs = false
  }
  if (typeof data.showReloadButtonInHeader !== 'boolean') {
    data.showReloadButtonInHeader = false
  }
  data.hiddenHeaderMenuActions = normalizeHiddenHeaderMenuActions(data.hiddenHeaderMenuActions)
  if (typeof data.doubleTapToToggleHeader !== 'boolean') {
    data.doubleTapToToggleHeader = false
  }
  if (typeof data.hideToolbarWhenScrolled !== 'boolean') {
    data.hideToolbarWhenScrolled = false
  }
  if (typeof data.deckTabWidth !== 'number') {
    data.deckTabWidth = 400
  }
  if (typeof data.sidebarCollapsed !== 'boolean') {
    data.sidebarCollapsed = false
  }
  data.desktopLayout = normalizeDesktopLayout(data.desktopLayout)
  if (typeof data.askDownloadDestination !== 'boolean') {
    data.askDownloadDestination = false
  }
  if (typeof data.downloadFolderPerSite !== 'boolean') {
    data.downloadFolderPerSite = false
  }
  const local = data as Partial<Store>
  if ('downloadFolder' in local && typeof local.downloadFolder !== 'string') {
    local.downloadFolder = ''
  }
  if (typeof data.oneProfilePerSite !== 'boolean') {
    data.oneProfilePerSite = false
  }
  if (typeof data.anonymousMode !== 'boolean') {
    data.anonymousMode = false
  }
  data.anonymousDisabledHosts = sanitizeSiteKeys(data.anonymousDisabledHosts)
  // The setting of the list of more Instagram posts, which is gone.
  delete (data as Record<string, unknown>).anonymousMorePosts
  if (typeof data.protectWebRtcIp !== 'boolean') {
    data.protectWebRtcIp = true
  }
  if (typeof data.proxyEnabled !== 'boolean') {
    data.proxyEnabled = false
  }
  if (data.proxyType !== 'http' && data.proxyType !== 'socks') {
    data.proxyType = 'http'
  }
  if (typeof data.proxyHost !== 'string') {
    data.proxyHost = ''
  }
  if (typeof data.proxyPort !== 'string') {
    data.proxyPort = ''
  }
  if (typeof data.defaultZoom !== 'number') {
    data.defaultZoom = 100
  }
  if (!data.siteZoom || typeof data.siteZoom !== 'object') {
    data.siteZoom = {}
  }
  return data
}

/**
 * Services added after people had settled their new tab page start off, so an update does not
 * put a new icon there; they are turned on in Settings → Services.
 */
export const defaultOffServices = ['pinterest', 'xueqiu']

export const isServiceEnabled = (
  settings: Pick<Settings, 'disabledServicesArr' | 'enabledServicesArr'>,
  service: string,
) =>
  defaultOffServices.includes(service)
    ? (settings.enabledServicesArr || []).includes(service)
    : !(settings.disabledServicesArr || []).includes(service)

export const settings$: Observable<Store> = observable<Store>({
  language: null,
  autoHideHeader: false,
  doubleTapToToggleHeader: false,
  hideToolbarWhenScrolled: false,
  headerPosition: 'top',
  theme: null,
  dynamicColor: true,
  openExternalLinkInSystemBrowser: false,
  redirectToOldReddit: false,
  xDefaultHomeTimeline: 'for-you',
  xDefaultSearchLatest: false,
  hideXHomeTimelineTabs: false,
  allowHttpWebsite: true,
  askDownloadDestination: false,
  downloadFolderPerSite: false,
  inspectable: false,
  videoEdgeLongPressTo2x: true,
  videoDefaultSpeed: 1,
  pullToRefresh: false,
  translateOnDoubleTap: false,
  translationTargetLanguage: null,
  doubleBackToExitApp: false,
  closeTabsOnExit: false,
  mentionNotificationsEnabled: false,
  feedEnabled: true,
  protectWebRtcIp: true,

  proxyEnabled: false,
  proxyType: 'http',
  proxyHost: '',
  proxyPort: '',
  proxyUsername: '',
  proxyPassword: '',
  downloadFolder: '',

  showNewTabButtonInHeader: true,
  showBackButtonInHeader: false,
  showForwardButtonInHeader: false,
  showReloadButtonInHeader: false,
  showScrollButtonInHeader: false,
  hiddenHeaderMenuActions: [],
  oneHandMode: false,
  oneTabPerSite: false,
  oneProfilePerSite: false,
  anonymousMode: false,
  anonymousDisabledHosts: [],

  deckTabWidth: 400,
  sidebarCollapsed: false,
  desktopLayout: 'auto',

  defaultZoom: 100,
  siteZoom: {},

  disabledServicesArr: [],
  enabledServicesArr: [],
  enabledSearchProviderIds: ['url', 'duckduckgo', 'google'],
  selectedSearchProviderId: 'url',
  selectedPublicSearchServiceId: DEFAULT_PUBLIC_SEARCH_SERVICE_ID,
  customSearchProviders: [],
  profiles: [DEFAULT_PROFILE],
  setLanguage: (language) => {
    settings$.language.set(normalizeI18nLanguage(language))
  },
  setDefaultZoom: (zoom) => {
    settings$.defaultZoom.set(zoom)
  },
  setSiteZoom: (site, zoom) => {
    if (zoom === null) {
      settings$.siteZoom[site].delete()
    } else {
      settings$.siteZoom[site].set(zoom)
    }
  },
  toggleService: (service) => {
    // A service that starts off is tracked by being turned on, every other one by being turned off.
    const list = defaultOffServices.includes(service) ? settings$.enabledServicesArr : settings$.disabledServicesArr
    const index = list.indexOf(service)
    if (index === -1) {
      list.push(service)
    } else {
      list.splice(index, 1)
    }
  },
  toggleSearchProvider: (providerId) => {
    if (providerId === 'url') {
      return
    }

    const ids = settings$.enabledSearchProviderIds.get()
    const index = ids.indexOf(providerId)
    if (index === -1) {
      settings$.enabledSearchProviderIds.push(providerId)
      return
    }

    settings$.enabledSearchProviderIds.splice(index, 1)
    if (settings$.selectedSearchProviderId.get() === providerId) {
      settings$.selectedSearchProviderId.set('url')
    }
  },
  setSelectedSearchProvider: (providerId) => {
    const enabledIds = settings$.enabledSearchProviderIds.get()
    settings$.selectedSearchProviderId.set(enabledIds.includes(providerId) ? providerId : 'url')
  },
  setSelectedPublicSearchService: (serviceId) => {
    settings$.selectedPublicSearchServiceId.set(normalizePublicSearchServiceId(serviceId))
  },
  addCustomSearchProvider: (name, templateUrl): string | null => {
    const trimmedName = name.trim()
    const trimmedTemplateUrl = templateUrl.trim()
    if (!trimmedName || !isValidSearchTemplate(trimmedTemplateUrl)) {
      return null
    }

    const id = genId()
    settings$.customSearchProviders.push({
      id,
      name: trimmedName,
      templateUrl: trimmedTemplateUrl,
      iconUrl: getFaviconUrl(trimmedTemplateUrl),
    })
    if (!settings$.enabledSearchProviderIds.get().includes(id)) {
      settings$.enabledSearchProviderIds.push(id)
    }
    return id
  },
  updateCustomSearchProvider: (id, name, templateUrl) => {
    const providers = settings$.customSearchProviders.get()
    const index = providers.findIndex((provider) => provider.id === id)
    const trimmedName = name.trim()
    const trimmedTemplateUrl = templateUrl.trim()
    if (index === -1 || !trimmedName || !isValidSearchTemplate(trimmedTemplateUrl)) {
      return
    }

    settings$.customSearchProviders[index].assign({
      name: trimmedName,
      templateUrl: trimmedTemplateUrl,
      iconUrl: getFaviconUrl(trimmedTemplateUrl),
    })
  },
  deleteCustomSearchProvider: (id) => {
    const providers = settings$.customSearchProviders.get()
    const index = providers.findIndex((provider) => provider.id === id)
    if (index === -1) {
      return
    }

    settings$.customSearchProviders.splice(index, 1)
    const enabledIds = settings$.enabledSearchProviderIds.get()
    const enabledIndex = enabledIds.indexOf(id)
    if (enabledIndex !== -1) {
      settings$.enabledSearchProviderIds.splice(enabledIndex, 1)
    }
    if (settings$.selectedSearchProviderId.get() === id) {
      settings$.selectedSearchProviderId.set('url')
    }
  },
  addProfile: (name, color) => {
    const trimmedName = name.trim()
    if (!trimmedName) {
      return
    }
    const id = genId()
    settings$.profiles.push({ id, name: trimmedName, color })
    return id
  },
  ensureAnonymousProfile: () => {
    if (!settings$.profiles.get().some((profile) => profile?.id === ANONYMOUS_PROFILE_ID)) {
      settings$.profiles.push({ id: ANONYMOUS_PROFILE_ID, name: ANONYMOUS_PROFILE_NAME, color: ANONYMOUS_PROFILE_COLOR })
    }
    return ANONYMOUS_PROFILE_ID
  },
  setAnonymousMode: (enabled) => {
    if (enabled) {
      settings$.ensureAnonymousProfile()
    }
    settings$.anonymousMode.set(enabled)
  },
  setAnonymousHostDisabled: (host, disabled) => {
    settings$.anonymousDisabledHosts.set(
      updateBlocklistExclusions(settings$.anonymousDisabledHosts.get() || [], host, disabled),
    )
  },
  updateProfile: (id, name, color) => {
    const profiles = settings$.profiles.get()
    const index = profiles.findIndex((p) => p?.id === id)
    const trimmedName = name.trim()
    if (!trimmedName) {
      return
    }
    if (index !== -1) {
      settings$.profiles[index].assign({ name: trimmedName, color })
    }
  },
  deleteProfile: (id) => {
    const profiles = settings$.profiles.get()
    const index = profiles.findIndex((p) => p?.id === id)
    if (index !== -1 && profiles[index] && !profiles[index].isDefault) {
      if (id === ANONYMOUS_PROFILE_ID) {
        // The mode only acts in this profile, and would bring it back on the next start.
        settings$.anonymousMode.set(false)
      }
      settings$.profiles.splice(index, 1)
      void import('@/lib/profile-data')
        .then(({ deleteProfileData }) => deleteProfileData(id))
        .catch((error) => {
          console.warn('Failed to delete profile data', error)
        })
    }
  },
})

migrateProxyCredentials('settings')

syncObservable(settings$, {
  persist: {
    name: 'settings',
    plugin: ObservablePersistMMKV,
    transform: {
      load: (data: Store) => {
        return normalizeSettings({ ...data, ...loadProxyCredentials() })
      },
      save: withoutProxyCredentials,
    },
  },
})

const saveCredentials = () =>
  saveProxyCredentials({ proxyUsername: settings$.proxyUsername.peek(), proxyPassword: settings$.proxyPassword.peek() })
settings$.proxyUsername.onChange(saveCredentials)
settings$.proxyPassword.onChange(saveCredentials)

export const ZOOM_PRESETS = [50, 75, 90, 100, 110, 125, 150, 175, 200, 250, 300]

export const resolveZoom = (
  host: string,
  siteZoom: Record<string, number> | undefined,
  defaultZoom: number | undefined,
) => (host ? siteZoom?.[host] : undefined) ?? defaultZoom ?? 100
