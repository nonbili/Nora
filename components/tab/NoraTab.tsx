import type { ViewInstance } from 'react-native'
import { useTabContextMenuItems } from '@/lib/hooks/useTabContextMenuItems'
import { NoraView } from '@/modules/nora-view'
import { useObserveEffect, useValue } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { settings$, resolveZoom } from '@/states/settings'
import {
  ActivityIndicator,
  Appearance,
  DeviceEventEmitter,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native'
import { ObservableHint } from '@legendapp/state'
import type { WebviewTag } from 'electron'
import { clsx, isWeb, isIos, isAndroid, nIf, getHostFromUrl } from '@/lib/utils'
import { ensureDownloadNotificationPermission } from '@/lib/download-notifications'
import { Tab, tabs$ } from '@/states/tabs'
import { NouContextMenu } from '../menu/NouContextMenu'
import { NouMenu } from '../menu/NouMenu'
import type { Item, NouMenuHandle } from '../menu/NouMenu'
import { NouLongPressMenu } from '../menu/NouLongPressMenu'
import { MaterialButton } from '../button/IconButtons'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { ServiceIcon } from '../service/Services'
import { getUserAgent } from '@/lib/useragent'
import { desktopSiteUrl, wantsDesktopSite } from '@/lib/desktop-site'
import { whatsAppKeyboardGuardScript } from '@/lib/whatsapp-guard'
import { useContentJs } from '@/lib/hooks/useContentJs'
import { webRtcGuardScript$ } from '@/lib/webrtc'
import { composeDocumentStartScript, youTubeGuardScript$ } from '@/lib/youtube-guard'
import { adGuardScript$ } from '@/lib/ad-guard'
import { parseJson } from '@/content/utils'
import { NavModalContent } from '../modal/NavModal'
import { useTabAnimation } from './tab-animation'
import { t } from 'i18next'
import { showToast } from '@/lib/toast'
import { getProfileColor } from '@/lib/profile'
import { getProfileViewKey } from '@/lib/profile-view'
import { openUrlInDesktopTab } from '@/lib/desktop-view-actions'
import {
  executeWebviewJavaScript,
  executeWebviewJavaScriptQuietly,
  isViewNotFoundError,
  registerTabWebview,
  reloadWebview,
} from '@/lib/webview'
import { getUserStylesSnapshot, userStyles$ } from '@/states/user-styles'
import { buildUserScriptContextSource, buildUserScriptFunctionSource, getEnabledUserScripts } from '@/lib/user-styles'
import { DECK_VIEW_ID, savedViews$ } from '@/states/saved-views'
import { tabGroups$ } from '@/states/tab-groups'
import {
  blocklistMatcherRevision$,
  buildAdBlockingExclusionsScript,
  getCosmeticCssForHost,
  isAdBlockingDisabledForHost,
  loadCosmeticFilters,
} from '@/lib/blocklist'
import { blocklist$ } from '@/states/blocklist'
import { buildAnonymousModeScript, isAnonymousModeActive, isAnonymousProfile, wantsAnonymousDesktopSite } from '@/lib/anonymous'
import { twColor, useTwColor } from '@/lib/theme'
import { isFeedTabUrl } from '@/lib/feed-tab'
import { FeedTab } from './FeedTab'
import { FindBar } from './FindBar'
import { closeFindInPage, onFindPageChanged, setFindResult } from '@/lib/find-in-page'

const LOAD_URL_MAX_RETRIES = 5
const LOAD_URL_RETRY_DELAY = 100
const HEADER_SCROLL_COOLDOWN_MS = 250

const getRedirectTo = (str: string) => {
  try {
    const url = new URL(str)
    if (url.hostname.endsWith('.threads.com')) {
      return url.searchParams.get('u') || str
    }
  } catch {}
  return str
}

const forceHttps = (str: string) => {
  const url = getRedirectTo(str)
  if (settings$.allowHttpWebsite.get()) {
    return url
  }
  return url.replace('http://', 'https://')
}

const buildImageViewerUrl = (imageUrl: string, theme: null | 'dark' | 'light') => {
  const escapedImageUrl = imageUrl.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  const resolvedTheme =
    theme ||
    (isWeb
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : Appearance.getColorScheme()) ||
    'dark'
  const colorScheme = resolvedTheme === 'light' ? 'light' : 'dark'
  const backgroundColor = resolvedTheme === 'light' ? twColor('#f4f4f5') : twColor('#09090b')
  const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>Image</title>
    <style>
      :root { color-scheme: ${colorScheme}; }
      * { box-sizing: border-box; }
      html, body {
        margin: 0;
        width: 100%;
        min-height: 100vh;
        background: ${backgroundColor};
      }
      body {
        display: grid;
        place-items: center;
        padding: 16px;
      }
      img {
        display: block;
        max-width: 100%;
        max-height: calc(100vh - 32px);
        object-fit: contain;
      }
    </style>
  </head>
  <body>
    <img src="${escapedImageUrl}" alt="" />
  </body>
</html>`
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`
}

const isExternalAppUrl = (str: string) => {
  try {
    const scheme = new URL(str).protocol.replace(':', '').toLowerCase()
    return !['about', 'blob', 'data', 'file', 'http', 'https', 'javascript', 'nora'].includes(scheme)
  } catch {
    return false
  }
}

const applyScrollHeader = ({
  dy,
  y,
  autoHideHeader,
  hideToolbarWhenScrolled,
}: {
  dy?: number
  y?: number
  autoHideHeader: boolean
  hideToolbarWhenScrolled: boolean
}) => {
  if (hideToolbarWhenScrolled && typeof y === 'number') {
    ui$.headerShown.set(y <= 0)
    return
  }

  if (!autoHideHeader || typeof dy !== 'number') {
    return
  }

  const headerHeight = ui$.headerHeight.get()
  const headerShown = ui$.headerShown.get()
  if (Math.abs(dy) <= headerHeight / 2) {
    return
  }
  if (dy < 0 && headerShown) {
    ui$.headerShown.set(false)
  } else if (dy > 0 && !headerShown) {
    ui$.headerShown.set(true)
  }
}

const parseWebviewMeta = (value?: string | null) => {
  const parsed = parseJson(value ?? null, {})
  if (typeof parsed === 'string') {
    return parseJson(parsed, {})
  }
  return parsed
}

const getTabLabel = (tab?: Pick<Tab, 'title' | 'url'> | null) => tab?.title || tab?.url || t('tabs.new')

const buildUserScriptRunner = (host: string) => {
  const scripts = getEnabledUserScripts(host, getUserStylesSnapshot())
  if (!scripts.length) {
    return ''
  }

  const calls = scripts
    .map(
      (script) => `
        run(${JSON.stringify(script.id)}, ${JSON.stringify(script.name)}, ${buildUserScriptContextSource(script)}, ${buildUserScriptFunctionSource(script.js)});
      `,
    )
    .join('\n')

  return `
    (() => {
      window.__noraRanUserScriptIds = window.__noraRanUserScriptIds || new Set();
      const run = (id, name, context, fn) => {
        if (window.__noraRanUserScriptIds.has(id)) return;
        // An excluded page skips the script for now; a later navigation runs it.
        if (context.isExcluded()) return;
        window.__noraRanUserScriptIds.add(id);
        try {
          fn.call(window, context);
        } catch (error) {
          console.error('[Nora user script] ' + name, error);
        }
      };
      ${calls}
    })();
  `
}

export interface NoraTabProps {
  tab: Tab
  index: number
  isActive?: boolean
  desktopVariant?: 'deck' | 'saved-view' | 'single'
  /** Native only: render the desktop tab chrome and fill the slot instead of the screen. */
  desktopChrome?: boolean
  /** Hidden desktop webviews stay mounted but must not claim input or activation. */
  desktopVisible?: boolean
  /** Native desktop only: the viewport clips horizontally scrolled deck columns. */
  desktopClipRef?: React.RefObject<{
    measureInWindow: (callback: (x: number, y: number, width: number, height: number) => void) => void
  } | null>
  slotSwitcher?: ReactNode
}

/** A tab is a web page, or the feed of watched profiles. */
export const NoraTab: React.FC<NoraTabProps> = (props) =>
  isFeedTabUrl(props.tab.url) ? <FeedTab {...props} /> : <WebTab {...props} />

const WebTab: React.FC<NoraTabProps> = ({
  tab,
  index,
  isActive = false,
  desktopChrome = false,
  desktopVisible = true,
  desktopClipRef,
  desktopVariant = 'deck',
  slotSwitcher,
}) => {
  const tw = useTwColor()
  const autoHideHeader = useValue(settings$.autoHideHeader)
  const doubleTapToToggleHeader = useValue(settings$.doubleTapToToggleHeader)
  const hideToolbarWhenScrolled = useValue(settings$.hideToolbarWhenScrolled)
  const inspectable = useValue(settings$.inspectable)
  const protectWebRtcIp = useValue(settings$.protectWebRtcIp)
  const anonymousMode = useValue(settings$.anonymousMode)
  const anonymousDisabledHosts = useValue(settings$.anonymousDisabledHosts)
  const webRtcGuardScript = useValue(webRtcGuardScript$)
  const youTubeGuardScript = useValue(youTubeGuardScript$)
  const adGuardScript = useValue(adGuardScript$)
  const videoEdgeLongPressTo2x = useValue(settings$.videoEdgeLongPressTo2x)
  const videoDefaultSpeed = useValue(settings$.videoDefaultSpeed)
  const pullToRefresh = useValue(settings$.pullToRefresh)
  const translateOnDoubleTap = useValue(settings$.translateOnDoubleTap)
  const translationTargetLanguage = useValue(settings$.translationTargetLanguage)
  const xDefaultHomeTimeline = useValue(settings$.xDefaultHomeTimeline)
  const xDefaultSearchLatest = useValue(settings$.xDefaultSearchLatest)
  const theme = useValue(settings$.theme)
  const colorScheme = useColorScheme()
  const host = tab.url ? getHostFromUrl(tab.url) : ''
  const defaultZoom = useValue(settings$.defaultZoom)
  const siteZoom = useValue(settings$.siteZoom)
  const resolvedZoom = resolveZoom(host, siteZoom, defaultZoom)

  const headerHeight = useValue(ui$.headerHeight)
  const headerShown = useValue(ui$.headerShown)
  const headerPosition = useValue(settings$.headerPosition)

  const hideableHeader = autoHideHeader || hideToolbarWhenScrolled || (isAndroid && doubleTapToToggleHeader)
  const { Root: TabRoot, style: tabAnimationStyle } = useTabAnimation({
    headerHeight,
    headerShown,
    hideableHeader,
    headerPosition,
  })
  const nativeRef = useRef<any>(null)
  const webviewRef = useRef<WebviewTag | null>(null)
  const desktopMenuRef = useRef<NouMenuHandle>(null)
  const desktopHeaderRef = useRef<ViewInstance>(null)
  const nativeMenuItemsRef = useRef<Item[]>([])
  const attachedWebviewsRef = useRef<WeakSet<WebviewTag>>(new WeakSet())
  const webviewListenersRef = useRef<AbortController | null>(null)
  const scrollHeaderBlockedUntil = useRef(0)
  const scrollHeaderDeferred = useRef<{ dy?: number; y?: number } | null>(null)
  const scrollHeaderTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pageUrlRef = useRef('')
  const loadingWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [canGoBack, setCanGoBack] = useState(false)
  const contentJs = useContentJs()
  const contentJsRef = useRef(contentJs)
  const isActiveRef = useRef(isActive)
  const desktopVisibleRef = useRef(desktopVisible)
  desktopVisibleRef.current = desktopVisible
  const profileColor = getProfileColor(tab.profile)
  const viewKey = getProfileViewKey(tab)
  const viewInstanceKey = `${viewKey}:${tab.url ? 'page' : 'blank'}`
  // Deferred cold-start restore: no webview is mounted while dormant, so the tab costs
  // nothing until it is shown (or, on desktop, until the active tab has loaded).
  const isDormant = Boolean(tab.isDormant) && !tab.isPaused
  const isShown = desktopChrome ? desktopVisible : isActive

  // Not only the active tab: the others of a group are shown next to it.
  useEffect(() => {
    if (isWeb || !isDormant || !isShown) return
    const tabIndex = tabs$.tabs.peek().findIndex((current) => current?.id === tab.id)
    if (tabIndex !== -1) tabs$.tabs[tabIndex].isDormant.set(false)
  }, [isDormant, isShown, tab.id])

  useEffect(() => {
    contentJsRef.current = contentJs
  }, [contentJs])

  useEffect(() => {
    isActiveRef.current = isActive
  }, [isActive])

  // Showing or hiding the toolbar resizes the webview, and some sites (X) answer the resize
  // with scroll events of their own. Those are held back for a moment so they can't flip the
  // toolbar straight back, and the latest one is applied once the cooldown ends, so a scroll
  // that stops inside the cooldown (back at the top, say) still lands.
  const handleScroll = (data: { dy?: number; y?: number }) => {
    if (!isActiveRef.current) {
      return
    }
    const remaining = scrollHeaderBlockedUntil.current - Date.now()
    if (remaining > 0) {
      scrollHeaderDeferred.current = data
      if (!scrollHeaderTimer.current) {
        scrollHeaderTimer.current = setTimeout(() => {
          scrollHeaderTimer.current = null
          const deferred = scrollHeaderDeferred.current
          scrollHeaderDeferred.current = null
          if (deferred) {
            handleScrollRef.current(deferred)
          }
        }, remaining)
      }
      return
    }
    const shown = ui$.headerShown.get()
    applyScrollHeader({ dy: data.dy, y: data.y, autoHideHeader, hideToolbarWhenScrolled })
    if (ui$.headerShown.get() !== shown) {
      scrollHeaderBlockedUntil.current = Date.now() + HEADER_SCROLL_COOLDOWN_MS
    }
  }
  const handleScrollRef = useRef(handleScroll)
  handleScrollRef.current = handleScroll

  useEffect(
    () => () => {
      if (scrollHeaderTimer.current) {
        clearTimeout(scrollHeaderTimer.current)
      }
    },
    [],
  )

  const refreshCanGoBack = useCallback(async (target?: any) => {
    const webview = target || webviewRef.current || nativeRef.current
    if (!webview || typeof webview.canGoBack !== 'function') {
      return
    }

    let nextCanGoBack
    try {
      nextCanGoBack = await Promise.resolve(webview.canGoBack())
    } catch (err) {
      return
    }
    if (typeof nextCanGoBack !== 'boolean') {
      return
    }

    setCanGoBack(nextCanGoBack)
    if (isActiveRef.current) {
      ui$.activeCanGoBack.set(nextCanGoBack)
    }
  }, [])

  const desktopReloadRef = useRef('')
  const desktopRetryAtRef = useRef(0)

  const setPageUrl = useCallback(
    (url: string) => {
      if (!url || url === 'about:blank') {
        return
      }
      const previousUrl = pageUrlRef.current
      pageUrlRef.current = url
      const currentIndex = tabs$.tabs.get().findIndex((currentTab) => currentTab?.id === tab.id)
      const tab$ = currentIndex === -1 ? undefined : tabs$.tabs[currentIndex]
      if (tab$?.get()) {
        tab$.url.set(url)
        if (!desktopChrome && wantsDesktopSite(url)) {
          const desktopUrl = desktopSiteUrl(url)
          if (!tab$.desktopMode.peek()) {
            // A link inside the page reached a site that only serves computers: load it again as one, once the new
            // user agent is on the view. Only on arriving, so a reload after turning desktop mode off keeps it off.
            if (!wantsDesktopSite(previousUrl)) {
              desktopReloadRef.current = desktopUrl
              tab$.desktopMode.set(true)
            }
          } else if (desktopUrl !== url && Date.now() - desktopRetryAtRef.current > 10_000) {
            // On a phone page in desktop mode: the load meant for a computer went out before the new user agent reached
            // the view (Android applies it after the effect below runs), or the tab was saved there. Once more as one.
            desktopRetryAtRef.current = Date.now()
            void nativeRef.current?.loadUrl?.(desktopUrl)
          }
        }
      }
    },
    [tab.id, desktopChrome],
  )

  useEffect(() => {
    const url = desktopReloadRef.current
    if (url && tab.desktopMode) {
      desktopReloadRef.current = ''
      // Load the url, not reload the page: WhatsApp's own script may have moved it to /mobile/ by now.
      void nativeRef.current?.loadUrl?.(url)
    }
  }, [tab.desktopMode])

  const setTabLoading = useCallback(
    (loading: boolean) => {
      if (!loading && loadingWatchdogRef.current) {
        clearTimeout(loadingWatchdogRef.current)
        loadingWatchdogRef.current = null
      }
      const currentIndex = tabs$.tabs.get().findIndex((currentTab) => currentTab?.id === tab.id)
      if (currentIndex !== -1) {
        tabs$.setTabLoading(loading, currentIndex)
      }
      // The active tab is done competing for bandwidth, so let the tabs held back by the
      // deferred cold-start restore load now. A no-op once nothing is dormant.
      if (!loading && isActiveRef.current) {
        tabs$.wakeDormantTabs()
      }
    },
    [tab.id],
  )

  const anonymousActive = useCallback(
    (host: string) =>
      isAnonymousModeActive({
        enabled: anonymousMode,
        profileId: tab.profile,
        host,
        disabledHosts: anonymousDisabledHosts || [],
      }),
    [anonymousMode, anonymousDisabledHosts, tab.profile],
  )

  // The user agent follows the tab's address, which changes only once a page has loaded: a page that
  // came to or left Instagram's desktop site, or whose mode was switched, is loaded again with its own.
  const anonymousDesktop = anonymousActive(host) && wantsAnonymousDesktopSite(host)
  const anonymousDesktopRef = useRef(anonymousDesktop)
  useEffect(() => {
    if (anonymousDesktopRef.current !== anonymousDesktop) {
      anonymousDesktopRef.current = anonymousDesktop
      reloadWebview(nativeRef.current)
    }
  }, [anonymousDesktop])

  const applyContentState = useCallback(
    async (target?: WebviewTag | any | null, url?: string) => {
      const webview = target || webviewRef.current || nativeRef.current
      const currentUrl = url || pageUrlRef.current || tab.url
      const currentHost = getHostFromUrl(currentUrl)
      await loadCosmeticFilters()
      const settingsScript = `window.Nora?.setSettings?.(${JSON.stringify({
        doubleTapToToggleHeader: isAndroid && doubleTapToToggleHeader,
        videoEdgeLongPressTo2x,
        videoDefaultSpeed,
        translateOnDoubleTap: !isWeb && translateOnDoubleTap && Boolean(translationTargetLanguage),
        xDefaultHomeTimeline,
        xDefaultSearchLatest,
        cosmeticCss: getCosmeticCssForHost(currentHost),
        // Also switches off the built-in ad blocking in the content script, so the
        // per-site switch covers every kind of blocking and not just the lists.
        adBlockingEnabled: !isAdBlockingDisabledForHost(currentHost),
        // Only ever on for a tab in the Anonymous profile; see `isAnonymousModeActive`.
        anonymousMode: anonymousActive(currentHost),
      })})`
      const userStylesScript = `window.Nora?.setUserStyles?.(${JSON.stringify(getUserStylesSnapshot())})`
      void executeWebviewJavaScriptQuietly(webview, settingsScript)
      void executeWebviewJavaScriptQuietly(webview, userStylesScript)
      const userScriptRunner = buildUserScriptRunner(currentHost)
      if (userScriptRunner) {
        void executeWebviewJavaScriptQuietly(webview, userScriptRunner)
      }
    },
    [
      anonymousActive,
      doubleTapToToggleHeader,
      tab.url,
      videoEdgeLongPressTo2x,
      videoDefaultSpeed,
      translateOnDoubleTap,
      translationTargetLanguage,
      xDefaultHomeTimeline,
      xDefaultSearchLatest,
    ],
  )
  const applyContentStateRef = useRef(applyContentState)
  // What the page is told at document start. Built from the render's values, and read
  // through a ref by the desktop `dom-ready` handler, which outlives the render.
  const anonymousModeScript = buildAnonymousModeScript({
    enabled: anonymousMode,
    profileId: tab.profile,
    disabledHosts: anonymousDisabledHosts || [],
  })
  const anonymousModeScriptRef = useRef(anonymousModeScript)

  useEffect(() => {
    anonymousModeScriptRef.current = anonymousModeScript
  }, [anonymousModeScript])

  useEffect(() => {
    applyContentStateRef.current = applyContentState
  }, [applyContentState])

  useEffect(() => {
    void applyContentState()
  }, [applyContentState])

  // A URL dropped onto this tab's page navigates the tab it was dropped on, so a link
  // can be dragged from one tab of a deck or split view into another.
  const openDroppedUrl = useCallback((url: string) => openUrlInDesktopTab(tab.id, url), [tab.id])

  const noraViewRef = useCallback(
    (webview: WebviewTag | null) => {
      const prevWebview = webviewRef.current
      registerTabWebview(tab.id, webview)
      webviewRef.current = webview
      if (!webview) {
        // The webview is detaching (unmount, or profile switch remount via key change).
        // Tear down its listeners so they don't accumulate on the next mount, and drop
        // the active-webview reference if it pointed at this element — otherwise toolbar
        // and script actions would target a destroyed webview.
        webviewListenersRef.current?.abort()
        webviewListenersRef.current = null
        if (prevWebview) {
          attachedWebviewsRef.current.delete(prevWebview)
          if (ui$.webview.get() === prevWebview) {
            ui$.webview.set(undefined)
            ui$.activeCanGoBack.set(false)
          }
        }
        return
      }

      // Load the URL as soon as the webview mounts. This also covers resuming a paused
      // tab: pausing unmounts the webview, so on resume a fresh element mounts here and
      // must reload. Read the URL from the store (not the captured prop) so a resume
      // after a navigation still loads the right page, and seed pageUrlRef so the
      // tab.url effect below doesn't double-load.
      const currentUrl = tabs$.tabs.get().find((currentTab) => currentTab?.id === tab.id)?.url
      if (currentUrl && currentUrl !== pageUrlRef.current) {
        webview.src = currentUrl
        pageUrlRef.current = currentUrl
      }

      if (attachedWebviewsRef.current.has(webview)) {
        return
      }
      attachedWebviewsRef.current.add(webview)

      const controller = new AbortController()
      webviewListenersRef.current = controller
      // The Electron WebviewTag typings only expose `useCapture`, but the underlying DOM
      // addEventListener supports the options object (incl. `signal`) at runtime. Route
      // through a typed helper so aborting the controller removes every listener at once,
      // preventing them from piling up across remounts (e.g. profile switches).
      const on = <E extends Event = Event>(event: string, handler: (e: E) => void) => {
        ;(webview as HTMLElement).addEventListener(event, handler as EventListener, {
          signal: controller.signal,
        })
      }

      on('dom-ready', () => {
        if (isActiveRef.current || !ui$.webview.get()) {
          ui$.webview.set(ObservableHint.opaque(webview))
        }
        // Desktop has no document-start hook for the content script, so the
        // exceptions ride in front of it -- still before it installs anything.
        void executeWebviewJavaScript(webview, composeDocumentStartScript(buildAdBlockingExclusionsScript(), anonymousModeScriptRef.current, contentJsRef.current))
          .catch(() => {})
          .finally(() => applyContentStateRef.current(webview))
        void refreshCanGoBack(webview)
      })
      on('did-start-loading', () => {
        setTabLoading(true)
        if (loadingWatchdogRef.current) {
          clearTimeout(loadingWatchdogRef.current)
        }
        loadingWatchdogRef.current = setTimeout(() => {
          if (typeof webview.isLoading === 'function' && !webview.isLoading()) {
            setTabLoading(false)
          }
        }, 3000)
      })
      on('did-stop-loading', () => {
        setTabLoading(false)
      })
      on('did-finish-load', () => {
        setTabLoading(false)
      })
      on('did-fail-load', () => {
        setTabLoading(false)
      })
      on('did-fail-provisional-load', () => {
        setTabLoading(false)
      })
      on<Electron.DidNavigateEvent>('did-navigate', (e) => {
        onFindPageChanged(tab.id)
        setPageUrl(e.url)
        applyContentStateRef.current(webview, e.url)
        void refreshCanGoBack(webview)
      })
      on<Electron.DidNavigateInPageEvent>('did-navigate-in-page', (e) => {
        setPageUrl(e.url)
        applyContentStateRef.current(webview, e.url)
        setTabLoading(false)
        void refreshCanGoBack(webview)
      })
      on<Electron.PageFaviconUpdatedEvent>('page-favicon-updated', (e) => {
        const currentIndex = tabs$.tabs.get().findIndex((currentTab) => currentTab?.id === tab.id)
        if (currentIndex !== -1) {
          tabs$.tabs[currentIndex].assign({ title: webview.getTitle(), icon: e.favicons.at(-1) })
        }
      })
      // Guest input and content-script link drops reach the host over `sendToHost`.
      on<Electron.IpcMessageEvent>('ipc-message', (e) => {
        if (e.channel === 'activate-tab') {
          if (desktopVisibleRef.current) tabs$.setActiveTabById(tab.id, 'user')
          return
        }
        if (e.channel !== 'drop-url') {
          return
        }
        const url = (e.args?.[0] as { url?: string } | undefined)?.url
        if (url) {
          openDroppedUrl(url)
        }
      })
      on<Electron.UpdateTargetUrlEvent>('update-target-url', (e) => {
        ui$.hoverLinkUrl.set(e.url || '')
      })
      on<Electron.FoundInPageEvent>('found-in-page', (e) => {
        setFindResult(tab.id, e.result.activeMatchOrdinal ?? 0, e.result.matches ?? 0)
      })
    },
    [openDroppedUrl, refreshCanGoBack, setPageUrl, setTabLoading, tab.id],
  )

  const setActiveNativeWebview = useCallback(
    (webview: any) => {
      if (webview && nativeRef.current === webview && isActive) {
        ui$.webview.set(ObservableHint.opaque(webview))
        void refreshCanGoBack(webview)
      }
    },
    [isActive, refreshCanGoBack],
  )

  const clearActiveNativeWebview = useCallback((webview: any) => {
    if (ui$.webview.get() === webview) {
      ui$.webview.set(undefined)
    }
  }, [])

  // Must run before the load effect below, so that a remounted native view starts
  // from a cleared pageUrlRef and the load is actually re-issued. The desktop ref
  // callback already loads the URL and seeds pageUrlRef during the commit phase.
  // `isDormant` is a dependency on both effects because waking a tab mounts a fresh view
  // that has never been navigated, exactly like a remount. Clearing pageUrlRef while the
  // tab is going dormant (rather than when it wakes) keeps the desktop ref callback, which
  // runs before these effects, as the single place that issues the load there.
  useEffect(() => {
    if (!isWeb || isDormant) {
      pageUrlRef.current = ''
    }
    setCanGoBack(false)
  }, [isDormant, viewInstanceKey])

  useEffect(() => {
    if (isDormant) {
      return
    }

    const webview = webviewRef.current
    if (webview && tab.url && tab.url !== pageUrlRef.current) {
      webview.src = tab.url
      return
    }

    if (!tab.url) {
      return
    }

    // The native view is addressed by tag across the bridge, and that tag can go
    // stale between scheduling and dispatching the call (the view is remounted, or
    // the JS thread stalls long enough for the registry entry to be replaced). The
    // call then rejects with a view-not-found error and the tab stays blank forever,
    // because tab.url never changes again to re-trigger this effect. So re-resolve
    // nativeRef on every attempt and retry a stale-view rejection.
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const attempt = (retriesLeft: number) => {
      timer = null
      if (cancelled || tab.url === pageUrlRef.current) {
        return
      }

      const native = nativeRef.current
      if (!native) {
        if (retriesLeft > 0) {
          timer = setTimeout(() => attempt(retriesLeft - 1), LOAD_URL_RETRY_DELAY)
        }
        return
      }

      void Promise.resolve(native.loadUrl(tab.url)).catch((error) => {
        if (cancelled || tab.url === pageUrlRef.current) {
          return
        }
        if (isViewNotFoundError(error) && retriesLeft > 0) {
          timer = setTimeout(() => attempt(retriesLeft - 1), LOAD_URL_RETRY_DELAY)
          return
        }
        console.warn('[NoraTab] loadUrl failed', error)
      })
    }

    timer = setTimeout(() => attempt(LOAD_URL_MAX_RETRIES), 0)

    return () => {
      cancelled = true
      if (timer) {
        clearTimeout(timer)
      }
    }
    // viewInstanceKey is a dependency because a remounted native view needs the
    // load re-issued: the effect above clears pageUrlRef, but nothing else would
    // retrigger the load since tab.url is unchanged across a remount.
  }, [isDormant, tab.url, viewInstanceKey])

  useEffect(() => {
    const webview = nativeRef.current
    if (!webview) {
      return
    }
    setActiveNativeWebview(webview)
  }, [setActiveNativeWebview])

  useEffect(() => {
    if (!isWeb || !isActive || !webviewRef.current) {
      return
    }
    ui$.webview.set(ObservableHint.opaque(webviewRef.current))
    void refreshCanGoBack(webviewRef.current)
  }, [isActive, refreshCanGoBack])

  useEffect(() => {
    if (!isActive) {
      return
    }
    ui$.activeCanGoBack.set(canGoBack)
  }, [canGoBack, isActive])

  useEffect(() => {
    applyContentState()
  }, [applyContentState])

  useObserveEffect(userStyles$, () => applyContentState())
  useObserveEffect(blocklist$, () => applyContentState())
  useObserveEffect(blocklistMatcherRevision$, () => applyContentState())

  // Keep background tabs registered; only unregister when this tab goes away.
  useEffect(() => () => registerTabWebview(tab.id, null), [tab.id])

  const findOpen = useValue(() => ui$.findInPage.get()?.tabId === tab.id)
  // On the phone the bar is over the page, which moves down below it so no match is hidden there.
  const [findBarHeight, setFindBarHeight] = useState(0)
  // Closed with its tab, or when the tab goes out of sight: a hidden find bar would still take Back.
  const findVisible = (isWeb || desktopChrome ? desktopVisible : isActive) && !tab.isPaused
  useEffect(() => {
    if (findOpen && !findVisible) closeFindInPage()
  }, [findOpen, findVisible])
  useEffect(
    () => () => {
      if (ui$.findInPage.get()?.tabId === tab.id) closeFindInPage()
    },
    [tab.id],
  )

  useEffect(() => {
    return () => {
      if (loadingWatchdogRef.current) {
        clearTimeout(loadingWatchdogRef.current)
        loadingWatchdogRef.current = null
      }
      const native = nativeRef.current
      clearActiveNativeWebview(native)
      if (isActive && ui$.webview.get() === native) {
        ui$.activeCanGoBack.set(false)
      }
    }
  }, [clearActiveNativeWebview, isActive, tab.id])

  const onNativeRef = useCallback(
    (ref: any) => {
      const prevRef = nativeRef.current
      nativeRef.current = ref
      if (!ref) {
        clearActiveNativeWebview(prevRef)
        registerTabWebview(tab.id, null)
        return
      }
      registerTabWebview(tab.id, ref)
      setActiveNativeWebview(ref)
    },
    [clearActiveNativeWebview, setActiveNativeWebview, tab.id],
  )

  const getCurrentWebview = () => webviewRef.current || nativeRef.current
  const goBack = () => getCurrentWebview()?.goBack?.()
  const toolbarButtonStyle = { padding: 4, height: 28 }

  const onLoad = async (e: { nativeEvent: any }) => {
    const { url, title, icon, canGoBack: nextCanGoBack } = e.nativeEvent
    const hasLoadedUrl = typeof url === 'string' && url !== '' && url !== 'about:blank'
    if (hasLoadedUrl) {
      onFindPageChanged(tab.id)
      setTabLoading(false)
      setPageUrl(url)
    }
    if (typeof title === 'string' || typeof icon === 'string') {
      const nextMeta: Partial<Pick<Tab, 'title' | 'icon'>> = {}
      if (typeof title === 'string') {
        nextMeta.title = title
      }
      if (typeof icon === 'string') {
        nextMeta.icon = icon
      }
      tabs$.tabs[index].assign(nextMeta)
    }
    if (typeof nextCanGoBack === 'boolean') {
      setCanGoBack(nextCanGoBack)
      if (isActive) {
        ui$.activeCanGoBack.set(nextCanGoBack)
      }
    }
    applyContentState(undefined, hasLoadedUrl ? url : undefined)
    if (isActive && hasLoadedUrl) {
      ui$.translation.set(null)
    }
  }

  const onMessage = async (e: { nativeEvent: { payload: string | object } }) => {
    const { payload } = e.nativeEvent
    const { type, data } = typeof payload == 'string' ? JSON.parse(payload) : payload
    switch (type) {
      case 'proxy-error':
        showToast(t('settings.proxy.applyFailed'))
        break
      case '[content]':
      case '[kotlin]':
        console.log(type, data)
        break
      case 'icon': {
        const currentWebview = webviewRef.current || nativeRef.current
        const meta = parseWebviewMeta(
          (await executeWebviewJavaScript(currentWebview, 'window.Nora?.getMeta()')) as string | null | undefined,
        )
        if (meta.title || meta.icon) {
          tabs$.tabs[index].assign({ ...meta })
        }
        break
      }
      case 'new-tab':
        if (!isExternalAppUrl(data.url)) {
          const nextUrl = data.kind === 'image' ? buildImageViewerUrl(data.url, theme) : forceHttps(data.url)
          // The profile goes along, so one tab per site only reuses a tab of the same profile,
          // as on desktop. A tab opened from the Anonymous profile always stays in it.
          tabs$.openTab(nextUrl, {
            parentTabId: tab.id,
            profile: tab.profile || 'default',
            source: 'child',
            ...(isAnonymousProfile(tab.profile) ? { profileMode: 'manual' as const } : {}),
          })
        }
        break
      case 'drop-url':
        if (typeof data?.url === 'string') {
          openDroppedUrl(data.url)
        }
        break
      case 'open-in-profile':
        if (!isExternalAppUrl(data.url)) {
          ui$.profileLinkUrl.set(forceHttps(data.url))
        }
        break
      case 'save-file':
        await ensureDownloadNotificationPermission()
        getCurrentWebview()?.saveFile(data.content, data.fileName, data.mimeType)
        break
      case 'scroll':
        handleScroll({ dy: data.dy, y: data.y })
        break
      case 'find-result':
        setFindResult(tab.id, Number(data?.active) || 0, Number(data?.total) || 0)
        break
      case 'header-double-tap':
        if (isAndroid && doubleTapToToggleHeader) {
          ui$.headerShown.set(!ui$.headerShown.get())
        }
        break
      case 'translate-block':
        if (!isWeb && translateOnDoubleTap && translationTargetLanguage && typeof data?.text === 'string') {
          ui$.translation.set({
            id: String(data.id || Date.now()),
            text: data.text,
            targetLanguage: translationTargetLanguage,
            x: Number(data.x) || 16,
            y: Number(data.y) || 96,
          })
        }
        break
      default:
        console.log('onMessage', type, data)
        break
    }
  }

  const deckTabWidth = useValue(settings$.deckTabWidth)
  const activeViewId = useValue(savedViews$.activeViewId)
  const savedViews = useValue(savedViews$.savedViews)
  const activeGroupId = useValue(tabGroups$.activeGroupId)
  const groups = useValue(tabGroups$.groups)
  const activeViewLayout =
    activeViewId === DECK_VIEW_ID ? 'deck' : savedViews.find((view) => view.id === activeViewId)?.layout
  const activeGroupLayout = activeGroupId ? groups.find((group) => group.id === activeGroupId)?.layout : undefined
  const canDuplicate = (activeGroupLayout || activeViewLayout) !== 'grid-4'

  const menuItems = useTabContextMenuItems(tab, {
    runWebviewAction: (action) => {
      const webview = webviewRef.current || nativeRef.current
      if (webview) action(webview)
    },
    canDuplicate,
  })
  const nativeMenuItems: Item[] = menuItems
    .filter((item) => item.kind === 'separator' || item.label)
    .map((item) => ({
      label: item.label || '',
      handler: item.handler || (() => {}),
      icon: item.icon,
      meta: item.meta,
      metaLabel: item.metaLabel,
      systemImage: item.systemImage,
      kind: item.kind,
    }))
  useEffect(() => {
    nativeMenuItemsRef.current = nativeMenuItems
  })

  useEffect(() => {
    if (!desktopChrome || !desktopVisible || isWeb) return
    const subscription = DeviceEventEmitter.addListener('noraSecondaryMouseClick', ({ x, y }) => {
      desktopClipRef?.current?.measureInWindow((clipLeft, clipTop, clipWidth, clipHeight) => {
        if (x < clipLeft || x > clipLeft + clipWidth || y < clipTop || y > clipTop + clipHeight) return
        desktopHeaderRef.current?.measureInWindow((left, top, width, height) => {
          if (x >= left && x <= left + width && y >= top && y <= top + height) {
            desktopMenuRef.current?.openAt(x, y, nativeMenuItemsRef.current)
          }
        })
      })
    })
    return () => subscription.remove()
  }, [desktopChrome, desktopVisible, desktopClipRef, tab.id])

  const openDesktopMenu = () => {
    desktopHeaderRef.current?.measureInWindow((left, top, width, height) => {
      desktopMenuRef.current?.openAt(left + width / 2, top + height / 2, nativeMenuItemsRef.current)
    })
  }

  if (isWeb) {
    return (
      <View
        className={clsx(
          'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-white shadow-md shadow-zinc-900/10 dark:bg-zinc-900',
          isActive
            ? 'border-indigo-400/60 ring-2 ring-indigo-500/10 dark:border-indigo-400/50'
            : 'border-zinc-300 dark:border-zinc-800',
          desktopVariant === 'deck' ? 'shrink-0' : 'w-full',
        )}
        style={desktopVariant === 'deck' ? { width: deckTabWidth } : undefined}
      >
        <NouContextMenu items={menuItems}>
          <View
            className={clsx(
              'flex-row items-center justify-between gap-2 pl-2 pr-1 border-b',
              isActive
                ? 'bg-indigo-100 border-indigo-200 dark:bg-indigo-400/30 dark:border-indigo-300/50'
                : 'bg-zinc-50 border-zinc-300 dark:bg-zinc-800 dark:border-zinc-700/50',
            )}
            style={{ borderLeftWidth: 4, borderLeftColor: profileColor, height: 36 }}
          >
            <View className="flex-row items-center gap-2 shrink-0">
              {nIf(canGoBack, <MaterialButton name="arrow-back" onPress={goBack} style={toolbarButtonStyle} />)}
            </View>
            <View className="flex-1 min-w-0 flex-row items-center justify-center">
              {slotSwitcher || (
                <div title={tab.url || undefined} style={{ display: 'flex', minWidth: 0, maxWidth: '100%' }}>
                  <View className="min-w-0 max-w-full flex-row items-center justify-center gap-2 px-2">
                    <View
                      className="shrink-0"
                      style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
                    >
                      {tab.isPaused ? (
                        <MaterialIcons name="pause-circle-filled" size={16} color={tw('#a1a1aa')} />
                      ) : tab.isLoading ? (
                        <ActivityIndicator size="small" color={tw('#a1a1aa')} />
                      ) : (
                        <ServiceIcon url={tab.url} icon={tab.icon} />
                      )}
                    </View>
                    <NouText
                      className={clsx(
                        'min-w-0 flex-1 text-[11px] font-bold tracking-wider text-center',
                        isActive ? 'text-zinc-600 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400',
                      )}
                      numberOfLines={1}
                    >
                      {getTabLabel(tab)}
                    </NouText>
                  </View>
                </div>
              )}
            </View>
            <View className="rounded hover:bg-zinc-300/70 dark:hover:bg-zinc-700/70">
              <MaterialButton name="close" onPress={() => tabs$.closeTab(index)} style={toolbarButtonStyle} size={16} />
            </View>
          </View>
        </NouContextMenu>
        {nIf(findOpen, <FindBar tabId={tab.id} />)}
        {tab.isPaused ? (
          <View className="flex-1 min-h-0 items-center justify-center gap-3 px-6">
            <MaterialIcons name="pause-circle-outline" size={40} color={tw('#a1a1aa')} />
            <NouText className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">{t('tabs.paused')}</NouText>
            <NouText className="text-center text-xs text-zinc-500 dark:text-zinc-400">{t('tabs.pausedHint')}</NouText>
            <Pressable
              className="mt-2 flex-row items-center gap-1 rounded-full bg-indigo-500 px-4 py-2 hover:bg-indigo-600 active:bg-indigo-600"
              onPress={() => tabs$.setTabPaused(false, index)}
            >
              <MaterialIcons name="play-arrow" size={16} color="#ffffff" />
              <NouText className="text-xs font-semibold" style={{ color: '#ffffff' }}>
                {t('tabs.resume')}
              </NouText>
            </Pressable>
          </View>
        ) : isDormant ? (
          <View className="flex-1 min-h-0 items-center justify-center">
            <ActivityIndicator size="small" color={tw('#a1a1aa')} />
          </View>
        ) : (
          <NoraView
            className={clsx('flex-1 min-h-0', !tab.url && 'hidden')}
            style={{ clipPath: 'inset(0 round 0 0 11px 11px)' }}
            ref={noraViewRef}
            partition={`persist:${tab.profile || 'default'}`}
            useragent={getUserAgent(window.electron.process.platform, true)}
            inspectable={inspectable}
            allowpopups="true"
            key={viewInstanceKey}
            textZoom={resolvedZoom}
          />
        )}
        {nIf(
          !tab.url,
          <View className="flex-1 min-h-0">
            <NavModalContent index={index} />
          </View>,
        )}
      </View>
    )
  }

  // One tree for both layouts: the desktop chrome is a conditional child, so switching
  // between the phone layout and the workspace (a rotation crossing the width threshold,
  // or the setting) only toggles props. Reparenting the webview would remount it
  // natively and reload the page, losing scroll position and video playback.
  return (
    <TabRoot
      pointerEvents={desktopChrome || isActive ? 'auto' : 'none'}
      className={clsx(
        desktopChrome && 'h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-white dark:bg-zinc-900',
        desktopChrome &&
          (isActive ? 'border-indigo-400/60 dark:border-indigo-400/50' : 'border-zinc-300 dark:border-zinc-800'),
      )}
      style={
        desktopChrome
          ? undefined
          : [
              {
                position: 'absolute',
                left: 0,
                right: 0,
                top: 0,
                bottom: 0,
                opacity: isActive ? 1 : 0,
                zIndex: isActive ? 1 : 0,
              },
              tabAnimationStyle,
            ]
      }
    >
      {nIf(
        desktopChrome,
        <View
          ref={desktopHeaderRef}
          collapsable={false}
          className={clsx(
            'flex-row items-center justify-between gap-2 border-b pl-2 pr-1',
            isActive
              ? 'bg-indigo-100 border-indigo-200 dark:bg-indigo-400/30 dark:border-indigo-300/50'
              : 'bg-zinc-50 border-zinc-300 dark:bg-zinc-800 dark:border-zinc-700/50',
          )}
          style={{ borderLeftWidth: 4, borderLeftColor: profileColor, height: 36 }}
        >
          <View className="shrink-0 flex-row items-center gap-2">
            {nIf(canGoBack, <MaterialButton name="arrow-back" onPress={goBack} style={toolbarButtonStyle} size={18} />)}
          </View>
          <NouLongPressMenu items={nativeMenuItems}>
            <Pressable
              className="min-w-0 flex-1 flex-row items-center justify-center"
              onLongPress={isIos ? undefined : openDesktopMenu}
            >
              {slotSwitcher || (
                <View className="min-w-0 max-w-full flex-row items-center justify-center gap-2 px-2">
                  <View
                    className="shrink-0"
                    style={{ width: 20, height: 20, alignItems: 'center', justifyContent: 'center' }}
                  >
                    {tab.isPaused ? (
                      <MaterialIcons name="pause-circle-filled" size={16} color={tw('#a1a1aa')} />
                    ) : tab.isLoading ? (
                      <ActivityIndicator size="small" color={tw('#a1a1aa')} />
                    ) : (
                      <ServiceIcon url={tab.url} icon={tab.icon} />
                    )}
                  </View>
                  <NouText
                    className={clsx(
                      'min-w-0 flex-1 text-center text-[11px] font-bold tracking-wider',
                      isActive ? 'text-zinc-600 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400',
                    )}
                    numberOfLines={1}
                  >
                    {getTabLabel(tab)}
                  </NouText>
                </View>
              )}
            </Pressable>
          </NouLongPressMenu>
          <View className="shrink-0 flex-row items-center">
            <MaterialButton name="close" onPress={() => tabs$.closeTab(index)} style={toolbarButtonStyle} size={16} />
          </View>
        </View>,
      )}
      {nIf(findOpen && desktopChrome, <FindBar tabId={tab.id} />)}
      {/* Pausing is not a discard on native -- it stops the load and the media, so the
          webview stays mounted and only the header shows the paused state. */}
      {nIf(
        desktopChrome && isDormant,
        <View className="flex-1 min-h-0 items-center justify-center">
          <ActivityIndicator size="small" color={tw('#a1a1aa')} />
        </View>,
      )}
      {nIf(
        !isDormant,
        <NoraView
          key={viewInstanceKey}
          ref={onNativeRef}
          className={clsx(!tab.url && 'hidden', desktopChrome && 'flex-1')}
          style={
            desktopChrome
              ? undefined
              : {
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  top: findOpen ? findBarHeight : 0,
                  bottom: 0,
                }
          }
          profile={tab.profile || 'default'}
          scriptOnStart={contentJs}
          scriptOnDocumentStart={composeDocumentStartScript(
            protectWebRtcIp && webRtcGuardScript,
            youTubeGuardScript,
            adGuardScript,
            whatsAppKeyboardGuardScript,
            anonymousModeScript,
          )}
          useragent={
            // A browser on a computer, and not a phone's without "Mobile": Instagram still takes that for a phone.
            anonymousDesktop
              ? getUserAgent('win32', true)
              : getUserAgent(isIos ? 'ios' : 'android', tab.desktopMode)
          }
          onLoad={onLoad}
          onMessage={onMessage}
          openAppLinksInTab={anonymousActive(host)}
          inspectable={inspectable}
          textZoom={resolvedZoom}
          scrollEvents={autoHideHeader || hideToolbarWhenScrolled}
          pullToRefresh={pullToRefresh}
          visible={desktopChrome ? desktopVisible : isActive}
          active={(desktopChrome ? desktopVisible : isActive) && !tab.isPaused}
        />,
      )}
      {nIf(
        !tab.url && (desktopChrome || isActive),
        <View className="flex-1 min-h-0">
          <NavModalContent index={index} />
        </View>,
      )}
      {nIf(
        findOpen && !desktopChrome,
        <View
          style={{ position: 'absolute', left: 0, right: 0, top: 0, zIndex: 2 }}
          onLayout={(e) => setFindBarHeight(e.nativeEvent.layout.height)}
        >
          <FindBar tabId={tab.id} />
        </View>,
      )}
      {nIf(desktopChrome, <NouMenu ref={desktopMenuRef} items={[]} hideTrigger />)}
    </TabRoot>
  )
}
