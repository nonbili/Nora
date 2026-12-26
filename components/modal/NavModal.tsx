import type { ViewInstance } from 'react-native'
import { ui$ } from '@/states/ui'
import { useValue } from '@legendapp/state/react'
import { BaseModal } from './BaseModal'
import { ServiceIcon, services } from '../service/Services'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TouchableHighlight,
  TextInput,
  Keyboard,
  Modal,
  useColorScheme,
  useWindowDimensions,
} from 'react-native'
import { clsx, isIos, isWeb, nIf } from '@/lib/utils'
import { getHomeUrl } from '@/lib/page'
import { isServiceEnabled, settings$ } from '@/states/settings'
import { tabs$ } from '@/states/tabs'
import { bookmarks$ } from '@/states/bookmarks'
import { unreadKeys, watch$ } from '@/states/watch'
import { feedTabUrl } from '@/lib/feed-tab'
import { DEFAULT_TIMELINE_EMOJI } from '@/lib/watch'
import { t } from 'i18next'
import { useEffect, useRef, useState } from 'react'
import { MaterialIcons } from '@/components/icons'
import { NouMenu } from '../menu/NouMenu'
import { getEnabledSearchProviders, getResolvedSearchProvider, resolveSearchUrl, resolveUrlInput } from '@/lib/search'
import { SearchProviderIcon } from '../service/SearchProviderIcon'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ProfileSelectorChips } from '../profile/ProfileSelectorChips'
import { colors } from '@/lib/colors'
import { AUTO_PROFILE_ID, isSiteProfileId } from '@/lib/site-profile'
import { BaseCenterModal } from './BaseCenterModal'
import { presetBookmarkGroups, presetBookmarks } from '@/lib/preset-bookmarks'
import { useTwColor } from '@/lib/theme'

const cls =
  'w-full flex-row items-center gap-2 rounded-full py-2 px-3 overflow-hidden border border-zinc-200 bg-white/90 dark:border-zinc-800 dark:bg-zinc-900/90'
const inputCls = 'flex-1 pl-3 pr-1 py-3 text-zinc-900 dark:text-white'
type Anchor = { x: number; y: number; width: number; height: number }

interface NavModalContentProps {
  index?: number
  onOpenUrl?: (url: string, profileId: string) => void
  onSelectProfile?: (profileId: string) => void
  profileId?: string
}

