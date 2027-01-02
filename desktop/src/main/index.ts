import { app, shell, BrowserWindow, screen, session, Menu, clipboard } from 'electron'
import { attachDownloadHandler } from './lib/download'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { setMainWindow } from './lib/main-window'
import { bindDeeplink } from './lib/deeplink'
import { genDesktopFile } from './lib/linux'
import { checkForUpdate } from './lib/auto-update'
import { initMainChannel } from './ipc/main'
import { uiClient } from './ipc/ui'
import { getUserAgent } from '@/lib/useragent'
import { isHttpUrl, isPageUrl, isSystemUrl, normalizeExternalTargetUrl, shouldOpenInSystemBrowser } from './lib/link-handling'
import { attachWebRtcProtection } from './lib/webrtc'
import { readImage } from './lib/image-preview'
import { randomUUID } from 'node:crypto'
import { attachGuestShortcuts } from './lib/shortcuts'
import { attachGuestNotifications } from './lib/notifications'
import { exportApplication } from './lib/xdg-activation'
import { isWatchPage, registerWatchMediaScheme, setupWatch } from './lib/watch'
import { setupBlocklistExcludedHostsChannel } from './lib/blocklist'

app.userAgentFallback = getUserAgent(process.platform, true)

function attachContextMenu(webContents: Electron.WebContents, ownerWindow: BrowserWindow): void {
  webContents.on('context-menu', (_event, params) => {
    const hasSelection = params.selectionText.trim().length > 0
    const hasMisspelling = params.isEditable && params.misspelledWord.length > 0
    const can = (type: keyof Electron.EditFlags): boolean => params.editFlags[type]
    const menuTemplate: Electron.MenuItemConstructorOptions[] = [
      ...params.dictionarySuggestions.map((suggestion) => ({
        label: suggestion,
        visible: hasMisspelling,
        click: () => webContents.replaceMisspelling(suggestion),
      })),
      { type: 'separator' },
      {
        role: 'cut',
        visible: params.isEditable,
        enabled: can('canCut'),
      },
      {
        role: 'copy',
        visible: params.isEditable || hasSelection,
        enabled: can('canCopy') || hasSelection,
      },
      {
        role: 'paste',
        visible: params.isEditable,
        enabled: can('canPaste'),
      },
      { type: 'separator' },
      {
        label: 'Copy Link',
        // In the app's own window an image with a link is the cover of a link card.
        visible:
          params.linkURL.length > 0 && (params.mediaType === 'none' || webContents === ownerWindow.webContents),
        click: () => {
          clipboard.write({
            bookmark: params.linkText,
            text: params.linkURL,
          })
        },
      },
      {
        label: 'Open in new tab',
        visible: isHttpUrl(params.linkURL),
        click: () => {
          uiClient.openTab(params.linkURL, webContents.id)
        },
      },
      {
        label: 'Open in profile',
        visible: isHttpUrl(params.linkURL),
        click: () => {
          uiClient.openLinkInProfile(params.linkURL)
        },
      },
      { type: 'separator' },
      {
        label: 'View image',
        visible: params.mediaType === 'image' && /^(https?:|data:image\/|blob:)/i.test(params.srcURL),
        click: async () => {
          const id = randomUUID()
          uiClient.showImagePreview(id)
          try {
            const dataUrl = await readImage(webContents, params.srcURL, params.frame)
            uiClient.updateImagePreview(id, dataUrl)
          } catch {
            uiClient.updateImagePreview(id, null)
          }
        },
      },
      {
        label: 'Copy Image',
        visible: params.mediaType === 'image',
        click: () => {
          webContents.copyImageAt(params.x, params.y)
        },
      },
      {
        label: 'Save Image As…',
        visible: params.mediaType === 'image' && params.srcURL.length > 0,
        click: () => {
          webContents.downloadURL(params.srcURL)
        },
      },
      { type: 'separator' },
      {
        label: 'Open in default browser',
        visible: isHttpUrl(params.linkURL),
        click: () => {
          shell.openExternal(params.linkURL)
        },
      },
    ]

    const visibleItems = menuTemplate
      .filter((item) => item.visible !== false)
      .filter((item, index, items) => {
        if (item.type !== 'separator') {
          return true
        }
        return (
          index > 0 &&
          index < items.length - 1 &&
          items[index - 1].type !== 'separator' &&
          items.slice(index + 1).some((item) => item.type !== 'separator')
        )
      })

    if (visibleItems.length === 0) {
      return
    }

    Menu.buildFromTemplate(visibleItems).popup({ window: ownerWindow })
  })
}

