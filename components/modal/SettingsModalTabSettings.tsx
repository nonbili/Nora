import { useState, useEffect, useMemo } from 'react'
import { Alert, Pressable, ScrollView, View, TextInput, useColorScheme, Platform, type TextInputProps } from 'react-native'
import { debounce } from 'es-toolkit'
import { NouButton } from '../button/NouButton'
import { ui$ } from '@/states/ui'
import { services } from '../service/Services'
import { clsx, isWeb, isIos, isAndroid, nIf } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { NouText } from '../NouText'
import { isServiceEnabled, settings$, ZOOM_PRESETS } from '@/states/settings'
import { Segemented } from '../picker/Segmented'
import { bookmarks$ } from '@/states/bookmarks'
import { Image } from 'expo-image'
import { NouMenu } from '../menu/NouMenu'
import { NouSwitch } from '../switch/NouSwitch'
import { t } from 'i18next'
import i18n from 'i18next'
import { MaterialButton } from '../button/IconButtons'
import { MaterialIcons } from '@/components/icons'

import { ProfileManager } from '../profile/ProfileManager'
import { anonymousRules } from '@/content/anonymous-rules'
import { BlocklistSection } from '../blocklist/BlocklistSection'
import { xHomeTimelineValues } from '@/lib/settings/twitter'
import {
  searchSettingsProviderIds,
  getResolvedSearchProvider,
  isValidSearchTemplate,
} from '@/lib/search'
import { SearchProviderIcon } from '../service/SearchProviderIcon'
import { showToast } from '@/lib/toast'
import {
  enableMentionNotifications,
  disableMentionNotifications,
  isMentionNotificationsAvailable,
} from '@/lib/mention-notifications'
import { BaseCenterModal } from './BaseCenterModal'
import { builtinUserStyleDefinitions } from '@/lib/user-styles'
import { userStyles$ } from '@/states/user-styles'
import { settingsUi, SettingsSurface, SettingsRow } from './SettingsPrimitives'
import { useLocales } from 'expo-localization'
import { tabs$ } from '@/states/tabs'
import { isFeedTabUrl } from '@/lib/feed-tab'
import { resolveI18nLanguageFromExpoLocale, supportedI18nLanguages, toBcp47Locale } from '@/lib/i18n'
import { colors } from '@/lib/colors'
import { isDynamicColorAvailable } from '@/lib/dynamic-palette'
import NoraViewModule from '@/modules/nora-view'
import { useTwColor } from '@/lib/theme'
import { videoSpeeds } from '@/lib/video-speed'
import { downloadFolderLabel, getDownloadDestination, pickDownloadFolder, siteFolderLabel } from '@/lib/download-folder'
import { headerMenuOptions, normalizeHiddenHeaderMenuActions, type HeaderMenuActionId } from '@/lib/settings/header-menu'

const headerPositions = ['top', 'bottom'] as const
const desktopLayoutModes = ['auto', 'on', 'off'] as const
const themes = [null, 'dark', 'light'] as const
const moreMenuOptions = headerMenuOptions(isWeb ? 'web' : isAndroid ? 'android' : isIos ? 'ios' : 'native')
const subheaderCls = settingsUi.subheaderCls
const surfaceCls = settingsUi.surfaceCls
const rowCls = settingsUi.rowCls
const rowBorderCls = settingsUi.rowBorderCls
const iconWrapCls = settingsUi.iconWrapCls
const textInputCls = settingsUi.textInputCls
const xTimelineLabels: Record<(typeof xHomeTimelineValues)[number], string> = {
  'for-you': 'settings.xHomeTimeline.forYou',
  following: 'settings.xHomeTimeline.following',
}
const serviceHosts: Record<string, string> = {
  bluesky: 'bsky.app',
  facebook: 'facebook.com',
  'facebook-messenger': 'messenger.com',
  instagram: 'instagram.com',
  linkedin: 'linkedin.com',
  pinterest: 'pinterest.com',
  reddit: 'reddit.com',
  threads: 'threads.net',
  tiktok: 'tiktok.com',
  tumblr: 'tumblr.com',
  vk: 'vk.com',
  x: 'x.com',
}

const normalizeHost = (host: string) => host.replace(/^\*\./, '').replace(/^www\./, '').toLowerCase()
const isDesktop = isWeb && typeof window !== 'undefined' && !!(window as any).electron
const languageNativeNames: Record<string, string> = {
  ar: 'العربية',
  de: 'Deutsch',
  el: 'Ελληνικά',
  en: 'English',
  es: 'Español',
  et: 'Eesti',
  fa: 'فارسی',
  fr: 'Français',
  hu: 'Magyar',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  ja: '日本語',
  ko: '한국어',
  lv: 'Latviešu',
  nl: 'Nederlands',
  pl: 'Polski',
  pt: 'Português',
  pt_BR: 'Português (Brasil)',
  ru: 'Русский',
  sv: 'Svenska',
  th: 'ไทย',
  tr: 'Türkçe',
  uk: 'Українська',
  vi: 'Tiếng Việt',
  zh_Hans: '简体中文',
  zh_Hant: '繁體中文',
}
const translationLanguageNames: Record<string, string> = {
  af: 'Afrikaans', ar: 'Arabic', be: 'Belarusian', bg: 'Bulgarian', bn: 'Bengali', ca: 'Catalan', cs: 'Czech', cy: 'Welsh', da: 'Danish', de: 'German',
  el: 'Greek', en: 'English', eo: 'Esperanto', es: 'Spanish', et: 'Estonian', fa: 'Persian', fi: 'Finnish', fr: 'French', ga: 'Irish', gl: 'Galician',
  gu: 'Gujarati', he: 'Hebrew', hi: 'Hindi', hr: 'Croatian', ht: 'Haitian Creole', hu: 'Hungarian', id: 'Indonesian', is: 'Icelandic', it: 'Italian', ja: 'Japanese',
  ka: 'Georgian', kn: 'Kannada', ko: 'Korean', lt: 'Lithuanian', lv: 'Latvian', mk: 'Macedonian', mr: 'Marathi', ms: 'Malay', mt: 'Maltese', nl: 'Dutch',
  no: 'Norwegian', pl: 'Polish', pt: 'Portuguese', ro: 'Romanian', ru: 'Russian', sk: 'Slovak', sl: 'Slovenian', sq: 'Albanian', sv: 'Swedish', sw: 'Swahili',
  ta: 'Tamil', te: 'Telugu', th: 'Thai', tl: 'Tagalog', tr: 'Turkish', uk: 'Ukrainian', ur: 'Urdu', vi: 'Vietnamese', zh: 'Chinese',
}
const supportsNativeTranslation = !isWeb && (!isIos || Number(Platform.Version) >= 18)
const translationLanguageLabel = (language: string) => {
  const normalized = language.replace('_', '-')
  const baseLanguage = normalized.split('-')[0].toLowerCase()
  try {
    const DisplayNames = Intl.DisplayNames
    const displayName = DisplayNames
      ? new DisplayNames([toBcp47Locale(i18n.language || 'en')], { type: 'language' }).of(normalized)
      : undefined
    if (displayName && displayName !== normalized) return displayName
  } catch {
    // Use the stable fallback below on runtimes with incomplete Intl support.
  }
  return translationLanguageNames[normalized.toLowerCase()]
    || translationLanguageNames[baseLanguage]
    || languageNativeNames[language.replace('-', '_')]
    || languageNativeNames[baseLanguage]
    || normalized
}