export const NavModalContent: React.FC<NavModalContentProps> = ({
  index = 0,
  onOpenUrl,
  onSelectProfile,
  profileId,
}) => {
  const tw = useTwColor()
  const disabledServicesArr = useValue(settings$.disabledServicesArr)
  const enabledServicesArr = useValue(settings$.enabledServicesArr)
  const profiles = useValue(settings$.profiles)
  const bookmarks = useValue(bookmarks$.bookmarks)
  // The whole feed, then the timelines pinned here, each with its unread count.
  const feedLinks = useValue(() =>
    !settings$.feedEnabled.get()
      ? []
      : [
          ...(watch$.feedPinned.get() ? [{ id: undefined, name: t('feed.label'), emoji: watch$.feedEmoji.get() || undefined }] : []),
          ...watch$.timelines.get().filter((timeline) => timeline.pinned),
        ].map(({ id, name, emoji }) => ({ id, name, emoji: emoji || DEFAULT_TIMELINE_EMOJI, unread: unreadKeys(id).size })),
  )
  const oneHandModeSetting = useValue(settings$.oneHandMode)
  const oneHandMode = !isWeb && oneHandModeSetting
  const enabledSearchProviderIds = useValue(settings$.enabledSearchProviderIds)
  const customSearchProviders = useValue(settings$.customSearchProviders)
  const selectedSearchProviderId = useValue(settings$.selectedSearchProviderId)
  const currentTab = useValue(tabs$.tabs[index])
  const [input, setInput] = useState('')
  const [providerPickerOpen, setProviderPickerOpen] = useState(false)
  const [presetPickerOpen, setPresetPickerOpen] = useState(false)
  const [selectedPresetGroupId, setSelectedPresetGroupId] = useState(presetBookmarkGroups[0].id)
  const [providerAnchor, setProviderAnchor] = useState<Anchor | null>(null)
  const awaitingCreatedProfileRef = useRef(false)
  const createdProfileId = useValue(ui$.createdProfileId)
  const providerTriggerRef = useRef<ViewInstance>(null)
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions()
  // One name to a row, as half the width holds only a few large letters.
  const largeText = fontScale >= 1.25
  const tileCls = largeText ? 'w-full max-w-md' : 'w-40'
  const presetColumns = largeText ? 1 : 2
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const insets = useSafeAreaInsets()
  const oneProfilePerSite = useValue(settings$.oneProfilePerSite)
  const selectedProfile =
    profileId ||
    (oneProfilePerSite &&
      (currentTab?.profileMode === 'auto' ||
        isSiteProfileId(currentTab?.profile) ||
        (!currentTab?.profileMode && (!currentTab?.profile || currentTab.profile === 'default')))
      ? AUTO_PROFILE_ID
      : currentTab?.profile || 'default')
  const enabledSearchProviders = getEnabledSearchProviders(enabledSearchProviderIds, customSearchProviders)
  const selectedSearchProvider =
    getResolvedSearchProvider(selectedSearchProviderId, customSearchProviders) || enabledSearchProviders[0]
  const isUrlMode = selectedSearchProvider?.kind === 'url'
  const providerLabel = t('newTab.search.provider', { name: selectedSearchProvider?.name ?? '', interpolation: { escapeValue: false } })
  const bookmarkIndexByUrl = new Map(bookmarks.map((bookmark, index) => [bookmark.url, index]))
  const visiblePresetBookmarks = presetBookmarks.filter((bookmark) => bookmark.groupId === selectedPresetGroupId)

  const openProviderPicker = () => {
    providerTriggerRef.current?.measureInWindow((x, y, width, height) => {
      setProviderAnchor({ x, y, width, height })
      setProviderPickerOpen(true)
    })
  }

  const onPress = (url: string) => {
    if (onOpenUrl) {
      onOpenUrl(url, selectedProfile)
    } else {
      tabs$.updateTabUrl(url, index)
    }
    ui$.assign({ navModalOpen: false })
  }

  const selectProfile = (profileId: string) => {
    if (onSelectProfile) {
      onSelectProfile(profileId)
    } else {
      const tabId = tabs$.tabs[index]?.id.peek()
      if (tabId) {
        tabs$.setTabProfile(tabId, profileId)
      }
    }
    if (profileId !== AUTO_PROFILE_ID) {
      ui$.lastSelectedProfileId.set(profileId)
    }
  }

  const addProfile = () => {
    awaitingCreatedProfileRef.current = true
    ui$.assign({ profileModalOpen: true, editingProfileId: null })
  }

  useEffect(() => {
    if (!createdProfileId || !awaitingCreatedProfileRef.current) {
      return
    }
    awaitingCreatedProfileRef.current = false
    ui$.createdProfileId.set(null)
    selectProfile(createdProfileId)
  }, [createdProfileId])

  const submitInput = () => {
    const value = input.trim()
    if (!value || !selectedSearchProvider) {
      return
    }

    const nextUrl =
      isUrlMode
        ? resolveUrlInput(value)
        : resolveSearchUrl(selectedSearchProvider.id, value, customSearchProviders)

    if (!nextUrl) {
      return
    }

    Keyboard.dismiss()
    onPress(nextUrl)
    setInput('')
  }

  const togglePresetBookmark = (preset: (typeof presetBookmarks)[number]) => {
    if (!preset.url) {
      return
    }

    const existingIndex = bookmarkIndexByUrl.get(preset.url)
    if (existingIndex != null) {
      bookmarks$.deleteBookmark(existingIndex)
      return
    }

    bookmarks$.addBookmark({
      url: preset.url,
      title: preset.title,
      icon: preset.icon,
    })
  }

  return (
    <View className="h-full bg-zinc-100 pt-8 dark:bg-zinc-950 lg:bg-white lg:dark:bg-zinc-900">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerClassName="gap-4 px-4 flex-grow justify-center"
        style={{ flexGrow: 0, flexShrink: 0 }}
      >
        <ProfileSelectorChips
          profiles={profiles}
          selectedProfileId={selectedProfile}
          onSelectProfile={selectProfile}
          showAuto={oneProfilePerSite}
          containerClassName="flex-row gap-4"
          onAddProfile={addProfile}
        />
      </ScrollView>
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName={clsx('px-4 pb-16 flex-grow', oneHandMode ? 'justify-end pt-[40vh]' : 'justify-center')}
      >
        <View className="mb-8 mt-6 w-full max-w-2xl self-center px-4">
          <View className="flex-row items-center overflow-hidden rounded-[24px] border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900">
            {isIos ? (
              <View ref={providerTriggerRef} collapsable={false}>
                <Pressable
                  onPress={openProviderPicker}
                  accessibilityRole="button"
                  accessibilityLabel={providerLabel}
                  className="h-[52px] w-[48px] items-center justify-center border-r border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900"
                >
                  {selectedSearchProvider ? <SearchProviderIcon provider={selectedSearchProvider} size={22} /> : null}
                </Pressable>
              </View>
            ) : (
              <NouMenu
                triggerLabel={providerLabel}
                trigger={
                  <View className="h-[52px] w-[48px] items-center justify-center border-r border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900">
                    {selectedSearchProvider ? <SearchProviderIcon provider={selectedSearchProvider} size={22} /> : null}
                  </View>
                }
                items={enabledSearchProviders.map((provider) => ({
                  label: provider.name,
                  handler: () => settings$.setSelectedSearchProvider(provider.id),
                  icon: <SearchProviderIcon provider={provider} />,
                }))}
              />
            )}
            <TextInput
              className={inputCls}
              value={input}
              onChangeText={setInput}
              onSubmitEditing={submitInput}
              returnKeyType={isUrlMode ? 'go' : 'search'}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder={t(isUrlMode ? 'newTab.search.urlPlaceholder' : 'newTab.search.searchPlaceholder')}
              placeholderTextColor={isDark ? tw('#71717a') : tw('#52525b')}
            />
            <Pressable
              onPress={submitInput}
              accessibilityRole="button"
              accessibilityLabel={t(isUrlMode ? 'buttons.openUrl' : 'newTab.search.searchPlaceholder')}
              className="h-[52px] w-[52px] items-center justify-center border-l border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 active:bg-zinc-200 dark:active:bg-zinc-800"
            >
              <MaterialIcons
                name={isUrlMode ? 'arrow-forward' : 'search'}
                color={isDark ? tw(colors.icon) : tw(colors.iconLightStrong)}
                size={18}
              />
            </Pressable>
          </View>
        </View>
        <View className={clsx('mt-6 lg:mt-10 flex-row flex-wrap justify-center gap-x-6', largeText ? 'gap-y-4' : 'gap-y-7')}>
          {feedLinks.map((link) => (
            <TouchableHighlight
              key={link.id || 'feed'}
              className={tileCls}
              onPress={() => onPress(feedTabUrl(link.id))}
              accessibilityRole="button"
              accessibilityLabel={[link.name, link.unread].filter(Boolean).join(', ')}
              underlayColor={isDark ? tw('#1f2937') : tw('#e0f2fe')}
            >
              <View className={cls}>
                {/* As tall as the service icons, so the tiles in a row match. */}
                <View className="h-[26px] w-6 items-center justify-center">
                  <Text style={{ fontSize: 20, lineHeight: 24 }}>{link.emoji}</Text>
                </View>
                <Text className="flex-1 text-sm text-zinc-900 dark:text-zinc-100" numberOfLines={1}>
                  {link.name}
                </Text>
                {link.unread ? (
                  <Text className="text-xs font-medium text-indigo-600 dark:text-indigo-300">{link.unread}</Text>
                ) : null}
              </View>
            </TouchableHighlight>
          ))}
          {Object.entries(services).map(([value, [label, icon]]) =>
            nIf(
              isServiceEnabled({ disabledServicesArr, enabledServicesArr }, value),
              <TouchableHighlight
                key={value}
                className={tileCls}
                onPress={() => onPress(getHomeUrl(value))}
                accessibilityRole="button"
                accessibilityLabel={label}
                underlayColor={isDark ? tw('#1f2937') : tw('#e0f2fe')}
              >
                <View className={cls}>
                  {icon()}
                  <Text className="flex-1 text-sm text-zinc-900 dark:text-zinc-100" numberOfLines={1}>
                    {label}
                  </Text>
                </View>
              </TouchableHighlight>,
            ),
          )}
          {bookmarks.map((bookmark, index) => (
            <TouchableHighlight
              key={index}
              className={tileCls}
              onPress={() => onPress(bookmark.url)}
              accessibilityRole="button"
              accessibilityLabel={bookmark.title}
              underlayColor={isDark ? tw('#1f2937') : tw('#e0f2fe')}
            >
              <View className={cls}>
                <ServiceIcon url={bookmark.url} icon={bookmark.icon} />
                <Text className="flex-1 text-sm text-zinc-900 dark:text-zinc-100" numberOfLines={1}>
                  {bookmark.title}
                </Text>
              </View>
            </TouchableHighlight>
          ))}
        </View>
        <View className="mt-8 items-end px-4">
          <Pressable
            onPress={() => setPresetPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={t('newTab.presets.open')}
            className="h-10 w-10 items-center justify-center rounded-full border border-zinc-200 bg-white/90 active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900/90 dark:active:bg-zinc-800"
          >
            <MaterialIcons name="edit" size={18} color={isDark ? tw(colors.icon) : tw(colors.iconLightStrong)} />
          </Pressable>
        </View>
      </ScrollView>
      {presetPickerOpen ? (
        <BaseCenterModal onClose={() => setPresetPickerOpen(false)} containerClassName="max-h-[80vh]">
          <View className="gap-4 p-5">
            <View className="flex-row items-center justify-between gap-4">
              <Text className="flex-1 text-lg font-semibold text-zinc-900 dark:text-white">
                {t('newTab.presets.title')}
              </Text>
              <Pressable
                onPress={() => setPresetPickerOpen(false)}
                accessibilityRole="button"
                accessibilityLabel={t('buttons.cancel')}
                className="h-9 w-9 items-center justify-center rounded-full bg-zinc-200 active:bg-zinc-300 dark:bg-zinc-800 dark:active:bg-zinc-700"
              >
                <MaterialIcons name="close" size={18} color={isDark ? tw(colors.icon) : tw(colors.iconLightStrong)} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {presetBookmarkGroups.map((group) => {
                const selected = group.id === selectedPresetGroupId
                return (
                  <Pressable
                    key={group.id}
                    onPress={() => setSelectedPresetGroupId(group.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    className={clsx(
                      'h-7 items-center justify-center rounded-full border px-3',
                      selected
                        ? 'border-indigo-500 bg-indigo-50 dark:border-indigo-400 dark:bg-indigo-950/40'
                        : 'border-zinc-200 bg-white active:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:active:bg-zinc-800',
                    )}
                  >
                    <Text
                      numberOfLines={1}
                      className={clsx(
                        'text-sm font-medium',
                        selected ? 'text-indigo-700 dark:text-indigo-200' : 'text-zinc-700 dark:text-zinc-300',
                      )}
                    >
                      {group.title}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>
            <ScrollView className="mt-6 h-[300px]" contentContainerClassName="gap-3 pb-1">
              {Array.from({ length: Math.ceil(visiblePresetBookmarks.length / presetColumns) }, (_, rowIndex) => (
                <View key={rowIndex} className="flex-row gap-3">
                  {visiblePresetBookmarks.slice(rowIndex * presetColumns, (rowIndex + 1) * presetColumns).map((preset) => {
                    const added = bookmarkIndexByUrl.has(preset.url)
                    return (
                      <Pressable
                        key={preset.id}
                        onPress={() => togglePresetBookmark(preset)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: added }}
                        className={clsx(
                          'min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-full border border-zinc-200 bg-white/90 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/90',
                          added
                            ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-800 dark:bg-indigo-950/40'
                            : 'active:bg-zinc-100 dark:active:bg-zinc-800',
                        )}
                      >
                        <ServiceIcon url={preset.url} icon={preset.icon} />
                        <Text className="flex-1 text-sm text-zinc-900 dark:text-zinc-100" numberOfLines={1}>
                          {preset.title}
                        </Text>
                        <MaterialIcons
                          name={added ? 'check' : 'add'}
                          size={16}
                          color={added ? '#22c55e' : isDark ? tw(colors.icon) : tw(colors.iconLightStrong)}
                        />
                      </Pressable>
                    )
                  })}
                  {visiblePresetBookmarks.length % presetColumns === 1 &&
                    rowIndex === Math.floor(visiblePresetBookmarks.length / presetColumns) ? (
                    <View className="min-w-0 flex-1 flex-row items-center gap-2 overflow-hidden rounded-full border border-transparent px-3 py-2 opacity-0" />
                  ) : null}
                </View>
              ))}
            </ScrollView>
          </View>
        </BaseCenterModal>
      ) : null}
      {isIos && providerPickerOpen && providerAnchor ? (
        <Modal transparent visible onRequestClose={() => setProviderPickerOpen(false)}>
          <View className="flex-1" pointerEvents="box-none">
            <Pressable className="absolute inset-0" onPress={() => setProviderPickerOpen(false)} />
            <View
              className="absolute overflow-hidden rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900"
              style={{
                top: Math.min(
                  providerAnchor.y + providerAnchor.height + 6,
                  screenHeight - insets.bottom - Math.min(enabledSearchProviders.length * 56 + 16, 320) - 8,
                ),
                left: Math.min(Math.max(providerAnchor.x - 8, 8), Math.max(8, screenWidth - 240 - 8)),
                width: 240,
                maxHeight: 320,
              }}
            >
              <ScrollView showsVerticalScrollIndicator={false}>
                {enabledSearchProviders.map((provider, idx) => (
                  <Pressable
                    key={provider.id}
                    onPress={() => {
                      settings$.setSelectedSearchProvider(provider.id)
                      setProviderPickerOpen(false)
                    }}
                    className={clsx(
                      'flex-row items-center gap-3 px-4 py-3 active:bg-zinc-200 dark:active:bg-zinc-800',
                      idx !== enabledSearchProviders.length - 1 && 'border-b border-zinc-300 dark:border-zinc-800',
                    )}
                  >
                    <SearchProviderIcon provider={provider} size={20} />
                    <Text className="flex-1 text-sm text-zinc-900 dark:text-white">{provider.name}</Text>
                    {selectedSearchProvider?.id === provider.id ? (
                      <MaterialIcons name="check" size={18} color={tw('#f1f5f9')} />
                    ) : null}
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  )
}

export const NavModal = () => {
  const navModalOpen = useValue(ui$.navModalOpen)

  if (!navModalOpen) {
    return null
  }

  return (
    <BaseModal onClose={() => ui$.navModalOpen.set(false)}>
      <NavModalContent />
    </BaseModal>
  )
}
