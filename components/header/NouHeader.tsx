import { ActivityIndicator, Dimensions, I18nManager, View, Text, TouchableOpacity, LayoutChangeEvent, useColorScheme } from 'react-native'
import { MaterialIcons, MaterialCommunityIcons } from '@/components/icons'
import React, { useCallback, useEffect, useRef } from 'react'
import { useValue, useObserve } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import { openFeedTab, removeTrackingParams } from '@/lib/page'
import { feedTabActions, isFeedTabUrl } from '@/lib/feed-tab'
import { settings$, resolveZoom } from '@/states/settings'
import { colors } from '@/lib/colors'
import { SettingsModal } from '../modal/SettingsModal'
import { NouMenu, type Item } from '../menu/NouMenu'
import { MenuToggleBadge } from '../menu/MenuToggleBadge'
import { isWeb, isIos, isAndroid, nIf, clsx } from '@/lib/utils'
import { getOrderedTabIds, tabs$ } from '@/states/tabs'
import { MaterialButton, MaterialCommunityButton } from '../button/IconButtons'
import { NouButton } from '../button/NouButton'
import { NouText } from '../NouText'
import NoraViewModule from '@/modules/nora-view'
import { share } from '@/lib/share'
import { canPinTabToHomeScreen, pinTabToHomeScreen } from '@/lib/home-shortcut'
import { isDirectlyDownloadable } from '@/content/download'
import { openVideoDownload } from '@/lib/download-video'
import { t } from 'i18next'
import { bookmarks$ } from '@/states/bookmarks'
import { showToast } from '@/lib/toast'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { executeWebviewJavaScriptQuietly, getTabWebview, reloadWebview, scrollWebviewToTop } from '@/lib/webview'
import { openTabForActiveDesktopView } from '@/lib/desktop-view-actions'
import { DesktopTabsSidebar } from '../view/DesktopTabsSidebar'
import { ServiceIcon } from '../service/Services'
import { Tooltip } from '../tooltip/Tooltip'
import { userStyles$ } from '@/states/user-styles'
import { blocklist$ } from '@/states/blocklist'
import { isAnonymousProfile, wantsAnonymousDesktopSite } from '@/lib/anonymous'
import { getAnonymousRules } from '@/content/anonymous-rules'
import { applyBlocklistExclusions, isBlocklistExcludedHost, supportsRuntimeBlocklist, toBlocklistSiteKey } from '@/lib/blocklist'
import {
  buildUserScriptExecutionSource,
  matchesAnyExcludeGlob,
  matchesAnyHostGlob,
  type CustomUserScript,
} from '@/lib/user-styles'
import { useHeaderAnimation } from './header-animation'
import { useDesktopLayout } from '@/lib/hooks/useDesktopLayout'
import { useWindowControlsInsets } from '@/lib/hooks/useWindowControlsInsets'
import { useToolbarBesideWindowControls } from '@/lib/hooks/useToolbarBesideWindowControls'
import { useTwColor } from '@/lib/theme'
import { watch$ } from '@/states/watch'
import { getWatchTarget, watchKey, watchSourceLabel } from '@/lib/watch'
import { toggleWatched } from '@/lib/watch-feed'
import { openFindInPage } from '@/lib/find-in-page'
import { desktopSiteUrl } from '@/lib/desktop-site'
import { visibleHeaderMenuActions, type HeaderMenuActionId } from '@/lib/settings/header-menu'

type HeaderMenuItem = Item & { id: HeaderMenuActionId }

// The sidebar layout is a `lg:` breakpoint on web, where the window can be narrow at
// any time. On native the same decision is made in JS, so the classes are duplicated
// unprefixed instead -- Tailwind only generates what it can see in the source.
const rc = (web: string, native: string) => (isWeb ? web : native)

const headerButtonStyle = { width: isAndroid ? 48 : 52, height: isAndroid ? 48 : 44 } as const
const headerIconSize = 26

function switchTab(direction: number) {
  const tabs = tabs$.tabs.get()
  const ids = getOrderedTabIds(tabs, tabs$.orders.get())
  if (!ids.length) return
  const activeId = tabs[tabs$.activeTabIndex.get()]?.id
  const index = ids.indexOf(activeId)
  tabs$.setActiveTabById(ids[(index + direction + ids.length) % ids.length], 'user')
}