const findSupportedTranslationLanguage = (language: string | undefined, available: string[]) => {
  if (!language) return undefined
  const normalized = language.replace('_', '-').toLowerCase()
  return available.find((candidate) => candidate.toLowerCase() === normalized)
    || available.find((candidate) => candidate.split('-')[0].toLowerCase() === normalized.split('-')[0])
}

type ProxyField = 'proxyHost' | 'proxyPort' | 'proxyUsername' | 'proxyPassword'

// Batch keystrokes to avoid restarting proxy connections after every character.
// Flush on blur or dismissal so closing settings never loses the last edit.
const ProxyTextInput = ({ field, ...props }: TextInputProps & { field: ProxyField }) => {
  const saved = useValue(settings$[field])
  const [draft, setDraft] = useState(saved)
  const commit = useMemo(() => debounce((text: string) => settings$[field].set(text), 500), [field])
  useEffect(() => setDraft(saved), [saved])
  useEffect(() => () => commit.flush(), [commit])
  return (
    <TextInput
      {...props}
      value={draft}
      onChangeText={(text) => { setDraft(text); commit(text) }}
      onBlur={() => commit.flush()}
      onEndEditing={({ nativeEvent }) => { commit(nativeEvent.text); commit.flush() }}
    />
  )
}

export const SettingsBrowsingContent: React.FC<{ onFocusInput?: () => void }> = ({ onFocusInput }) => {
  const tw = useTwColor()
  const settings = useValue(settings$)
  const supportsProxyAuthentication = isAndroid || (isIos && Number.parseInt(String(Platform.Version), 10) >= 17)
  const builtinScripts = useValue(userStyles$.builtinScripts)
  const downloadDestination = getDownloadDestination(settings)

  const chooseDownloadFolder = async () => {
    try {
      const folder = await pickDownloadFolder(settings$.downloadFolder.peek())
      if (folder) settings$.assign({ askDownloadDestination: false, downloadFolder: folder })
    } catch {
      showToast(t('settings.downloadFolderFailed'))
    }
  }

  return (
    <View className="pb-4">
      {!isWeb || isDesktop ? (
        <>
          <NouText className={subheaderCls}>{t('settings.browsing.features')}</NouText>
          <SettingsSurface>
            <SettingsRow>
              <NouSwitch
                label={<NouText>{t('settings.openExternalLink')}</NouText>}
                value={settings.openExternalLinkInSystemBrowser}
                onPress={() => settings$.openExternalLinkInSystemBrowser.toggle()}
              />
            </SettingsRow>
            {nIf(
              !isWeb,
              <SettingsRow>
                <NouSwitch
                  label={<NouText>{t('settings.oneTabPerSite')}</NouText>}
                  value={settings.oneTabPerSite}
                  onPress={() => settings$.oneTabPerSite.toggle()}
                />
              </SettingsRow>,
            )}
            <SettingsRow>
              <NouSwitch
                label={
                  <View>
                    <NouText>{t('settings.feed')}</NouText>
                    <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t('settings.feedHint')}</NouText>
                  </View>
                }
                value={settings.feedEnabled}
                onPress={() => {
                  const next = !settings.feedEnabled
                  settings$.feedEnabled.set(next)
                  if (!next) {
                    tabs$.closeTabsByIds(tabs$.tabs.get().filter((tab) => isFeedTabUrl(tab.url)).map((tab) => tab.id))
                  }
                }}
              />
            </SettingsRow>
            {nIf(
              isAndroid,
              <SettingsRow>
                <NouSwitch
                  label={<NouText>{t('settings.doubleBackToExitApp')}</NouText>}
                  value={settings.doubleBackToExitApp}
                  onPress={() => settings$.doubleBackToExitApp.toggle()}
                />
              </SettingsRow>,
            )}
            <SettingsRow>
              <NouSwitch
                label={
                  <View>
                    <NouText>{t('settings.closeTabsOnExit')}</NouText>
                    <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t('settings.closeTabsOnExitHint')}</NouText>
                  </View>
                }
                value={settings.closeTabsOnExit}
                onPress={() => settings$.closeTabsOnExit.toggle()}
              />
            </SettingsRow>
            {nIf(
              !isWeb,
              <SettingsRow>
                <NouSwitch
                  label={<NouText>{t('settings.videoEdgeLongPressTo2x')}</NouText>}
                  value={settings.videoEdgeLongPressTo2x}
                  onPress={() => settings$.videoEdgeLongPressTo2x.toggle()}
                />
              </SettingsRow>,
            )}
            <SettingsRow className="items-center flex-row justify-between">
              <View className="flex-1 pr-3">
                <NouText>{t('settings.videoDefaultSpeed')}</NouText>
              </View>
              <View className="flex-row items-center gap-1">
                <View className="rounded-lg bg-zinc-100 dark:bg-zinc-950 px-2.5 py-1">
                  <NouText className="text-sm text-zinc-600 dark:text-zinc-400">{settings.videoDefaultSpeed}x</NouText>
                </View>
                <NouMenu
                  trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                  items={videoSpeeds.map((speed) => ({
                    label: `${speed}x`,
                    handler: () => settings$.videoDefaultSpeed.set(speed),
                    metaLabel: settings.videoDefaultSpeed === speed ? '✓' : undefined,
                  }))}
                />
              </View>
            </SettingsRow>
            {nIf(
              isAndroid || isIos,
              <SettingsRow>
                <NouSwitch
                  label={<NouText>{t('settings.pullToRefresh')}</NouText>}
                  value={settings.pullToRefresh}
                  onPress={() => settings$.pullToRefresh.toggle()}
                />
              </SettingsRow>,
            )}
            <SettingsRow isLast>
              <NouSwitch
                label={<NouText>{t('settings.enterInsertsNewline')}</NouText>}
                value={builtinScripts['enter-as-shift-enter']?.enabled ?? false}
                onPress={() => userStyles$.toggleBuiltinScript('enter-as-shift-enter')}
              />
            </SettingsRow>
          </SettingsSurface>
        </>
      ) : null}

      {nIf(
        !isWeb && isMentionNotificationsAvailable,
        <View className="mt-10">
          <NouText className={subheaderCls}>{t('settings.sections.notifications')}</NouText>
          <SettingsSurface>
            <SettingsRow isLast>
              <NouSwitch
                label={
                  <View>
                    <NouText>{t('settings.mentionNotifications')}</NouText>
                    <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                      {t('settings.mentionNotificationsSites')}
                    </NouText>
                  </View>
                }
                value={settings.mentionNotificationsEnabled}
                onPress={async () => {
                  const next = !settings.mentionNotificationsEnabled
                  if (next) {
                    const r = await enableMentionNotifications()
                    if (!r.ok) {
                      showToast(r.reason || 'Failed to enable')
                      return
                    }
                    settings$.mentionNotificationsEnabled.set(true)
                  } else {
                    settings$.mentionNotificationsEnabled.set(false)
                    await disableMentionNotifications()
                  }
                }}
              />
            </SettingsRow>
          </SettingsSurface>
          <NouText className="mt-2 px-4 text-sm text-zinc-600 dark:text-zinc-400">
            {t('settings.mentionNotificationsHint')}
          </NouText>
        </View>,
      )}

      {isAndroid ? (
        <View className="mt-10">
          <NouText className={subheaderCls}>{t('settings.downloads')}</NouText>
          <SettingsSurface>
            <SettingsRow isLast={downloadDestination === 'ask'} className="items-center flex-row justify-between">
              <View className="flex-1 pr-3">
                <NouText>{t('settings.downloadDestination')}</NouText>
              </View>
              <View className="flex-row items-center gap-1 shrink">
                <View className="shrink rounded-lg bg-zinc-100 dark:bg-zinc-950 px-2.5 py-1">
                  <NouText className="text-sm text-zinc-600 dark:text-zinc-400" numberOfLines={1}>
                    {downloadDestination === 'folder'
                      ? downloadFolderLabel(settings.downloadFolder)
                      : downloadDestination === 'ask'
                        ? t('settings.downloadDestinationAsk')
                        : t('settings.downloadDestinationDownloads')}
                  </NouText>
                </View>
                <NouMenu
                  trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                  items={[
                    {
                      label: t('settings.downloadDestinationDownloads'),
                      handler: () => settings$.assign({ askDownloadDestination: false, downloadFolder: '' }),
                      metaLabel: downloadDestination === 'downloads' ? '✓' : undefined,
                    },
                    {
                      label: t('settings.downloadDestinationAsk'),
                      handler: () => settings$.assign({ askDownloadDestination: true, downloadFolder: '' }),
                      metaLabel: downloadDestination === 'ask' ? '✓' : undefined,
                    },
                    {
                      label: t('settings.downloadDestinationFolder'),
                      handler: chooseDownloadFolder,
                      metaLabel: downloadDestination === 'folder' ? '✓' : undefined,
                    },
                  ]}
                />
              </View>
            </SettingsRow>
            {downloadDestination === 'ask' ? null : (
              <SettingsRow isLast>
                <NouSwitch
                  label={
                    <View>
                      <NouText>{t('settings.downloadFolderPerSite')}</NouText>
                      <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                        {t('settings.downloadFolderPerSiteHint', {
                          folder: siteFolderLabel(settings.downloadFolder, 'Instagram'),
                          interpolation: { escapeValue: false },
                        })}
                      </NouText>
                    </View>
                  }
                  value={settings.downloadFolderPerSite}
                  onPress={() => settings$.downloadFolderPerSite.toggle()}
                />
              </SettingsRow>
            )}
          </SettingsSurface>
        </View>
      ) : null}

      <View className="mt-10">
        <NouText className={subheaderCls}>{t('blocklist.label')}</NouText>
        <View className={surfaceCls}>
          <View className={rowCls}>
            <BlocklistSection hideTitle />
          </View>
        </View>
      </View>

      {!isWeb ? (
        <View className="mt-10">
          <NouText className={subheaderCls}>{t('settings.sections.advanced')}</NouText>
          <View className={surfaceCls}>
            {nIf(
              isAndroid,
              <View className={clsx(rowCls, rowBorderCls)}>
                <NouSwitch
                  label={<NouText>{t('settings.allowHttpWebsite')}</NouText>}
                  value={settings.allowHttpWebsite}
                  onPress={() => settings$.allowHttpWebsite.toggle()}
                />
              </View>,
            )}
            <View className={rowCls}>
              <NouSwitch
                label={<NouText>{t('settings.inspectable')}</NouText>}
                value={settings.inspectable}
                onPress={() => settings$.inspectable.toggle()}
              />
            </View>
          </View>
        </View>
      ) : null}

      {nIf(
        !isWeb || isDesktop,
        <View className="mt-10">
          <NouText className={subheaderCls}>{t('settings.webrtc.label')}</NouText>
          <View className={surfaceCls}>
            <View className={rowCls}>
              <NouSwitch
                label={<NouText>{t('settings.webrtc.protectIp')}</NouText>}
                value={settings.protectWebRtcIp}
                onPress={() => settings$.protectWebRtcIp.toggle()}
              />
            </View>
          </View>
          <NouText className="mt-2 px-4 text-sm text-zinc-600 dark:text-zinc-400">
            {t('settings.webrtc.protectIpHint')}
          </NouText>
        </View>,
      )}

      {nIf(
        !isWeb,
        <View className="mt-10">
          <NouText className={subheaderCls}>{t('settings.proxy.label')}</NouText>
          <View className={surfaceCls}>
            <View className={clsx(rowCls, settings.proxyEnabled && rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.proxy.enabled')}</NouText>}
                value={settings.proxyEnabled}
                onPress={() => settings$.proxyEnabled.toggle()}
              />
            </View>
            {isIos && !supportsProxyAuthentication && (
              <NouText className="px-4 pb-4 text-sm text-zinc-600 dark:text-zinc-400">
                {t('settings.proxy.iosRequires17')}
              </NouText>
            )}
            {settings.proxyEnabled && (
              <>
                <View className={clsx(rowCls, rowBorderCls, 'flex-row items-center justify-between gap-3')}>
                  <NouText>{t('settings.proxy.type')}</NouText>
                  <Segemented
                    options={['HTTP', 'SOCKS']}
                    selectedIndex={settings.proxyType === 'socks' ? 1 : 0}
                    size={1}
                    onChange={(index) => {
                      if (index === 1 && !supportsProxyAuthentication) {
                        showToast(t('settings.proxy.iosRequires17'))
                        return
                      }
                      settings$.proxyType.set(index === 1 ? 'socks' : 'http')
                    }}
                  />
                </View>
                <View className={clsx(rowCls, rowBorderCls, 'flex-row items-center justify-between gap-3')}>
                  <NouText className="w-24">{t('settings.proxy.host')}</NouText>
                  <ProxyTextInput
                    className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-zinc-900 dark:text-white text-right"
                    field="proxyHost"
                    placeholder={t('settings.proxy.hostPlaceholder')}
                    placeholderTextColor={tw('#71717a')}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onFocus={onFocusInput}
                  />
                </View>
                <View className={clsx(rowCls, rowBorderCls, 'flex-row items-center justify-between gap-3')}>
                  <NouText className="w-24">{t('settings.proxy.port')}</NouText>
                  <ProxyTextInput
                    className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-zinc-900 dark:text-white w-32 text-right"
                    field="proxyPort"
                    placeholder={t('settings.proxy.portPlaceholder')}
                    placeholderTextColor={tw('#71717a')}
                    keyboardType="numeric"
                    returnKeyType="done"
                    onFocus={onFocusInput}
                  />
                </View>
                {supportsProxyAuthentication && (['proxyUsername', 'proxyPassword'] as const).map((field) => (
                  <View key={field} className={clsx(rowCls, rowBorderCls, 'flex-row items-center justify-between gap-3')}>
                    <NouText className="w-24">
                      {t(field === 'proxyUsername' ? 'settings.proxy.username' : 'settings.proxy.password')}
                    </NouText>
                    <ProxyTextInput
                      className="flex-1 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-zinc-900 dark:text-white text-right"
                      accessibilityLabel={t(field === 'proxyUsername' ? 'settings.proxy.username' : 'settings.proxy.password')}
                      field={field}
                      secureTextEntry={field === 'proxyPassword'}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onFocus={onFocusInput}
                    />
                  </View>
                ))}
                {supportsProxyAuthentication && <NouText className="px-4 py-4 text-sm text-zinc-600 dark:text-zinc-400">
                  {t(isIos ? 'settings.proxy.credentialsHintIos' : 'settings.proxy.credentialsHint')}
                </NouText>}
              </>
            )}
          </View>
        </View>,
      )}
    </View>
  )
}