function createWindow(): void {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize

  // Create the browser window.
  const mainWindow = new BrowserWindow({
    width: Math.floor(width * 0.9),
    height: Math.floor(height * 0.9),
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      webviewTag: true,
    },
  })
  setMainWindow(mainWindow)

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    if (isSystemUrl(details.url)) shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  if (is.dev) {
    mainWindow.webContents.openDevTools()
  }

  mainWindow.webContents.on('will-attach-webview', (_, webPreferences) => {
    webPreferences.sandbox = true
    webPreferences.contextIsolation = true
    webPreferences.nodeIntegration = false
    webPreferences.additionalArguments = [...(webPreferences.additionalArguments || []), '--nora-tab-guest']
    webPreferences.preload = join(__dirname, '../preload/index.js')
    // Load the preload in iframes too, so the YouTube ad guard reaches embedded
    // players (a YouTube video on Reddit is an iframe on youtube.com, and it
    // fetches its own player response). The preload keeps the renderer bridge
    // main-frame only, and context isolation still applies per frame. Despite its name,
    // this gives the frames no Node.js: `nodeIntegration` is off and they are sandboxed.
    webPreferences.nodeIntegrationInSubFrames = true
  })

  // The download window shares this session, and Electron grants what no handler denies,
  // links that start other apps included.
  mainWindow.webContents.session.setPermissionRequestHandler((wc, _permission, callback) => {
    callback(wc === mainWindow.webContents)
  })

  attachDownloadHandler(mainWindow.webContents.session)
  attachContextMenu(mainWindow.webContents, mainWindow)

  mainWindow.webContents.session.webRequest.onHeadersReceived((details, cb) => {
    if (details.resourceType === 'image' && details.responseHeaders) {
      for (const k of Object.keys(details.responseHeaders)) {
        if (k.toLowerCase() === 'cross-origin-resource-policy') {
          delete details.responseHeaders[k]
        }
      }
    }
    cb({ responseHeaders: details.responseHeaders })
  })
  mainWindow.webContents.on('did-attach-webview', (e, wc) => {
    // Electron's webContents.executeJavaScript queues work behind once('did-stop-loading')
    // until the page can run JS. We fire several executeJavaScript calls per page (content
    // script, settings, user styles, user scripts) while a tab is still loading, so the
    // transient once-listeners can exceed Node's default cap of 10 and emit a spurious
    // MaxListenersExceededWarning. Raise the cap so the warning doesn't fire (the listeners
    // clear themselves once the page stops loading).
    wc.setMaxListeners(50)
    attachGuestShortcuts(wc, (input) => uiClient.handleGuestShortcut(input, wc.id))
    attachGuestNotifications(wc, mainWindow, (id) => uiClient.activateNotificationTab(id))
    attachWebRtcProtection(wc)
    attachDownloadHandler(wc.session)
    // clipboard-sanitized-write backs navigator.clipboard.writeText(), used by
    // in-page "Copy" buttons. Clipboard reads stay denied.
    const allowedPermissions = new Set(['notifications', 'clipboard-sanitized-write'])
    wc.session.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(allowedPermissions.has(permission))
    })
    // Keep the synchronous check path in sync with the request handler above,
    // so a site querying navigator.permissions doesn't see a permission it
    // would then be denied.
    wc.session.setPermissionCheckHandler((_wc, permission) => allowedPermissions.has(permission))
    attachContextMenu(wc, mainWindow)
    wc.setWindowOpenHandler((details) => {
      if (isWatchPage(wc.id)) return { action: 'deny' }
      const url = normalizeExternalTargetUrl(details.url)
      if (shouldOpenInSystemBrowser(url, details.referrer.url || wc.getURL())) {
        shell.openExternal(url)
      } else if (isHttpUrl(url)) {
        uiClient.openTab(url, wc.id)
      }
      return { action: 'deny' }
    })
    wc.on('will-navigate', (event, rawUrl) => {
      // The hidden page reading a watched profile stays on the web, out of sight.
      if (isWatchPage(wc.id)) {
        if (!isHttpUrl(rawUrl)) event.preventDefault()
        return
      }
      const url = normalizeExternalTargetUrl(rawUrl)
      if (!shouldOpenInSystemBrowser(url, wc.getURL())) {
        if (!isPageUrl(rawUrl)) event.preventDefault()
        return
      }
      event.preventDefault()
      shell.openExternal(url)
    })
  })
}

// The feed's kept photos and videos are served under a scheme of their own, which has to be
// declared before the app is ready.
registerWatchMediaScheme()

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.whenReady().then(() => {
  // Set app user model id for windows. It has to match the appId in
  // electron-builder.yml, which is the AUMID electron-builder stamps on the
  // installed shortcut, otherwise Windows drops our toast notifications.
  electronApp.setAppUserModelId('jp.nonbili.nora')

  initMainChannel()
  setupWatch()
  setupBlocklistExcludedHostsChannel()

  attachDownloadHandler(session.defaultSession)

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  createWindow()

  if (app.hasSingleInstanceLock()) {
    exportApplication()
  }

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  if (import.meta.env.VITE_BUILD_TARGET != 'portable') {
    genDesktopFile()
  }
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

bindDeeplink()

if (import.meta.env.VITE_BUILD_TARGET != 'portable') {
  checkForUpdate()
}
