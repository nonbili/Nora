import { FeedOverlayLifecycle } from '../feed/FeedOverlayLifecycle'
import { FeedOverlays } from '../feed/FeedOverlays'
import { View } from 'react-native'
import { SourcesScreen } from './SourcesScreen'
import { useValue } from '@legendapp/state/react'
import { useEffect, useState } from 'react'
import { settings$ } from '@/states/settings'
import { MainPageContent } from './MainPageContent'
import { NavModal } from '../modal/NavModal'
import { CookieModal } from '../modal/CookieModal'
import { SettingsModal } from '../modal/SettingsModal'
import { isAndroid, isIos, isWeb, nIf } from '@/lib/utils'
import { TabModal } from '../modal/TabModal'
import { BookmarkModal } from '../modal/BookmarkModal'
import { DownloadVideoModal } from '../modal/DownloadVideoModal'
import { UrlModal } from '../modal/UrlModal'
import { ToolsModal } from '../modal/ToolsModal'
import { ProfileEditModal } from '../modal/ProfileEditModal'
import { ProfileLinkModal } from '../modal/ProfileLinkModal'
import { RenameViewModal } from '../modal/RenameViewModal'
import { RenameGroupModal } from '../modal/RenameGroupModal'
import { ZoomModal } from '../modal/ZoomModal'
import { WatchWebViewHost } from '../watch/WatchWebViewHost'
import { ActionToast } from '../ActionToast'
import { ContentJsContext } from '@/lib/hooks/useContentJs'
import { useLocales } from 'expo-localization'
import i18n from 'i18next'
import NoraViewModule from '@/modules/nora-view'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '@/lib/query/client'
import { listenIosTransactions, reconcileIosTransactions } from '@/lib/ios-billing'
import { auth$ } from '@/states/auth'
import { resolveI18nLanguageFromExpoLocale } from '@/lib/i18n'
import { TranslationCard } from '@/components/translation/TranslationCard'
import { ui$ } from '@/states/ui'

export const MainPage: React.FC<{ contentJs: string }> = ({ contentJs }) => {
  const locales = useLocales()
  const selectedLanguage = useValue(settings$.language)
  const [, setLanguageRevision] = useState(0)
  const userId = useValue(auth$.userId)
  const settingsModalOpen = useValue(ui$.settingsModalOpen)
  const settingsDialogs = (
    <>
      <CookieModal />
      <UrlModal />
      <ProfileEditModal />
    </>
  )

  useEffect(() => listenIosTransactions(), [])

  // Deliver purchases a failed sync or a killed app left unfinished.
  useEffect(() => {
    if (userId) {
      void reconcileIosTransactions()
    }
  }, [userId])

  useEffect(() => {
    let active = true

    const applyLanguage = async () => {
    const systemLanguage = resolveI18nLanguageFromExpoLocale(locales[0]) || 'en'
    const language = selectedLanguage || systemLanguage
      if (i18n.language !== language) {
        await i18n.changeLanguage(language)
      }
      if (!active) {
        return
      }
      if (!isWeb) {
        const strings = {
          ...i18n.t('native', { lng: 'en', returnObjects: true }),
          ...i18n.t('native', { returnObjects: true }),
        }
        NoraViewModule.setLocaleStrings(strings)
      }
      setLanguageRevision((v) => v + 1)
    }

    void applyLanguage()

    return () => {
      active = false
    }
  }, [locales, selectedLanguage])

  return (
    <ContentJsContext.Provider value={contentJs}>
      <QueryClientProvider client={queryClient}>
        {/* Settings covers the whole screen on Android, so a screen reader must not reach what is behind it. */}
        <View
          className="relative h-full min-h-0 flex-1"
          importantForAccessibility={isAndroid && settingsModalOpen ? 'no-hide-descendants' : 'auto'}
        >
          <MainPageContent contentJs={contentJs} />
          <SourcesScreen />
        </View>
        <NavModal />
        {nIf(!isWeb, <SettingsModal>{isIos ? settingsDialogs : null}</SettingsModal>)}
        <BookmarkModal />
        {(!isIos || !settingsModalOpen) ? settingsDialogs : null}
        <ToolsModal />
        <ProfileLinkModal />
        <RenameGroupModal />
        <RenameViewModal />
        <ZoomModal />
        <FeedOverlayLifecycle dismissOnBlur={!isWeb} />
        <FeedOverlays />
        <WatchWebViewHost />
        {nIf(!isWeb, <ActionToast />)}
        {nIf(!isWeb, <TranslationCard />)}
        {nIf(
          !isWeb,
          <>
            <DownloadVideoModal contentJs={contentJs} />
            <TabModal />
          </>,
        )}
      </QueryClientProvider>
    </ContentJsContext.Provider>
  )
}
