import { useState } from 'react'
import { Pressable, ScrollView, TextInput, View, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useValue } from '@legendapp/state/react'
import { BottomSheet, RNHostView } from '@expo/ui'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from 'i18next'
import { BaseCenterModal } from './BaseCenterModal'
import { NouButton } from '../button/NouButton'
import { EmojiButton, EmojiPicker } from '../EmojiPicker'
import { NouText } from '../NouText'
import { NouSwitch } from '../switch/NouSwitch'
import { ChoicePicker, formatInterval, getLoggedOutSites } from '../feed/FeedView'
import { ui$ } from '@/states/ui'
import { watch$, type ImginnMode, type NitterMode } from '@/states/watch'
import { settings$ } from '@/states/settings'
import { enableTimelineNotifications } from '@/lib/watch-feed'
import { showToast } from '@/lib/toast'
import {
  DEFAULT_TIMELINE_EMOJI,
  POSTS_PER_SOURCE_OPTIONS,
  WATCH_ACCOUNT_SITES,
  WATCH_INTERVAL_OPTIONS,
  normalizeNitterInstance,
  watchSiteLabels,
} from '@/lib/watch'
import { addKeyword } from '@/lib/watch/keywords'
import { isAnonymousProfile } from '@/lib/anonymous'
import { clearWatchMedia, watchMedia$ } from '@/lib/watch-media'
import { confirmDestructiveAction } from '@/lib/confirm'
import { useTwColor } from '@/lib/theme'
import { androidHitSlop, clsx, iosTouchTarget, isWeb } from '@/lib/utils'

const MEDIA_LIMIT_OPTIONS_MB = [250, 500, 1024, 2048, 5120]

const IMGINN_MODES: ImginnMode[] = ['off', 'fallback', 'first']

const imginnModeLabels = {
  off: 'feed.imginnModeOff',
  fallback: 'feed.imginnModeFallback',
  first: 'feed.imginnModeFirst',
} as const

const NITTER_MODES: NitterMode[] = ['off', 'fallback', 'first']

const nitterModeLabels = {
  off: 'feed.nitterModeOff',
  fallback: 'feed.nitterModeFallback',
  first: 'feed.nitterModeFirst',
} as const

/** A list of texts, each with a button to remove it, and a field to add one. */
const TextListEditor: React.FC<{
  items: string[]
  format?: (item: string) => string
  // Whether it was added: what was typed stays to be corrected otherwise.
  onAdd: (text: string) => boolean
  onRemove: (item: string) => void
  placeholder: string
  addLabel: string
  removeLabel: (item: string) => string
  keyboardType?: 'url'
  iconColor: string
}> = ({ items, format, onAdd, onRemove, placeholder, addLabel, removeLabel, keyboardType, iconColor }) => {
  const tw = useTwColor()
  const [draft, setDraft] = useState('')

  const add = (text: string) => {
    if (text.trim() && onAdd(text)) setDraft('')
  }

  return (
    <View className="mt-2 gap-1">
      {items.map((item) => (
        <View key={item} className="flex-row items-center">
          <NouText className="flex-1 text-sm" numberOfLines={1}>
            {format ? format(item) : item}
          </NouText>
          <Pressable
            onPress={() => onRemove(item)}
            accessibilityRole="button"
            accessibilityLabel={removeLabel(item)}
            hitSlop={androidHitSlop}
            style={iosTouchTarget}
            className="h-9 w-9 items-center justify-center"
          >
            <MaterialIcons name="close" size={18} color={iconColor} />
          </Pressable>
        </View>
      ))}
      <View className="flex-row items-center gap-2">
        <TextInput
          className="flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-white"
          value={draft}
          onChangeText={setDraft}
          // What was typed last may not be in the draft yet.
          onSubmitEditing={(e) => add(e.nativeEvent.text)}
          placeholder={placeholder}
          placeholderTextColor={tw('#9ca3af')}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={keyboardType}
          returnKeyType="done"
        />
        <NouButton size="1" variant="outline" disabled={!draft.trim()} onPress={() => add(draft)}>
          {addLabel}
        </NouButton>
      </View>
    </View>
  )
}

