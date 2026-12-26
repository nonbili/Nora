import { MaterialIcons } from '@/components/icons'
import { useColorScheme } from 'react-native'
import { t } from 'i18next'
import { colors } from '@/lib/colors'
import { type ContextItem } from '@/components/menu/NouContextMenu'
import { type Tab, tabs$ } from '@/states/tabs'
import { closeAllTabs } from '@/lib/close-all-tabs'
import { createDesktopTabGroupFromTab, tabGroups$ } from '@/states/tab-groups'
import { ui$ } from '@/states/ui'
import { addBookmark } from '@/lib/bookmark'
import { share } from '@/lib/share'
import { getTabWebview, pauseWebview, reloadWebview, scrollWebviewToTop } from '@/lib/webview'
import { isWeb } from '@/lib/utils'
import { clearHostData } from '@/lib/profile-data'
import { confirmDestructiveAction } from '@/lib/confirm'
import { showToast } from '@/lib/toast'
import { canPinTabToHomeScreen, pinTabToHomeScreen } from '@/lib/home-shortcut'
import { useValue } from '@legendapp/state/react'
import { blocklist$ } from '@/states/blocklist'
import { isAnonymousProfile } from '@/lib/anonymous'
import { getAnonymousRules } from '@/content/anonymous-rules'
import { settings$ } from '@/states/settings'
import { applyBlocklistExclusions, isBlocklistExcludedHost, supportsRuntimeBlocklist, toBlocklistSiteKey } from '@/lib/blocklist'
import { MenuToggleBadge } from '@/components/menu/MenuToggleBadge'
import { useTwColor } from '@/lib/theme'
import { watch$ } from '@/states/watch'
import { getWatchTarget, watchKey, watchSourceLabel } from '@/lib/watch'
import { toggleWatched } from '@/lib/watch-feed'
import { isFeedTabUrl } from '@/lib/feed-tab'
import { openFindInPage } from '@/lib/find-in-page'

export interface TabContextMenuOptions {
  runWebviewAction: (action: (webview: any) => void) => void
  canDuplicate?: boolean
}