function prevTab() {
  switchTab(-1)
}

function nextTab() {
  switchTab(1)
}

export const NouHeader: React.FC<{}> = ({}) => {
  const tw = useTwColor()
  const headerShown = useValue(ui$.headerShown)
  const headerHeight = useValue(ui$.headerHeight)
  const urlModalOpen = useValue(ui$.urlModalOpen)
  const downloadVideoModalUrl = useValue(ui$.downloadVideoModalUrl)
  const tabModalOpen = useValue(ui$.tabModalOpen)
  const toolsModalOpen = useValue(ui$.toolsModalOpen)
  const settingsModalOpen = useValue(ui$.settingsModalOpen)

  const autoHideHeader = useValue(settings$.autoHideHeader)
  const doubleTapToToggleHeader = useValue(settings$.doubleTapToToggleHeader)
  const hideToolbarWhenScrolled = useValue(settings$.hideToolbarWhenScrolled)
  const headerPosition = useValue(settings$.headerPosition)
  const windowControls = useWindowControlsInsets()
  const toolbarBesideControls = useToolbarBesideWindowControls()
  const showNewTabButtonInHeader = useValue(settings$.showNewTabButtonInHeader)
  const showBackButtonInHeader = useValue(settings$.showBackButtonInHeader)
  const showForwardButtonInHeader = useValue(settings$.showForwardButtonInHeader)
  const showReloadButtonInHeader = useValue(settings$.showReloadButtonInHeader)
  const showScrollButtonInHeader = useValue(settings$.showScrollButtonInHeader)
  const hiddenHeaderMenuActions = useValue(settings$.hiddenHeaderMenuActions)
  const sidebarCollapsedValue = useValue(settings$.sidebarCollapsed)
  const desktopLayout = useDesktopLayout()
  const nativeDesktop = desktopLayout && !isWeb
  const sidebarCollapsed = desktopLayout && sidebarCollapsedValue

  const colorScheme = useColorScheme()
  const isDark = colorScheme === 'dark'
  const headerControlColor = isDark ? tw(colors.icon) : tw(colors.iconLightStrong)

  const tabsCount = useValue(() => tabs$.tabs.length)
  const activeTabIndex = useValue(tabs$.activeTabIndex)
  const recentlyClosedTabs = useValue(tabs$.recentlyClosedTabs)
  const currentTab = useValue(tabs$.currentTab)
  const customScripts = useValue(userStyles$.customScripts).filter((script): script is CustomUserScript => Boolean(script))
  const webview = useValue(ui$.webview)
  let hostname = '',
    host = '',
    pathname = '',
    canDownload = false

  const defaultZoom = useValue(settings$.defaultZoom)
  const siteZoom = useValue(settings$.siteZoom)
  const blocklistEnabled = useValue(blocklist$.enabled)
  const blocklistExcludedHosts = useValue(blocklist$.excludedHosts)
  const anonymousMode = useValue(settings$.anonymousMode)
  const anonymousDisabledHosts = useValue(settings$.anonymousDisabledHosts)
  const watchedProfiles = useValue(watch$.profiles)
  const feedUnreadCount = useValue(watch$.unreadCount)
  const feedEnabled = useValue(settings$.feedEnabled)

  if (currentTab?.url) {
    try {
      const url = new URL(currentTab.url)
      hostname = url.hostname
      host = url.host
      pathname = url.pathname
      canDownload = isDirectlyDownloadable(currentTab.url)
    } catch (e) {}
  }

  const blockingSite = toBlocklistSiteKey(hostname)
  const showBlocklistToggle = supportsRuntimeBlocklist() && blocklistEnabled && !!blockingSite
  const blockingOnThisSite = !isBlocklistExcludedHost(hostname, blocklistExcludedHosts || [])

  // Only offered where it can do something: the mode is on, this tab is in the
  // Anonymous profile, and the site has rules to switch off.
  const showAnonymousToggle =
    anonymousMode && isAnonymousProfile(currentTab?.profile) && !!blockingSite && getAnonymousRules(hostname).length > 0
  const anonymousOnThisSite = !isBlocklistExcludedHost(hostname, anonymousDisabledHosts || [])

  const isFacebookMessenger = hostname.endsWith('.facebook.com') && (pathname === '/messages' || pathname.startsWith('/messages/'))
  const isFacebookMarketplace = hostname.endsWith('.facebook.com') && (pathname === '/marketplace' || pathname.startsWith('/marketplace/'))
  // Instagram is always its desktop site in the Anonymous profile, whatever the switch says.
  const anonymousDesktopSite = showAnonymousToggle && anonymousOnThisSite && wantsAnonymousDesktopSite(hostname)
  const hideDesktopSiteToggle = isFacebookMessenger || isFacebookMarketplace || hostname.endsWith('.tiktok.com') || anonymousDesktopSite || isFeedTabUrl(currentTab?.url)

  const onLayout = (event: LayoutChangeEvent) => {
    // In the desktop layout the header is a full height sidebar, and its height means
    // nothing to the scroll-away toolbar logic that reads this.
    if (nativeDesktop) {
      return
    }
    const { height } = event.nativeEvent.layout
    if (Math.abs(ui$.headerHeight.get() - height) < 1) {
      return
    }
    ui$.headerHeight.set(height)
  }

  // Resolve when the handler runs, not when the header renders. On a tab switch the
  // header re-renders for the new activeTabIndex *before* NoraTab's effect assigns
  // ui$.webview, so a render-time value is one tab behind for that commit. The per-tab
  // registry is keyed by tab id and is already correct at that point.
  const activeWebview = () => getTabWebview(tabs$.currentTab()?.id || '') || webview

  // The feed tab has no webview: it refreshes and scrolls its own list.
  const isFeedTab = isFeedTabUrl(currentTab?.url)
  const feedActions = () => feedTabActions.get(tabs$.currentTab()?.id || '')

  const scrollToTop = () => {
    if (isFeedTab) {
      feedActions()?.scrollToTop()
      return
    }
    void scrollWebviewToTop(activeWebview())
  }
  const reloadPage = () => {
    if (isFeedTab) {
      feedActions()?.refresh()
      return
    }
    reloadWebview(activeWebview(), currentTab?.url)
  }
  const goForward = () => {
    const target = activeWebview()
    if (typeof target?.goForward === 'function') {
      target.goForward()
      return
    }
    void executeWebviewJavaScriptQuietly(target, 'history.forward()')
  }

  const addBookmark = () => {
    if (currentTab?.url) {
      bookmarks$.addBookmark({
        url: currentTab.url,
        title: currentTab.title || '',
        icon: currentTab.icon || '',
      })
      showToast(t('toast.pinned'))
    }
  }

  const toggleSiteBlocking = () => {
    blocklist$.setHostExcluded(blockingSite, blockingOnThisSite)
    // The page has already loaded whatever it loaded; only a reload can undo it,
    // and it has to wait until the new exception has reached the request filter.
    // Hold on to the tab this was for: the user can switch tabs while an
    // Electron round trip is in flight.
    const target = activeWebview()
    const targetUrl = currentTab?.url
    void applyBlocklistExclusions()
      .then(() => reloadWebview(target, targetUrl))
      // A failed update leaves the filter as it was, so there is nothing a
      // reload would show; the next change retries it.
      .catch(() => {})
  }

  const editTabUrl = () => {
    ui$.assign({
      urlModalOpen: true,
      urlModalMode: 'editTab',
      urlModalTargetTabId: currentTab?.id || null,
    })
  }
  const handleBack = () => {
    tabs$.handleBackPress()
  }

  const { Root, style: animatedHeaderStyle } = useHeaderAnimation({
    autoHideHeader,
    doubleTapToToggleHeader: isAndroid && doubleTapToToggleHeader,
    headerHeight,
    headerPosition,
    headerShown,
    hideToolbarWhenScrolled,
  })

  const hideableHeader = autoHideHeader || hideToolbarWhenScrolled || (isAndroid && doubleTapToToggleHeader)
  // On native the hide animation belongs to the absolute overlay below, not to the header
  // itself: the overlay keeps its frame over the top of the page while the header slides
  // out from under it, and the gesture root swallows every touch that lands in that frame
  // regardless of pointerEvents. Move the whole overlay instead so nothing is left behind.
  const HeaderRoot = isWeb ? Root : View

  const toggleSidebar = () => settings$.sidebarCollapsed.set(!settings$.sidebarCollapsed.get())
  const pinnedScripts = customScripts
    .filter((script) => script.enabled && script.pinToHeader && script.js.trim())
    .filter((script) => hostname && matchesAnyHostGlob(hostname, script.hostGlobs))
    .filter((script) => !matchesAnyExcludeGlob(currentTab?.url || '', script.excludeGlobs))
    .map((script) => ({ ...script, js: script.js.trim() }))

  const runPinnedScript = (script: (typeof pinnedScripts)[number]) => {
    void executeWebviewJavaScriptQuietly(activeWebview(), buildUserScriptExecutionSource(script))
  }

  const blocklistMenuItems: HeaderMenuItem[] = showBlocklistToggle
    ? [
        {
          id: 'blockAds',
          label: t('menus.blockAds'),
          icon: <MaterialCommunityIcons name="shield-outline" size={18} color={headerControlColor} />,
          systemImage: 'shield',
          checked: blockingOnThisSite,
          metaLabel: blockingOnThisSite ? t('common.on') : t('common.off'),
          meta: <MenuToggleBadge on={blockingOnThisSite} />,
          handler: toggleSiteBlocking,
        },
      ]
    : []

  const anonymousMenuItems: HeaderMenuItem[] = showAnonymousToggle
    ? [
        {
          id: 'hideSignInPrompts',
          label: t('menus.hideSignInPrompts'),
          icon: <MaterialIcons name="visibility-off" size={18} color={headerControlColor} />,
          systemImage: 'eye.slash',
          checked: anonymousOnThisSite,
          metaLabel: anonymousOnThisSite ? t('common.on') : t('common.off'),
          meta: <MenuToggleBadge on={anonymousOnThisSite} />,
          // Applied to the open page as it is; Instagram is loaded again, as its site changes with it.
          handler: () => settings$.setAnonymousHostDisabled(blockingSite, anonymousOnThisSite),
        },
      ]
    : []

  const watchTarget = isWeb || !feedEnabled ? null : getWatchTarget(currentTab?.url)
  const watchingThisProfile = !!watchTarget && watchedProfiles.some((profile) => profile.key === watchKey(watchTarget))
  const watchMenuItems: HeaderMenuItem[] = watchTarget
    ? [
        {
          id: 'watch',
          label: t('menus.watch', { handle: watchTarget.handle, source: watchSourceLabel(watchTarget), interpolation: { escapeValue: false } }),
          icon: <MaterialIcons name="rss-feed" size={18} color={headerControlColor} />,
          systemImage: 'dot.radiowaves.left.and.right',
          checked: watchingThisProfile,
          metaLabel: watchingThisProfile ? t('common.on') : t('common.off'),
          meta: <MenuToggleBadge on={watchingThisProfile} />,
          handler: () => toggleWatched(watchTarget),
        },
      ]
    : []

  // Beside the iPadOS window controls the toolbar row slides clear of them; in
  // other layouts the root layout starts the content below them instead. UIKit
  // reports physical edges, and React Native swaps left and right in RTL.
  const swapEdges = I18nManager.isRTL && I18nManager.getConstants().doLeftAndRightSwapInRTL
  const windowControlsPadding =
    toolbarBesideControls && (windowControls.left > 0 || windowControls.right > 0)
      ? {
          paddingLeft: 12 + (swapEdges ? windowControls.right : windowControls.left),
          paddingRight: 12 + (swapEdges ? windowControls.left : windowControls.right),
        }
      : undefined

  const ret = (
    <HeaderRoot
      pointerEvents={desktopLayout ? 'auto' : (headerShown ? 'auto' : 'none')}
      className={clsx(
        'bg-zinc-100 dark:bg-zinc-800',
        // On web the sidebar classes sit behind the `lg:` media query and win there, so the
        // row defaults stay. On native both sets are plain classes and would fight over
        // flex-direction and padding, so the sidebar replaces them outright.
        !nativeDesktop && 'flex-row items-center justify-between py-1',
        !nativeDesktop && (desktopLayout ? 'px-2' : 'px-3'),
        desktopLayout && (sidebarCollapsed
          ? rc(
              'lg:w-[56px] lg:flex-col lg:items-stretch lg:justify-start lg:gap-0 lg:bg-zinc-100 lg:px-0 lg:py-0 lg:border-r lg:border-zinc-200 dark:lg:bg-zinc-900 dark:lg:border-zinc-800',
              'w-[56px] flex-col items-stretch justify-start gap-0 bg-zinc-100 px-0 py-0 border-r border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800',
            )
          : rc(
              'lg:w-[280px] lg:flex-col lg:items-stretch lg:justify-start lg:gap-0 lg:bg-zinc-100 lg:px-0 lg:py-0 lg:border-r lg:border-zinc-200 dark:lg:bg-zinc-900 dark:lg:border-zinc-800',
              'w-[280px] flex-col items-stretch justify-start gap-0 bg-zinc-100 px-0 py-0 border-r border-zinc-200 dark:bg-zinc-900 dark:border-zinc-800',
            )),
      )}
      style={isWeb ? animatedHeaderStyle : windowControlsPadding}
      onLayout={onLayout}
    >
      {nIf(
        !desktopLayout,
        <View className={clsx('flex-row items-center', isAndroid ? 'gap-0' : 'gap-3')}>
          {nIf(showNewTabButtonInHeader, <MaterialButton name="add" size={headerIconSize} color={headerControlColor} accessibilityRole="button" accessibilityLabel={t('tabs.new')} onPress={() => tabs$.openTab('')} style={isWeb ? headerButtonStyle : { ...headerButtonStyle, height: 52 }} />)}
          {nIf(showBackButtonInHeader, <MaterialButton name="arrow-back" accessibilityLabel={t('menus.back')} size={22} color={headerControlColor} onPress={handleBack} style={headerButtonStyle} />)}
          {nIf(showForwardButtonInHeader, <MaterialButton name="arrow-forward" accessibilityLabel={t('menus.forward')} size={22} color={headerControlColor} onPress={goForward} style={headerButtonStyle} />)}
          {nIf(showReloadButtonInHeader, <MaterialButton name="refresh" accessibilityLabel={t('menus.reload')} size={22} color={headerControlColor} onPress={reloadPage} style={headerButtonStyle} />)}
          {nIf(showScrollButtonInHeader, <MaterialButton name="arrow-upward" accessibilityLabel={t('menus.scroll')} color={headerControlColor} onPress={scrollToTop} style={headerButtonStyle} />)}
        </View>,
      )}
      {nIf(
        desktopLayout && !sidebarCollapsed,
        <View className={rc('min-w-0 lg:w-full lg:flex-1 lg:min-h-0', 'min-w-0 w-full flex-1 min-h-0')}>
          <DesktopTabsSidebar />
        </View>,
      )}
      {nIf(
        sidebarCollapsed,
        <View className={rc('min-w-0 lg:w-full lg:flex-1 lg:min-h-0', 'min-w-0 w-full flex-1 min-h-0')}>
          <DesktopTabsSidebar collapsed />
        </View>,
      )}
      <View
        className={clsx(
          !nativeDesktop && 'flex-row items-center justify-end gap-1',
          desktopLayout &&
            !sidebarCollapsed &&
            rc(
              'lg:w-full lg:flex-row lg:items-center lg:justify-center lg:border-t lg:border-zinc-200 lg:bg-zinc-100 lg:p-2 dark:lg:border-zinc-800 dark:lg:bg-zinc-900',
              'w-full flex-row items-center justify-center gap-1 border-t border-zinc-200 bg-zinc-100 p-2 dark:border-zinc-800 dark:bg-zinc-900',
            ),
          desktopLayout &&
            sidebarCollapsed &&
            rc(
              'lg:w-full lg:flex-col lg:items-center lg:justify-center lg:gap-1 lg:border-t lg:border-zinc-200 lg:bg-zinc-100 lg:p-2 dark:lg:border-zinc-800 dark:lg:bg-zinc-900',
              'w-full flex-col items-center justify-center gap-1 border-t border-zinc-200 bg-zinc-100 p-2 dark:border-zinc-800 dark:bg-zinc-900',
            ),
        )}
      >
        {nIf(
          desktopLayout,
          <Tooltip title={t('buttons.toggleSidebar')}>
            <MaterialButton
              name={sidebarCollapsed ? 'chevron-right' : 'chevron-left'}
              accessibilityLabel={t('buttons.toggleSidebar')}
              color={headerControlColor}
              onPress={toggleSidebar}
            />
          </Tooltip>,
        )}
        {nIf(
          pinnedScripts.length === 1,
          (() => {
            const script = pinnedScripts[0]
            return (
              <Tooltip title={script?.name}>
                <MaterialCommunityButton name="puzzle-outline" accessibilityLabel={script?.name} color={headerControlColor} onPress={() => runPinnedScript(script)} style={headerButtonStyle} />
              </Tooltip>
            )
          })(),
        )}
        {nIf(
          pinnedScripts.length > 1,
          <Tooltip title={t('settings.userStyles.scripts.pinnedScripts')}>
            <NouMenu
              triggerLabel={t('settings.userStyles.scripts.pinnedScripts')}
              triggerColor={headerControlColor}
              triggerSize={44}
              trigger={
                <View className="px-[14px] py-[10px]">
                  <MaterialCommunityIcons name="puzzle-outline" size={24} color={headerControlColor} />
                </View>
              }
              items={pinnedScripts.map((script) => ({
                label: script.name,
                icon: <MaterialIcons name="code" size={18} color={headerControlColor} />,
                systemImage: 'chevron.left.forwardslash.chevron.right',
                handler: () => runPinnedScript(script),
              }))}
            />
          </Tooltip>,
        )}
        {nIf(
          !isIos && canDownload,
          (() => {
            const downloadButton = <MaterialButton name="download" accessibilityLabel={t('modals.downloadVideo')} color={headerControlColor} onPress={() => openVideoDownload(currentTab?.url || '')} style={headerButtonStyle} />
            return <Tooltip title={t('modals.downloadVideo')}>{downloadButton}</Tooltip>
          })(),
        )}
        {nIf(
          !desktopLayout && currentTab?.isLoading,
          <ActivityIndicator size="small" color={headerControlColor} style={{ marginRight: 4 }} />,
        )}
        {nIf(
          !desktopLayout,
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('tabs.open', { count: tabsCount })} className="flex-row items-center p-3" onPress={() => ui$.tabModalOpen.set(true)}>
            {/* The size of the icons beside it, with a line as heavy as theirs. */}
            <View
              className="h-[22px] min-w-[22px] items-center justify-center rounded-[6px] px-1"
              style={{ borderColor: headerControlColor, borderWidth: isDark ? 1.5 : 1.75 }}
            >
              <NouText className="text-xs font-semibold" style={{ color: headerControlColor }}>{tabsCount}</NouText>
            </View>
          </TouchableOpacity>,
        )}
        {nIf(
          desktopLayout && recentlyClosedTabs.length > 0,
          <Tooltip title={t('buttons.restoreTabs')}>
            <NouMenu
              triggerLabel={t('buttons.restoreTabs')}
              trigger={<MaterialButton name="restore" color={headerControlColor} />}
              items={[
                ...recentlyClosedTabs.map((tab) => ({
                  label: tab.title || tab.url || t('tabs.new'),
                  description: tab.title && tab.url && tab.title !== tab.url ? tab.url : undefined,
                  icon: <ServiceIcon url={tab.url} icon={tab.icon} />,
                  trailing: (
                    <TouchableOpacity
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={t('tabs.removeFromHistory')}
                      onPress={(e) => {
                        e?.stopPropagation?.()
                        tabs$.removeClosedTab(tab.id)
                      }}
                    >
                      <MaterialIcons name="close" size={16} color={tw(colors.iconSubtle)} />
                    </TouchableOpacity>
                  ),
                  handler: () => tabs$.reopenClosedTab(tab.id),
                })),
                { label: '', handler: () => {}, kind: 'separator' as const },
                {
                  label: t('tabs.clearRecentlyClosed'),
                  icon: <MaterialIcons name="delete-outline" size={18} color={tw(colors.iconSubtle)} />,
                  handler: () => tabs$.clearRecentlyClosedTabs(),
                },
              ]}
            />
          </Tooltip>,
        )}
        {(() => {
          const pageActions = visibleHeaderMenuActions<HeaderMenuItem>(
            [
              ...(isWeb
                ? []
                : [
                    {
                      id: 'reload' as const,
                      label: t('menus.reload'),
                      icon: <MaterialIcons name="refresh" size={18} color={headerControlColor} />,
                      systemImage: 'arrow.clockwise',
                      handler: reloadPage,
                    },
                    {
                      id: 'scrollToTop' as const,
                      label: t('menus.scroll'),
                      icon: <MaterialIcons name="vertical-align-top" size={18} color={headerControlColor} />,
                      systemImage: 'arrow.up.to.line',
                      handler: scrollToTop,
                    },
                    {
                      id: 'openUrl' as const,
                      label: t('buttons.openUrl'),
                      icon: <MaterialIcons name="language" size={18} color={headerControlColor} />,
                      systemImage: 'globe',
                      handler: editTabUrl,
                    },
                    ...(isFeedTab || !currentTab?.url
                      ? []
                      : [
                          {
                            id: 'findInPage' as const,
                            label: t('menus.findInPage'),
                            icon: <MaterialIcons name="find-in-page" size={18} color={headerControlColor} />,
                            systemImage: 'text.magnifyingglass',
                            handler: () => openFindInPage(tabs$.currentTab()?.id),
                          },
                        ]),
                    ...(hideDesktopSiteToggle
                      ? []
                      : [
                          {
                            id: 'desktopSite' as const,
                            label: t('menus.desktop'),
                            icon: <MaterialIcons name="desktop-windows" size={18} color={headerControlColor} />,
                            systemImage: 'desktopcomputer',
                            checked: !!currentTab?.desktopMode,
                            metaLabel: currentTab?.desktopMode ? t('common.on') : t('common.off'),
                            meta: (
                              <View
                                className={clsx(
                                  'rounded-full px-2 py-1',
                                  currentTab?.desktopMode
                                    ? 'bg-indigo-100 border border-indigo-300 dark:bg-indigo-500/20 dark:border-indigo-400/40'
                                    : 'bg-zinc-200 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700',
                                )}
                              >
                                <Text
                                  className={clsx(
                                    'text-[11px] font-medium',
                                    currentTab?.desktopMode ? 'text-indigo-700 dark:text-indigo-200' : 'text-zinc-600 dark:text-zinc-400',
                                  )}
                                >
                                  {currentTab?.desktopMode ? t('common.on') : t('common.off')}
                                </Text>
                              </View>
                            ),
                            handler: () => {
                              const desktopMode = !currentTab?.desktopMode
                              tabs$.tabs[activeTabIndex].desktopMode.toggle()
                              setTimeout(() => {
                                const target = activeWebview()
                                if (currentTab?.url) {
                                  const desktopUrl = desktopMode ? desktopSiteUrl(currentTab.url) : currentTab.url
                                  if (desktopUrl !== currentTab.url) {
                                    target?.loadUrl?.(desktopUrl)
                                    return
                                  }
                                  const url = new URL(currentTab.url)
                                  if (url.hostname === 'm.facebook.com' && desktopMode) {
                                    url.hostname = 'www.facebook.com'
                                    target?.loadUrl?.(url.toString())
                                    return
                                  }
                                  if (url.hostname === 'www.facebook.com' && !desktopMode) {
                                    url.hostname = 'm.facebook.com'
                                    target?.loadUrl?.(url.toString())
                                    return
                                  }
                                }
                                reloadWebview(target, currentTab?.url)
                              }, 0)
                            },
                          },
                        ]),
                    ...(!desktopLayout ? blocklistMenuItems : []),
                    ...(!desktopLayout ? anonymousMenuItems : []),
                    // Desktop has this in the tab context menu.
                    ...(desktopLayout || isFeedTab || !currentTab?.url
                      ? []
                      : [
                          {
                            id: 'reopenInProfile' as const,
                            label: t('menus.reopenInProfile'),
                            icon: <MaterialIcons name="switch-account" size={18} color={headerControlColor} />,
                            systemImage: 'person.crop.circle',
                            handler: () => ui$.profileTabId.set(currentTab.id),
                          },
                        ]),
                    ...watchMenuItems,
                    ...(isFeedTab
                      ? []
                      : [
                          {
                            id: 'zoom' as const,
                            label: t('menus.zoom') || 'Zoom',
                            icon: <MaterialIcons name="zoom-in" size={18} color={headerControlColor} />,
                            systemImage: 'plus.magnifyingglass',
                            metaLabel: `${resolveZoom(host, siteZoom, defaultZoom)}%`,
                            handler: () => ui$.zoomModalOpen.set(true),
                          },
                        ]),
                    {
                      id: 'addBookmark' as const,
                      label: t('menus.addBookmark'),
                      icon: <MaterialIcons name="bookmark-add" size={18} color={headerControlColor} />,
                      systemImage: 'bookmark',
                      handler: addBookmark,
                    },
                    ...(isFeedTab
                      ? []
                      : [
                          {
                            id: 'share' as const,
                            label: t('menus.share'),
                            icon: <MaterialIcons name="share" size={18} color={headerControlColor} />,
                            systemImage: 'square.and.arrow.up',
                            handler: () => (currentTab ? share(currentTab.url) : {}),
                          },
                        ]),
                    ...(currentTab && canPinTabToHomeScreen(currentTab)
                      ? [
                          {
                            id: 'addToHomeScreen' as const,
                            label: t('menus.addToHomeScreen'),
                            icon: <MaterialIcons name="add-to-home-screen" size={18} color={headerControlColor} />,
                            handler: () => {
                              void pinTabToHomeScreen(currentTab)
                            },
                          },
                        ]
                      : []),
                  ]),
            ],
            hiddenHeaderMenuActions,
          )
          const appActions = visibleHeaderMenuActions<HeaderMenuItem>(
            [
              ...(!feedEnabled
                ? []
                : [
                    {
                      id: 'feed' as const,
                      label: t('feed.label'),
                      icon: <MaterialIcons name="rss-feed" size={18} color={headerControlColor} />,
                      systemImage: 'list.bullet.rectangle',
                      metaLabel: feedUnreadCount ? String(feedUnreadCount) : undefined,
                      handler: () => openFeedTab(),
                    },
                  ]),
              {
                id: 'tools',
                label: t('menus.tools'),
                icon: <MaterialIcons name="build" size={18} color={headerControlColor} />,
                systemImage: 'wrench.and.screwdriver',
                handler: () => ui$.toolsModalOpen.set(true),
              },
            ],
            hiddenHeaderMenuActions,
          )
          return (
            <Tooltip title={t('menus.more')}>
              <NouMenu
                triggerLabel={t('menus.more')}
                triggerColor={headerControlColor}
                triggerSize={44}
                trigger={
                  isIos
                    ? 'ellipsis'
                    : <MaterialButton name="more-vert" accessibilityLabel={t('menus.more')} size={headerIconSize} color={headerControlColor} style={headerButtonStyle} />
                }
                items={[
                  ...pageActions,
                  ...(pageActions.length ? [{ label: '', handler: () => {}, kind: 'separator' as const }] : []),
                  ...appActions,
                  {
                    label: t('settings.label'),
                    icon: <MaterialIcons name="settings" size={18} color={headerControlColor} />,
                    systemImage: 'gearshape',
                    handler: () => ui$.settingsModalOpen.set(true),
                  },
                ]}
              />
            </Tooltip>
          )
        })()}
      </View>
    </HeaderRoot>
  )

  if (isWeb || nativeDesktop) {
    return ret
  }

  // Buttons share the toolbar with tab swipes. Activate only once the movement is
  // enough to switch tabs; an earlier activation cancels thumb presses without doing
  // anything. One pan also handles fast swipes without a competing fling recognizer.
  const panGesture = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-50, 50])
    .failOffsetY([-20, 20])
    .onEnd((e) => {
      if (e.translationX > 0) {
        prevTab()
      } else {
        nextTab()
      }
    })

  return (
    <Root
      pointerEvents="box-none"
      style={
        hideableHeader
          ? [
              { position: 'absolute', left: 0, right: 0, zIndex: 10, ...(headerPosition === 'bottom' ? { bottom: 0 } : { top: 0 }) },
              animatedHeaderStyle,
            ]
          : { minHeight: 0 }
      }
    >
      <GestureHandlerRootView pointerEvents="box-none" style={{ minHeight: 0 }}>
        <GestureDetector gesture={panGesture}>{ret}</GestureDetector>
      </GestureHandlerRootView>
    </Root>
  )
}