/** The Nitter instances to read X from, tried in this order. */
const NitterInstances: React.FC<{ iconColor: string }> = ({ iconColor }) => {
  const instances = useValue(watch$.nitterInstances)
  return (
    <TextListEditor
      items={instances}
      format={(instance) => instance.replace(/^https:\/\//, '')}
      onAdd={(text) => {
        const instance = normalizeNitterInstance(text)
        if (!instance) {
          showToast(t('feed.nitterInstanceInvalid'))
          return false
        }
        if (!instances.includes(instance)) watch$.nitterInstances.set([...instances, instance])
        return true
      }}
      onRemove={(instance) => watch$.nitterInstances.set(instances.filter((current) => current !== instance))}
      placeholder={t('feed.nitterInstancePlaceholder')}
      addLabel={t('feed.nitterInstanceAdd')}
      removeLabel={(instance) => t('feed.nitterInstanceRemove', { instance })}
      keyboardType="url"
      iconColor={iconColor}
    />
  )
}

const MutedKeywords: React.FC<{ iconColor: string }> = ({ iconColor }) => {
  const keywords = useValue(watch$.mutedKeywords)
  return (
    <TextListEditor
      items={keywords}
      onAdd={(text) => {
        watch$.mutedKeywords.set(addKeyword(keywords, text))
        return true
      }}
      onRemove={(keyword) => watch$.mutedKeywords.set(keywords.filter((current) => current !== keyword))}
      placeholder={t('feed.mutedKeywordPlaceholder')}
      addLabel={t('feed.mutedKeywordAdd')}
      removeLabel={(keyword) => t('feed.mutedKeywordRemove', { keyword, interpolation: { escapeValue: false } })}
      iconColor={iconColor}
    />
  )
}

const formatMegabytes = (mb: number) => (mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)

const Divider = () => <View className="h-px bg-zinc-200 dark:bg-zinc-800" />

const Hint: React.FC<{ children: string }> = ({ children }) => (
  <NouText className="mt-1 text-sm leading-5 text-zinc-500 dark:text-zinc-400">{children}</NouText>
)

/** How often the feed is checked and how many of its posts and how much of its media are kept, for every source. */
export const FeedSettingsModal = () => {
  const tw = useTwColor()
  const isDark = useColorScheme() === 'dark'
  const open = !!useValue(ui$.feedSettingsModal)
  const insets = useSafeAreaInsets()
  const defaultInterval = useValue(watch$.checkIntervalMinutes)
  const mediaWifiOnly = useValue(watch$.mediaWifiOnly)
  const mediaLimitMB = useValue(watch$.mediaLimitMB)
  const postsPerSource = useValue(watch$.postsPerSource)
  const useAccounts = useValue(watch$.useAccounts)
  const imginnMode = useValue(watch$.imginnMode)
  const instagramIncludeReels = useValue(watch$.instagramIncludeReels)
  const nitterMode = useValue(watch$.nitterMode)
  const feedPinned = useValue(watch$.feedPinned)
  const feedEmoji = useValue(watch$.feedEmoji)
  const feedNotify = useValue(watch$.feedNotify)
  const [pickingEmoji, setPickingEmoji] = useState(false)
  const accountProfiles = useValue(watch$.accountProfiles)
  // Told here too, where it is set right, as the feed's own hint can be closed.
  const loggedOutSites = useValue(() => getLoggedOutSites(watch$.profiles.get(), watch$.useAccounts.get()))
  const profiles = useValue(() =>
    settings$.profiles.get().filter((profile) => profile && !isAnonymousProfile(profile.id)),
  )
  const mediaUsedBytes = useValue(() =>
    Object.values(watchMedia$.files.get()).reduce((sum, kept) => sum + (kept?.bytes || 0), 0),
  )

  const onClose = () => ui$.feedSettingsModal.set(null)

  // A phone's sheet stays there while it slides away; the desktop's dialog goes at once.
  if (!open && isWeb) {
    return null
  }

  const iconColor = isDark ? tw('#f8fafc') : tw('#334155')

  // Turned on only once the system allows it to notify.
  const toggleFeedNotify = async () => {
    if (feedNotify) watch$.feedNotify.set(false)
    else if (!(await enableTimelineNotifications())) showToast(t('feed.notificationPermissionDenied'))
  }

  const clearMedia = () => {
    confirmDestructiveAction(t('feed.mediaClear'), t('feed.mediaClearConfirm'), t('feed.mediaClear'), clearWatchMedia)
  }

  const emojiRow = (
    <View className="flex-row items-center justify-between gap-3 py-3">
      <NouText className="flex-1">{t('feed.emoji')}</NouText>
      <EmojiButton value={feedEmoji} placeholder={DEFAULT_TIMELINE_EMOJI} open={pickingEmoji} onPress={() => setPickingEmoji((value) => !value)} />
    </View>
  )

  const list = (
    <ScrollView
      style={{ flexShrink: 1, ...(isWeb ? { marginHorizontal: -16 } : {}) }}
      contentContainerClassName={isWeb ? 'px-4' : undefined}
    >
      <View className="rounded-xl bg-white px-4 dark:bg-zinc-900">
        <NouSwitch
          className="py-3"
          label={t('feed.showOnNewTab')}
          value={feedPinned}
          onPress={() => watch$.feedPinned.set(!feedPinned)}
        />
        <Divider />
        {emojiRow}
        <Divider />
        <View className="py-3">
          <NouSwitch label={t('feed.notifyTimeline')} value={feedNotify} onPress={() => void toggleFeedNotify()} />
          <Hint>{t('feed.notifyFeedHint')}</Hint>
        </View>
        <Divider />
        <View className="py-3">
          <ChoicePicker
            label={t('feed.checkEvery')}
            value={formatInterval(defaultInterval)}
            options={WATCH_INTERVAL_OPTIONS.map((minutes) => ({ label: formatInterval(minutes), choice: minutes }))}
            onSelect={(minutes) => watch$.checkIntervalMinutes.set(minutes)}
            iconColor={iconColor}
          />
          <Hint>{t('feed.intervalHint')}</Hint>
        </View>
        <Divider />
        <View className="py-3">
          <ChoicePicker
            label={t('feed.postsPerSource')}
            value={String(postsPerSource)}
            options={POSTS_PER_SOURCE_OPTIONS.map((count) => ({ label: String(count), choice: count }))}
            onSelect={(count) => watch$.postsPerSource.set(count)}
            iconColor={iconColor}
          />
          <Hint>{t('feed.postsPerSourceHint')}</Hint>
        </View>
        <Divider />
        <View className="py-3">
          <NouSwitch
            label={t('feed.useAccounts')}
            value={useAccounts}
            onPress={() => watch$.useAccounts.set(!useAccounts)}
          />
          <Hint>
            {t('feed.useAccountsHint', {
              sites: WATCH_ACCOUNT_SITES.map((site) => watchSiteLabels[site]).join(', '),
            })}
          </Hint>
          {loggedOutSites.length ? (
            <NouText className="mt-2 text-sm leading-5 text-amber-700 dark:text-amber-400">
              {t('feed.loggedOutSites', { sites: loggedOutSites.map((site) => watchSiteLabels[site]).join(', ') })}
            </NouText>
          ) : null}
        </View>
        {useAccounts && profiles.length > 1
          ? WATCH_ACCOUNT_SITES.map((site) => {
              // The menu gives back a number: the place of the profile in the list, or none for any.
              const chosen = profiles.find((profile) => profile.id === accountProfiles[site])
              return (
                <View key={site} className="pb-3">
                  <ChoicePicker
                    label={t('feed.accountFrom', { site: watchSiteLabels[site] })}
                    value={chosen?.name ?? t('feed.accountAnyProfile')}
                    options={[
                      { label: t('feed.accountAnyProfile'), choice: undefined as string | undefined },
                      ...profiles.map((profile) => ({ label: profile.name, choice: profile.id })),
                    ]}
                    onSelect={(id) => watch$.accountProfiles[site].set(id)}
                    iconColor={iconColor}
                  />
                </View>
              )
            })
          : null}
        <Divider />
        <NouSwitch
          className="py-3"
          label={t('feed.instagramIncludeReels')}
          value={instagramIncludeReels}
          onPress={() => watch$.instagramIncludeReels.set(!instagramIncludeReels)}
        />
        <Divider />
        <View className="py-3">
          <NouText className="font-medium">{t('feed.mutedKeywords')}</NouText>
          <Hint>{t('feed.mutedKeywordsHint')}</Hint>
          <MutedKeywords iconColor={iconColor} />
        </View>
        <Divider />
        <View className="py-3">
          <ChoicePicker
            label={t('feed.imginnMode')}
            value={t(imginnModeLabels[imginnMode])}
            options={IMGINN_MODES.map((mode) => ({ label: t(imginnModeLabels[mode]), choice: mode }))}
            onSelect={(mode) => watch$.imginnMode.set(mode)}
            iconColor={iconColor}
          />
          <Hint>{t('feed.imginnModeHint')}</Hint>
        </View>
        <Divider />
        <View className="py-3">
          <ChoicePicker
            label={t('feed.nitterMode')}
            value={t(nitterModeLabels[nitterMode])}
            options={NITTER_MODES.map((mode) => ({ label: t(nitterModeLabels[mode]), choice: mode }))}
            onSelect={(mode) => watch$.nitterMode.set(mode)}
            iconColor={iconColor}
          />
          <Hint>{t('feed.nitterModeHint')}</Hint>
          {nitterMode !== 'off' ? <NitterInstances iconColor={iconColor} /> : null}
        </View>
        <Divider />
        <NouSwitch
          className="py-3"
          label={t('feed.mediaWifiOnly')}
          value={mediaWifiOnly}
          onPress={() => watch$.mediaWifiOnly.set(!mediaWifiOnly)}
        />
        <Divider />
        <View className="py-3">
          <ChoicePicker
            label={t('feed.mediaLimit')}
            value={formatMegabytes(mediaLimitMB)}
            options={MEDIA_LIMIT_OPTIONS_MB.map((mb) => ({ label: formatMegabytes(mb), choice: mb }))}
            onSelect={(mb) => watch$.mediaLimitMB.set(mb)}
            iconColor={iconColor}
          />
          <Hint>
            {t('feed.mediaUsage', {
              used: formatMegabytes(mediaUsedBytes / 1024 / 1024),
              limit: formatMegabytes(mediaLimitMB),
            })}
          </Hint>
        </View>
        <Divider />
        <Pressable onPress={clearMedia} disabled={!mediaUsedBytes} accessibilityRole="button">
          <View className="py-4">
            <NouText
              className={clsx(
                'font-medium',
                mediaUsedBytes ? 'text-red-600 dark:text-red-400' : 'text-zinc-400 dark:text-zinc-600',
              )}
            >
              {t('feed.mediaClear')}
            </NouText>
          </View>
        </Pressable>
      </View>
    </ScrollView>
  )

  // The picker scrolls its own list, so it takes the place of the settings while it is open.
  const body = pickingEmoji ? (
    <View style={{ flexShrink: 1 }} className="rounded-xl bg-white px-4 dark:bg-zinc-900">
      {emojiRow}
      <EmojiPicker
        value={feedEmoji}
        onSelect={(selected) => {
          watch$.feedEmoji.set(selected)
          setPickingEmoji(false)
        }}
      />
    </View>
  ) : (
    list
  )

  if (!isWeb) {
    return (
      <BottomSheet
        isPresented={open}
        onDismiss={onClose}
        // Full only: with a half one too, closing it from full height took two drags.
        snapPoints={['full']}
        // Material's own handle has a wide margin above and below: a tighter one is drawn instead.
        showDragIndicator={false}
        // The sheet's own inset would not narrow the views inside it: they are padded themselves.
        contentPadding={0}
        containerColor={isDark ? tw('#030712') : tw('#f4f4f5')}
      >
        {/* Hosted, so that touches reach the views inside: a native switch works without, a Pressable not.
            It fills the sheet, whose full height bounds the list: on a short screen the list scrolls. */}
        <RNHostView>
          <View className="flex-1 px-4" style={{ paddingBottom: insets.bottom + 16 }}>
            <View
              style={{ width: 32, height: 4, borderRadius: 2, marginTop: 16, marginBottom: 16, alignSelf: 'center', backgroundColor: isDark ? tw('#52525b') : tw('#a1a1aa') }}
            />
            <NouText className="mb-3 text-lg font-bold">{t('feed.settings')}</NouText>
            {body}
          </View>
        </RNHostView>
      </BottomSheet>
    )
  }

  return (
    <BaseCenterModal onClose={onClose}>
      {/* On a short screen, the settings scroll between the title and Close. */}
      <View className="w-full p-4" style={{ flexShrink: 1 }}>
        <NouText className="mb-4 text-lg font-bold">{t('feed.settings')}</NouText>
        {body}
        <View className="mt-6 flex-row justify-end">
          <NouButton size="1" onPress={onClose}>
            {t('menus.close')}
          </NouButton>
        </View>
      </View>
    </BaseCenterModal>
  )
}