export const useTabContextMenuItems = (tab: Tab, options: TabContextMenuOptions) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const menuIconColor = colorScheme === 'light' ? tw(colors.iconLightStrong) : tw(colors.icon)
  const blocklistEnabled = useValue(blocklist$.enabled)
  const excludedHosts = useValue(blocklist$.excludedHosts)
  const anonymousMode = useValue(settings$.anonymousMode)
  const anonymousDisabledHosts = useValue(settings$.anonymousDisabledHosts)
  const feedEnabled = useValue(settings$.feedEnabled)
  const watchedProfiles = useValue(watch$.profiles)

  let host = ''
  if (tab.url) {
    try {
      host = new URL(tab.url).hostname
    } catch {}
  }

  const blockingSite = toBlocklistSiteKey(host)
  const blockingOnThisSite = !isBlocklistExcludedHost(host, excludedHosts || [])
  const showAnonymousToggle =
    anonymousMode && isAnonymousProfile(tab.profile) && !!blockingSite && getAnonymousRules(host).length > 0
  const anonymousOnThisSite = !isBlocklistExcludedHost(host, anonymousDisabledHosts || [])
  const toggleSiteBlocking = () => {
    blocklist$.setHostExcluded(blockingSite, blockingOnThisSite)
    // Capture this tab's view before the async filter update, even if focus changes.
    const target = getTabWebview(tab.id)
    void applyBlocklistExclusions()
      .then(() => reloadWebview(target, tab.url))
      .catch(() => {})
  }

  const clearSiteData = () => {
    if (!host) {
      return
    }
    confirmDestructiveAction(
      t('menus.clearSiteData'),
      t('menus.clearSiteDataConfirm', { host }),
      t('menus.clearSiteData'),
      () => {
        void clearHostData(host, tab.profile || 'default')
          .then(() => {
            showToast(t('toast.siteDataCleared'))
            options.runWebviewAction((webview) => reloadWebview(webview))
          })
          .catch(() => showToast(t('toast.siteDataClearFailed')))
      },
    )
  }

  const togglePause = () => {
    const index = tabs$.tabs.get().findIndex((currentTab) => currentTab.id === tab.id)
    const nextPaused = !tab.isPaused
    if (index !== -1) {
      tabs$.setTabPaused(nextPaused, index)
    }

    // On desktop, flipping isPaused unmounts the webview (a real discard that frees
    // CPU/memory and is reloaded on resume). On native we can't discard cleanly, so
    // fall back to stopping the load and pausing any playing media.
    if (nextPaused && !isWeb) {
      const tabWebview = getTabWebview(tab.id)
      if (tabWebview) {
        pauseWebview(tabWebview)
      } else {
        options.runWebviewAction(pauseWebview)
      }
    }
  }

  // On the phone and tablet the header offers this; the desktop has no menu of the page there.
  const watchTarget = isWeb && feedEnabled ? getWatchTarget(tab.url) : null
  const watchingThisProfile = !!watchTarget && watchedProfiles.some((profile) => profile.key === watchKey(watchTarget))

  const items: ContextItem[] = [
    {
      label: t('menus.reload'),
      icon: <MaterialIcons name="refresh" size={16} color={menuIconColor} />,
      handler: () => options.runWebviewAction((webview) => reloadWebview(webview)),
    },
    {
      label: tab.isPaused ? t('menus.resume') : t('menus.pause'),
      icon: (
        <MaterialIcons name={tab.isPaused ? 'play-arrow' : 'pause'} size={16} color={menuIconColor} />
      ),
      handler: togglePause,
    },
    {
      label: t('buttons.openUrl'),
      icon: <MaterialIcons name="language" size={16} color={menuIconColor} />,
      handler: () => {
        ui$.assign({ urlModalOpen: true, urlModalMode: 'editTab', urlModalTargetTabId: tab.id })
      },
    },
    {
      label: t('menus.scroll'),
      icon: <MaterialIcons name="vertical-align-top" size={16} color={menuIconColor} />,
      handler: () =>
        options.runWebviewAction((webview) => {
          void scrollWebviewToTop(webview)
        }),
    },
    ...(tab.url && !tab.isPaused && !isFeedTabUrl(tab.url)
      ? [{
          label: t('menus.findInPage'),
          systemImage: 'text.magnifyingglass',
          icon: <MaterialIcons name="find-in-page" size={16} color={menuIconColor} />,
          handler: () => openFindInPage(tab.id),
        }]
      : []),
    ...(supportsRuntimeBlocklist() && blocklistEnabled && blockingSite
      ? [{
          label: t('menus.blockAds'),
          metaLabel: blockingOnThisSite ? t('common.on') : t('common.off'),
          systemImage: 'shield',
          icon: <MaterialIcons name="shield" size={16} color={menuIconColor} />,
          meta: <MenuToggleBadge on={blockingOnThisSite} />,
          handler: toggleSiteBlocking,
        }]
      : []),
    ...(showAnonymousToggle
      ? [{
          label: t('menus.hideSignInPrompts'),
          metaLabel: anonymousOnThisSite ? t('common.on') : t('common.off'),
          systemImage: 'eye.slash',
          icon: <MaterialIcons name="visibility-off" size={16} color={menuIconColor} />,
          meta: <MenuToggleBadge on={anonymousOnThisSite} />,
          handler: () => settings$.setAnonymousHostDisabled(blockingSite, anonymousOnThisSite),
        }]
      : []),
    ...(watchTarget
      ? [{
          label: t('menus.watch', { handle: watchTarget.handle, source: watchSourceLabel(watchTarget), interpolation: { escapeValue: false } }),
          metaLabel: watchingThisProfile ? t('common.on') : t('common.off'),
          icon: <MaterialIcons name="rss-feed" size={16} color={menuIconColor} />,
          meta: <MenuToggleBadge on={watchingThisProfile} />,
          handler: () => toggleWatched(watchTarget),
        }]
      : []),
    { kind: 'separator' },
    {
      label: t('views.desktop.newGroupFromTab'),
      icon: <MaterialIcons name="create-new-folder" size={16} color={menuIconColor} />,
      handler: () => {
        const groupId = createDesktopTabGroupFromTab(tab.id)
        if (groupId) {
          tabGroups$.setActiveGroup(groupId)
        }
        tabs$.setActiveTabById(tab.id, 'system')
      },
    },
    {
      label: t('menus.openInProfile'),
      icon: <MaterialIcons name="account-circle" size={16} color={menuIconColor} />,
      handler: () => {
        if (tab.url) {
          ui$.profileLinkUrl.set(tab.url)
        }
      },
    },
    {
      label: t('menus.reopenInProfile'),
      icon: <MaterialIcons name="switch-account" size={16} color={menuIconColor} />,
      handler: () => ui$.profileTabId.set(tab.id),
    },
    ...(options.canDuplicate !== false
      ? [
          {
            label: t('menus.duplicate'),
            icon: <MaterialIcons name="content-copy" size={16} color={menuIconColor} />,
            handler: () => tabs$.duplicateTab(tab.id),
          },
        ]
      : []),
    { kind: 'separator' },
    {
      label: t('menus.addBookmark'),
      icon: <MaterialIcons name="bookmark-add" size={16} color={menuIconColor} />,
      handler: () => addBookmark(tab),
    },
    {
      label: t('menus.share'),
      icon: <MaterialIcons name="share" size={16} color={menuIconColor} />,
      handler: () => share(tab.url || ''),
    },
    ...(canPinTabToHomeScreen(tab)
      ? [
          {
            label: t('menus.addToHomeScreen'),
            icon: <MaterialIcons name="add-to-home-screen" size={16} color={menuIconColor} />,
            handler: () => {
              void pinTabToHomeScreen(tab)
            },
          },
        ]
      : []),
    ...(host
      ? [
          {
            label: t('menus.clearSiteData'),
            icon: <MaterialIcons name="delete-sweep" size={16} color={menuIconColor} />,
            handler: clearSiteData,
          },
        ]
      : []),
    { kind: 'separator' },
    {
      label: t('menus.close'),
      icon: <MaterialIcons name="close" size={16} color="#f87171" />,
      color: 'red',
      handler: () => {
        const index = tabs$.tabs.get().findIndex((t) => t.id === tab.id)
        if (index !== -1) {
          tabs$.closeTab(index)
        }
      },
    },
    {
      label: t('buttons.closeAll'),
      icon: <MaterialIcons name="tab-unselected" size={16} color={menuIconColor} />,
      handler: closeAllTabs,
    },
  ]

  return items
}