export const SettingsAppearanceContent = () => {
  const tw = useTwColor()
  const settings = useValue(settings$)
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const locales = useLocales()
  const [deckTabWidthInput, setDeckTabWidthInput] = useState(settings.deckTabWidth.toString())
  const [headerMenuExpanded, setHeaderMenuExpanded] = useState(false)
  const hiddenHeaderMenuActions = settings.hiddenHeaderMenuActions
  const toggleHeaderMenuAction = (id: HeaderMenuActionId) => {
    const hidden = settings$.hiddenHeaderMenuActions.get()
    settings$.hiddenHeaderMenuActions.set(
      hidden.includes(id) ? hidden.filter((action) => action !== id) : normalizeHiddenHeaderMenuActions([...hidden, id]),
    )
  }
  const [translationLanguages, setTranslationLanguages] = useState<string[]>([])
  const translationAvailable = supportsNativeTranslation && translationLanguages.length > 0
  const systemLanguage = resolveI18nLanguageFromExpoLocale(locales[0]) || 'en'
  const effectiveLanguage = settings.language || systemLanguage
  const isSystemLanguageSelected = settings.language == null
  const toLanguageLabel = (code: string) => languageNativeNames[code] || code
  const currentLanguageLabel = settings.language
    ? toLanguageLabel(settings.language)
    : `${t('settings.language.system')} (${toLanguageLabel(effectiveLanguage)})`
  const languageMenuItems = [
    {
      label: `${t('settings.language.system')} (${toLanguageLabel(systemLanguage)})`,
      handler: () => settings$.setLanguage(null),
      metaLabel: isSystemLanguageSelected ? '✓' : undefined,
    },
    ...supportedI18nLanguages.map((language) => ({
      label: toLanguageLabel(language),
      handler: () => settings$.setLanguage(language),
      metaLabel: settings.language === language ? '✓' : undefined,
    })),
  ]
  const appTranslationLanguage = findSupportedTranslationLanguage(effectiveLanguage, translationLanguages)
  const systemTranslationLanguage = findSupportedTranslationLanguage(locales[0]?.languageCode ?? undefined, translationLanguages)
  const preferredTranslationLanguages = [
    appTranslationLanguage ? { language: appTranslationLanguage, metaLabel: t('settings.translation.appLanguage') } : null,
    systemTranslationLanguage && systemTranslationLanguage !== appTranslationLanguage
      ? { language: systemTranslationLanguage, metaLabel: t('settings.translation.systemLanguage') }
      : null,
  ].filter((item): item is { language: string; metaLabel: string } => Boolean(item))
  const translationLanguageMenuItems = [
    ...preferredTranslationLanguages,
    ...translationLanguages
      .filter((language) => !preferredTranslationLanguages.some((item) => item.language === language))
      .sort((a, b) =>
        translationLanguageLabel(a).localeCompare(translationLanguageLabel(b), toBcp47Locale(i18n.language || 'en')),
      )
      .map((language) => ({ language, metaLabel: undefined })),
  ]

  useEffect(() => {
    setDeckTabWidthInput(settings.deckTabWidth.toString())
  }, [settings.deckTabWidth])

  useEffect(() => {
    if (!supportsNativeTranslation) return
    let active = true
    void NoraViewModule.getTranslationSupportedLanguages()
      .then((languages) => {
        if (!active) return
        const next = [...new Set(languages)]
        setTranslationLanguages(next)
        if (settings$.translationTargetLanguage.get() && !next.includes(settings$.translationTargetLanguage.get()!)) {
          settings$.assign({ translateOnDoubleTap: false, translationTargetLanguage: null })
        }
      })
      .catch(() => active && setTranslationLanguages([]))
    return () => { active = false }
  }, [])

  const submitDeckTabWidth = () => {
    const parsed = parseInt(deckTabWidthInput, 10)
    if (!isNaN(parsed) && parsed > 0) {
      settings$.deckTabWidth.set(parsed)
      setDeckTabWidthInput(parsed.toString())
    } else {
      setDeckTabWidthInput(settings.deckTabWidth.toString())
    }
  }

  return (
    <View className="pb-4">
      {nIf(
        isWeb,
        <>
          <NouText className={subheaderCls}>{t('settings.appearance.toolbar')}</NouText>
          <View className={surfaceCls}>
            <View className={clsx('items-center flex-row justify-between', rowCls)}>
              <View>
                <NouText>{t('settings.appearance.deckTabWidth')}</NouText>
                <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                  {t('settings.appearance.deckTabWidthHint', { value: settings.deckTabWidth })}
                </NouText>
              </View>
              <View className="flex-row items-center gap-2">
                <TextInput
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-zinc-900 dark:text-white w-24 text-center"
                  value={deckTabWidthInput}
                  onChangeText={setDeckTabWidthInput}
                  onEndEditing={submitDeckTabWidth}
                  onSubmitEditing={submitDeckTabWidth}
                  keyboardType="numeric"
                  returnKeyType="done"
                />
                <NouMenu
                  trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                  items={[
                    {
                      label: t('common.reset'),
                      handler: () => {
                        settings$.deckTabWidth.set(400)
                      },
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </>,
      )}

      <NouText className={subheaderCls}>{t('settings.appearance.toolbar')}</NouText>
      <View className={surfaceCls}>
        {!isWeb && (
          <>
            <View className={clsx('items-center flex-row justify-between', rowCls, rowBorderCls)}>
              <NouText>{t('settings.headerPosition.label')}</NouText>
              <Segemented
                options={[t('settings.headerPosition.top'), t('settings.headerPosition.bottom')]}
                selectedIndex={headerPositions.indexOf(settings.headerPosition)}
                size={1}
                onChange={(index) => settings$.headerPosition.set(headerPositions[index])}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={
                  <View>
                    <NouText>{t('settings.oneHandMode')}</NouText>
                    <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{t('settings.oneHandModeHint')}</NouText>
                  </View>
                }
                value={settings.oneHandMode}
                onPress={() => settings$.oneHandMode.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.doubleTapToToggleHeader')}</NouText>}
                value={settings.doubleTapToToggleHeader}
                onPress={() => settings$.doubleTapToToggleHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.hideHeader')}</NouText>}
                value={settings.autoHideHeader}
                onPress={() => settings$.autoHideHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.hideToolbarWhenScrolled')}</NouText>}
                value={settings.hideToolbarWhenScrolled}
                onPress={() => settings$.hideToolbarWhenScrolled.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.showNewTabButton')}</NouText>}
                value={settings.showNewTabButtonInHeader}
                onPress={() => settings$.showNewTabButtonInHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.showBackButton')}</NouText>}
                value={settings.showBackButtonInHeader}
                onPress={() => settings$.showBackButtonInHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.showForwardButton')}</NouText>}
                value={settings.showForwardButtonInHeader}
                onPress={() => settings$.showForwardButtonInHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.showReloadButton')}</NouText>}
                value={settings.showReloadButtonInHeader}
                onPress={() => settings$.showReloadButtonInHeader.toggle()}
              />
            </View>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouSwitch
                label={<NouText>{t('settings.showScrollButton')}</NouText>}
                value={settings.showScrollButtonInHeader}
                onPress={() => settings$.showScrollButtonInHeader.toggle()}
              />
            </View>
          </>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: headerMenuExpanded }}
          onPress={() => setHeaderMenuExpanded(!headerMenuExpanded)}
          className={clsx('flex-row items-center justify-between', rowCls, headerMenuExpanded && rowBorderCls)}
        >
          <NouText className="flex-1">{t('settings.headerMenu.label')}</NouText>
          <MaterialIcons name={headerMenuExpanded ? 'expand-less' : 'expand-more'} size={24} color={tw(colors.iconSubtle)} />
        </Pressable>
        {headerMenuExpanded && (
          <>
            <View className={clsx(rowCls, rowBorderCls)}>
              <NouText className="text-sm text-zinc-600 dark:text-zinc-400">{t('settings.headerMenu.hint')}</NouText>
            </View>
            {moreMenuOptions.map(({ id, labelKey }) => (
              <View key={id} className={clsx(rowCls, rowBorderCls)}>
                <NouSwitch label={t(labelKey)} value={!hiddenHeaderMenuActions.includes(id)} onPress={() => toggleHeaderMenuAction(id)} />
              </View>
            ))}
            <View className={clsx(rowCls, 'items-start')}>
              <NouButton
                size="1"
                variant="outline"
                disabled={!hiddenHeaderMenuActions.length}
                onPress={() => settings$.hiddenHeaderMenuActions.set([])}
              >
                {t('settings.headerMenu.reset')}
              </NouButton>
            </View>
          </>
        )}
      </View>

      <NouText className="mt-8 mb-3 text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">
        {t('settings.language.label')}
      </NouText>
      <View className={surfaceCls}>
        <View className={clsx('items-center flex-row justify-between', rowCls, translationAvailable && rowBorderCls)}>
          <View className="flex-1 pr-3">
            <NouText>{t('settings.language.label')}</NouText>
            <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
              {currentLanguageLabel}
            </NouText>
          </View>
              <NouMenu
                trigger={
                  isWeb ? (
                    <NouButton size="1" variant="outline" onPress={() => {}}>
                      {currentLanguageLabel}
                    </NouButton>
                  ) : isIos ? (
                    'ellipsis'
                  ) : (
                'filled.MoreVert'
              )
            }
            items={languageMenuItems}
          />
        </View>
        {translationAvailable ? (
          <View className={rowCls}>
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1">
                <NouText>{t('settings.translation.enable')}</NouText>
                <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {settings.translateOnDoubleTap && settings.translationTargetLanguage
                    ? `${t('settings.translation.targetLanguage')} ${translationLanguageLabel(settings.translationTargetLanguage)}`
                    : t('common.off')}
                </NouText>
              </View>
              <NouMenu
                trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
                items={[
                  {
                    label: t('common.off'),
                    metaLabel: settings.translateOnDoubleTap ? undefined : '✓',
                    handler: () => settings$.translateOnDoubleTap.set(false),
                  },
                  { kind: 'separator', label: '', handler: () => {} },
                  ...translationLanguageMenuItems.map(({ language, metaLabel }) => ({
                    label: translationLanguageLabel(language),
                    metaLabel:
                      settings.translateOnDoubleTap && settings.translationTargetLanguage === language ? '✓' : metaLabel,
                    handler: () =>
                      settings$.assign({ translationTargetLanguage: language, translateOnDoubleTap: true }),
                  })),
                ]}
              />
            </View>
          </View>
        ) : null}
      </View>

      <NouText className="mt-8 mb-3 text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">
        {t('settings.theme.label')}
      </NouText>
      <View className={surfaceCls}>
        <View className={clsx('flex-row items-center justify-between gap-3', rowCls)}>
          <NouText>{t('settings.theme.label')}</NouText>
          <Segemented
            options={[t('settings.theme.system'), t('settings.theme.dark'), t('settings.theme.light')]}
            selectedIndex={themes.indexOf(settings.theme)}
            size={1}
            onChange={(index) => settings$.theme.set(themes[index])}
          />
        </View>
        {nIf(
          isDynamicColorAvailable,
          <View className={clsx('border-t-2 border-zinc-100 dark:border-zinc-950', rowCls)}>
            <NouSwitch
              label={
                <View>
                  <NouText>{t('settings.dynamicColor.label')}</NouText>
                  <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                    {t('settings.dynamicColor.hint')}
                  </NouText>
                </View>
              }
              value={settings.dynamicColor}
              onPress={() => settings$.dynamicColor.toggle()}
            />
          </View>,
        )}
      </View>

      <NouText className="mt-8 mb-3 text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">
        {t('settings.zoom.label') || 'Page Zoom'}
      </NouText>
      <View className={surfaceCls}>
        <View className={clsx('items-center flex-row justify-between', rowCls)}>
          <View className="flex-1 pr-3">
            <NouText>{t('settings.zoom.defaultLabel') || 'Default zoom'}</NouText>
          </View>
          <View className="flex-row items-center gap-1">
            <View className="rounded-lg bg-zinc-100 dark:bg-zinc-950 px-2.5 py-1">
              <NouText className="text-sm text-zinc-600 dark:text-zinc-400">{settings.defaultZoom}%</NouText>
            </View>
            <NouMenu
              trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
              items={ZOOM_PRESETS.map((zoom) => ({
                label: `${zoom}%`,
                handler: () => settings$.setDefaultZoom(zoom),
                metaLabel: settings.defaultZoom === zoom ? '✓' : undefined,
              }))}
            />
          </View>
        </View>
      </View>

      {Object.keys(settings.siteZoom || {}).length > 0 ? (
        <>
          <NouText className="mt-8 mb-3 text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">
            {t('settings.zoom.siteZoomLabel') || 'Per-site zoom'}
          </NouText>
          <View className={surfaceCls}>
            {Object.entries(settings.siteZoom || {}).map(([site, zoom], index, arr) => (
              <View
                key={site}
                className={clsx(
                  'items-center flex-row justify-between',
                  rowCls,
                  index < arr.length - 1 && rowBorderCls,
                )}
              >
                <View className="flex-1 pr-3">
                  <NouText>{site}</NouText>
                  <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                    {zoom}%
                  </NouText>
                </View>
                <MaterialButton
                  name="close"
                  accessibilityLabel={`${t('common.reset')} ${site}`}
                  color={isDark ? tw(colors.icon) : tw(colors.iconLightStrong)}
                  onPress={() => settings$.setSiteZoom(site, null)}
                />
              </View>
            ))}
          </View>
        </>
      ) : null}

      {nIf(
        !isWeb,
        <View className="mt-8">
          <NouText className={subheaderCls}>{t('settings.appearance.desktopLayout')}</NouText>
          <View className={surfaceCls}>
            <View className={clsx('items-center flex-row justify-between', rowCls, rowBorderCls)}>
              <View className="flex-1 pr-3">
                <NouText>{t('settings.appearance.desktopLayout')}</NouText>
                <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                  {t('settings.appearance.desktopLayoutHint')}
                </NouText>
              </View>
              <Segemented
                options={[
                  t('settings.appearance.desktopLayoutAuto'),
                  t('settings.appearance.desktopLayoutOn'),
                  t('settings.appearance.desktopLayoutOff'),
                ]}
                selectedIndex={desktopLayoutModes.indexOf(settings.desktopLayout)}
                size={1}
                onChange={(index) => settings$.desktopLayout.set(desktopLayoutModes[index])}
              />
            </View>
            <View className={clsx('items-center flex-row justify-between', rowCls)}>
              <View className="flex-1 pr-3">
                <NouText>{t('settings.appearance.deckTabWidth')}</NouText>
                <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">
                  {t('settings.appearance.deckTabWidthHint', { value: settings.deckTabWidth })}
                </NouText>
              </View>
              <View className="flex-row items-center gap-2">
                <TextInput
                  className="rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-zinc-900 dark:text-white w-24 text-center"
                  value={deckTabWidthInput}
                  onChangeText={setDeckTabWidthInput}
                  onEndEditing={submitDeckTabWidth}
                  onSubmitEditing={submitDeckTabWidth}
                  keyboardType="numeric"
                  returnKeyType="done"
                />
                <NouMenu
                  trigger={isIos ? 'ellipsis' : 'filled.MoreVert'}
                  items={[
                    {
                      label: t('common.reset'),
                      handler: () => settings$.deckTabWidth.set(400),
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>,
      )}
    </View>
  )
}

const anonymousSites = [...new Set(anonymousRules.flatMap((rule) => rule.hosts))].join(', ')

export const SettingsProfilesContent = () => {
  const settings = useValue(settings$)

  return (
    <View className="pb-4">
      <View className="mb-6">
        <ProfileManager />
      </View>
      <NouText className={subheaderCls}>{t('settings.profiles.sessionMode')}</NouText>
      <SettingsSurface className="mb-10">
        <SettingsRow isLast>
          <NouSwitch
            label={
              <View>
                <NouText>{t('settings.oneProfilePerSite')}</NouText>
                <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {t('settings.oneProfilePerSiteHint')}
                </NouText>
              </View>
            }
            value={settings.oneProfilePerSite}
            onPress={() => settings$.oneProfilePerSite.toggle()}
          />
        </SettingsRow>
      </SettingsSurface>
      <NouText className={subheaderCls}>{t('settings.anonymous.title')}</NouText>
      <SettingsSurface className="mb-10">
        <SettingsRow isLast>
          <NouSwitch
            label={
              <View>
                <NouText>{t('settings.anonymous.enable')}</NouText>
                <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                  {t('settings.anonymous.hint', { sites: anonymousSites })}
                </NouText>
              </View>
            }
            value={settings.anonymousMode}
            onPress={() => settings$.setAnonymousMode(!settings.anonymousMode)}
          />
        </SettingsRow>
      </SettingsSurface>
      <View>
        <NouText className={subheaderCls}>{t('settings.profiles.injectCookie')}</NouText>
        <View className={surfaceCls}>
          <View className="px-4 py-4">
            <NouText className="text-sm leading-6 text-zinc-600 dark:text-gray-400">
              {t('settings.profiles.injectCookieHint')}
            </NouText>
            <View className="mt-5 flex-row justify-end">
              <NouButton
                variant="outline"
                onPress={() =>
                  ui$.assign({
                    cookieModalOpen: true,
                  })
                }
              >
                {t('settings.injectCookie')}
              </NouButton>
            </View>
          </View>
        </View>
      </View>
    </View>
  )
}

export const SettingsServicesContent = () => {
  const settings = useValue(settings$)
  const builtinStyles = useValue(userStyles$.builtins)
  const xTimelineIndex = xHomeTimelineValues.indexOf(settings.xDefaultHomeTimeline)
  const entries = Object.entries(services)
    .map(([serviceId, [serviceName, serviceIcon]]) => {
      const host = serviceHosts[serviceId] || `${serviceId}.com`
      const hostKey = normalizeHost(host)
      const matchingBuiltins = builtinUserStyleDefinitions.filter((definition) =>
        definition.hostGlobs.some((glob) => normalizeHost(glob) === hostKey),
      )
      return {
        serviceId,
        serviceName,
        serviceIcon,
        host,
        matchingBuiltins,
      }
    })
    .sort((a, b) => a.serviceName.localeCompare(b.serviceName))

  return (
    <View>
      <View className="gap-5">
        {entries.map((entry) => {
          const serviceEnabled = isServiceEnabled(settings, entry.serviceId)
          const hasRedditSettings = !isWeb && entry.serviceId === 'reddit'
          const hasXSettings = entry.serviceId === 'x'
          const rowCount = serviceEnabled
            ? 1 + entry.matchingBuiltins.length + (hasRedditSettings ? 1 : 0) + (hasXSettings ? 1 : 0)
            : 1
          let rowIndex = 0
          const nextRowBorderClass = () => {
            const borderCls = rowIndex !== rowCount - 1 ? rowBorderCls : ''
            rowIndex += 1
            return borderCls
          }

          return (
            <View key={entry.serviceId}>
              <View className={surfaceCls}>
                <View className={clsx(rowCls, nextRowBorderClass())}>
                  <NouSwitch
                    label={
                      <View className="flex-row items-center gap-2">
                        {entry.serviceIcon()}
                        <NouText>{entry.serviceName}</NouText>
                      </View>
                    }
                    value={serviceEnabled}
                    onPress={() => settings$.toggleService(entry.serviceId)}
                  />
                </View>
                {serviceEnabled ? (
                  <>
                    {entry.matchingBuiltins.map((definition) => (
                      <View key={definition.id} className={clsx(rowCls, nextRowBorderClass())}>
                        <NouSwitch
                          label={<NouText>{t(definition.labelKey)}</NouText>}
                          value={builtinStyles[definition.id]?.enabled ?? true}
                          onPress={() => userStyles$.toggleBuiltin(definition.id)}
                        />
                      </View>
                    ))}
                    {hasRedditSettings ? (
                      <View className={clsx(rowCls, nextRowBorderClass())}>
                        <NouSwitch
                          label={<NouText>{t('settings.redirectToOldReddit')}</NouText>}
                          value={settings.redirectToOldReddit}
                          onPress={() => settings$.redirectToOldReddit.toggle()}
                        />
                      </View>
                    ) : null}
                    {hasXSettings ? (
                      <View className={clsx(rowCls, nextRowBorderClass())}>
                        <NouSwitch
                          label={<NouText>{t('settings.xDefaultSearchLatest')}</NouText>}
                          value={settings.xDefaultSearchLatest}
                          onPress={() => settings$.xDefaultSearchLatest.toggle()}
                        />
                      </View>
                    ) : null}
                    {hasXSettings ? (
                      <View className={clsx(rowCls, nextRowBorderClass(), 'flex-row items-center justify-between gap-3')}>
                        <NouText className="flex-1">{t('settings.xHomeTimeline.label')}</NouText>
                        <Segemented
                          options={xHomeTimelineValues.map((value) => t(xTimelineLabels[value]))}
                          selectedIndex={Math.max(0, xTimelineIndex)}
                          size={1}
                          onChange={(index) => settings$.xDefaultHomeTimeline.set(xHomeTimelineValues[index])}
                        />
                      </View>
                    ) : null}
                  </>
                ) : null}
              </View>
            </View>
          )
        })}
      </View>
    </View>
  )
}

export const SettingsBookmarksContent = () => {
  const bookmarks = useValue(bookmarks$.bookmarks)

  return (
    <View className="pb-4">
      <NouText className={subheaderCls}>{t('settings.bookmarks.saved')}</NouText>
      <View className={surfaceCls}>
        {!bookmarks.length ? <NouText className="px-4 py-4 text-sm text-zinc-600 dark:text-gray-500">{t('settings.bookmarks.empty')}</NouText> : null}
        {bookmarks.map((bookmark, index) => (
          <View
            className={clsx(
              rowCls,
              'flex-row items-center justify-between gap-5',
              index !== bookmarks.length - 1 && rowBorderCls,
            )}
            key={index}
          >
            <View className="flex-row items-center gap-2 w-[70%]">
              <Image source={bookmark.icon} style={{ width: 24, height: 24 }} />
              <NouText numberOfLines={1}>{bookmark.title}</NouText>
            </View>
            <NouMenu
              trigger={isWeb ? <MaterialButton name="more-vert" /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
              items={[{ label: t('menus.delete'), handler: () => bookmarks$.deleteBookmark(index) }]}
            />
          </View>
        ))}
      </View>
    </View>
  )
}

type SearchProviderDraft = {
  id: string | null
  name: string
  templateUrl: string
}

const emptySearchProviderDraft: SearchProviderDraft = {
  id: null,
  name: '',
  templateUrl: '',
}

export const SettingsSearchContent = () => {
  const tw = useTwColor()
  const enabledSearchProviderIds = useValue(settings$.enabledSearchProviderIds)
  const customSearchProviders = useValue(settings$.customSearchProviders)
  const [editorOpen, setEditorOpen] = useState(false)
  const [draft, setDraft] = useState<SearchProviderDraft>(emptySearchProviderDraft)

  useEffect(() => {
    if (!draft.id) {
      return
    }

    const provider = customSearchProviders.find((item) => item.id === draft.id)
    if (!provider) {
      setDraft(emptySearchProviderDraft)
      setEditorOpen(false)
    }
  }, [customSearchProviders, draft.id])

  const saveDraft = () => {
    const name = draft.name.trim()
    const templateUrl = draft.templateUrl.trim()
    const duplicateName = customSearchProviders.some(
      (provider) => provider.id !== draft.id && provider.name.trim().toLowerCase() === name.toLowerCase(),
    )

    if (!name) {
      showToast(t('settings.search.validation.name'))
      return
    }

    if (duplicateName) {
      showToast(t('settings.search.validation.duplicateName'))
      return
    }

    if (!isValidSearchTemplate(templateUrl)) {
      showToast(t('settings.search.validation.template'))
      return
    }

    if (draft.id) {
      settings$.updateCustomSearchProvider(draft.id, name, templateUrl)
    } else {
      settings$.addCustomSearchProvider(name, templateUrl)
    }

    setDraft(emptySearchProviderDraft)
    setEditorOpen(false)
  }

  return (
    <View className="pb-4">
      <View>
        <NouText className={subheaderCls}>{t('settings.search.builtin')}</NouText>
        <View className={surfaceCls}>
          {searchSettingsProviderIds.map((providerId, index) => {
            const provider = getResolvedSearchProvider(providerId, customSearchProviders)
            if (!provider) {
              return null
            }

            const enabled = enabledSearchProviderIds.includes(providerId)
            return (
              <View key={provider.id} className={clsx(rowCls, index !== searchSettingsProviderIds.length - 1 && rowBorderCls)}>
                <View className="flex-row items-center gap-3">
                  <SearchProviderIcon provider={provider} />
                  <View className="flex-1">
                    <NouSwitch
                      label={
                        <View className="pr-3">
                          <NouText>{provider.name}</NouText>
                          {provider.id === 'url' ? (
                            <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400">{t('settings.search.urlHint')}</NouText>
                          ) : null}
                        </View>
                      }
                      value={enabled}
                      disabled={provider.id === 'url'}
                      onPress={() => settings$.toggleSearchProvider(provider.id)}
                    />
                  </View>
                </View>
              </View>
            )
          })}
        </View>
      </View>

      <View className="mt-10">
        <View className="mb-3 flex-row items-center justify-between gap-3">
          <NouText className="text-xs uppercase tracking-[0.18em] text-zinc-600 dark:text-gray-500">{t('settings.search.custom')}</NouText>
          <Pressable
            onPress={() => {
              setDraft(emptySearchProviderDraft)
              setEditorOpen(true)
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.search.addTitle')}
            className="h-8 w-8 items-center justify-center rounded-full border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 active:bg-zinc-200 dark:active:bg-zinc-800"
          >
            <MaterialIcons name="add" size={18} color={tw('#6366f1')} />
          </Pressable>
        </View>
        <View className={surfaceCls}>
          {!customSearchProviders.length ? (
            <NouText className="px-4 py-4 text-sm text-zinc-600 dark:text-gray-500">{t('settings.search.empty')}</NouText>
          ) : null}
          {customSearchProviders.map((provider, index) => {
            const enabled = enabledSearchProviderIds.includes(provider.id)
            const resolved = getResolvedSearchProvider(provider.id, customSearchProviders)

            return (
              <View
                key={provider.id}
                className={clsx('px-4 py-4', index !== customSearchProviders.length - 1 && 'border-b-2 border-zinc-100 dark:border-zinc-950')}
              >
                <View className="flex-row items-center gap-3">
                  {resolved ? <SearchProviderIcon provider={resolved} /> : null}
                  <View className="flex-1">
                    <NouText>{provider.name}</NouText>
                    <NouText className="mt-1 text-sm leading-5 text-zinc-600 dark:text-zinc-400" numberOfLines={1}>
                      {provider.templateUrl}
                    </NouText>
                  </View>
                  <NouButton size="1" variant={enabled ? 'soft' : 'outline'} onPress={() => settings$.toggleSearchProvider(provider.id)}>
                    {enabled ? t('common.on') : t('common.off')}
                  </NouButton>
                </View>
                <View className="mt-3 flex-row flex-wrap justify-end gap-2">
                  <NouButton
                    size="1"
                    variant="outline"
                    onPress={() => {
                      setDraft({
                        id: provider.id,
                        name: provider.name,
                        templateUrl: provider.templateUrl,
                      })
                      setEditorOpen(true)
                    }}
                  >
                    {t('common.edit')}
                  </NouButton>
                  <NouButton
                    size="1"
                    variant="outline"
                    onPress={() => {
                      Alert.alert(t('menus.delete'), t('settings.search.deleteConfirm'), [
                        { text: t('buttons.cancel'), style: 'cancel' },
                        {
                          text: t('menus.delete'),
                          style: 'destructive',
                          onPress: () => settings$.deleteCustomSearchProvider(provider.id),
                        },
                      ])
                    }}
                  >
                    {t('menus.delete')}
                  </NouButton>
                </View>
              </View>
            )
          })}
        </View>
      </View>

      {editorOpen ? (
        <BaseCenterModal
          onClose={() => {
            setDraft(emptySearchProviderDraft)
            setEditorOpen(false)
          }}
          containerClassName="max-h-[80vh] overflow-hidden"
        >
          <ScrollView keyboardShouldPersistTaps="handled">
            <View className="p-5">
              <NouText className="text-lg font-semibold mb-4">
                {draft.id ? t('settings.search.editTitle') : t('settings.search.addTitle')}
              </NouText>
              <View>
                <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
                  {t('settings.search.fields.name')}
                </NouText>
                <TextInput
                  className={textInputCls}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={draft.name}
                  onChangeText={(name) => setDraft((value) => ({ ...value, name }))}
                  placeholder={t('settings.search.fields.namePlaceholder')}
                  placeholderTextColor={tw('#71717a')}
                />
              </View>
              <View className="mt-4">
                <NouText className="mb-2 px-1 text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
                  {t('settings.search.fields.template')}
                </NouText>
                <TextInput
                  className={textInputCls}
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={draft.templateUrl}
                  onChangeText={(templateUrl) => setDraft((value) => ({ ...value, templateUrl }))}
                  placeholder={t('settings.search.fields.templatePlaceholder')}
                  placeholderTextColor={tw('#71717a')}
                />
                <NouText className="mt-3 text-sm leading-6 text-zinc-400">{t('settings.search.templateHint')}</NouText>
              </View>
              <View className="mt-6 flex-row justify-end gap-2">
                <NouButton
                  variant="outline"
                  size="1"
                  onPress={() => {
                    setDraft(emptySearchProviderDraft)
                    setEditorOpen(false)
                  }}
                >
                  {t('buttons.cancel')}
                </NouButton>
                <NouButton size="1" onPress={saveDraft}>
                  {draft.id ? t('buttons.save') : t('settings.search.addAction')}
                </NouButton>
              </View>
            </View>
          </ScrollView>
        </BaseCenterModal>
      ) : null}
    </View>
  )
}
