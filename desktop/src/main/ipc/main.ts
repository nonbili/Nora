import { openDownloadWindow } from 'main/lib/download-window.js'
import { mainWindow } from '../lib/main-window.js'
import { MAIN_CHANNEL } from './constants.js'
import { fromMainWindow } from './sender.js'
import { ipcMain, session, shell } from 'electron'
import { setLinkHandlingSettings } from '../lib/link-handling.js'
import { setWebRtcProtection } from '../lib/webrtc.js'
import { supportsUpdateChecks } from '../lib/update-support.js'
import {
  deleteDesktopBlocklistMatcherSnapshot,
  deleteDesktopBlocklistSources,
  hasDesktopBlocklistSourceFiles,
  readDesktopBlocklistMatcherSnapshot,
  readDesktopBlocklistSource,
  setDesktopBlocklist,
  setDesktopBlocklistExcludedHosts,
  writeDesktopBlocklistMatcherSnapshot,
  writeDesktopBlocklistSource,
} from '../lib/blocklist.js'
import { abortWatchFetch, downloadWatchMedia, saveWatchMediaToDownloads, setWatchPageScript, watchFetch } from '../lib/watch.js'

const FETCH_TEXT_TIMEOUT_MS = 20_000

const interfaces = {
  supportsUpdateChecks,
  clearData: () => {
    session.fromPartition('persist:webview').clearData()
  },
  clearProfileData: (profile: string) => {
    if (!profile) {
      return
    }

    return session.fromPartition(`persist:${profile}`).clearData()
  },
  clearHostData: async (profile: string, host: string) => {
    if (!profile || !host) {
      return
    }

    const ses = session.fromPartition(`persist:${profile}`)
    await ses.clearData({ origins: [`https://${host}`, `http://${host}`] })

    // clearData's origins filter does not reliably remove domain/subdomain
    // cookies, so explicitly remove cookies scoped to the host as well.
    try {
      const cookies = await ses.cookies.get({ domain: host })
      await Promise.all(
        cookies.map((cookie) => {
          const cookieHost = cookie.domain?.replace(/^\./, '') || host
          const scheme = cookie.secure ? 'https' : 'http'
          return ses.cookies.remove(`${scheme}://${cookieHost}${cookie.path || '/'}`, cookie.name)
        }),
      )
    } catch (error) {
      console.error(`Failed to clear cookies for ${host} in ${profile}`, error)
    }
  },
  fetchText: async (url: string, headers: Record<string, string> = {}) => {
    // Bounded so a stalled request cannot keep a blocklist refresh running
    // forever in the renderer. Use Electron's Chromium network stack instead
    // of Node's global fetch: Electron 43 bundles an Undici version that can
    // crash the main process if a peer closes while its parser is paused.
    const res = await session.defaultSession.fetch(url, {
      headers,
      signal: AbortSignal.timeout(FETCH_TEXT_TIMEOUT_MS),
    })
    return {
      status: res.status,
      body: await res.text(),
      headers: {
        etag: res.headers.get('etag') || undefined,
        'last-modified': res.headers.get('last-modified') || undefined,
      },
    }
  },
  downloadVideo: (url: string) => {
    openDownloadWindow(url)
  },
  getCookies: async (profile: string, url: string) => {
    const targetProfile = profile || 'default'
    const ses = session.fromPartition(`persist:${targetProfile}`)
    const cookies = await ses.cookies.get({ url })
    return cookies.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
  },
  getProfileCookies: async (profile: string) => {
    const targetProfile = profile || 'default'
    const ses = session.fromPartition(`persist:${targetProfile}`)
    const cookies = await ses.cookies.get({})
    return cookies.map((cookie) => ({
      domain: cookie.domain || '',
      path: cookie.path || '/',
      secure: Boolean(cookie.secure),
      httpOnly: Boolean(cookie.httpOnly),
      expires: cookie.expirationDate || 0,
      name: cookie.name,
      value: cookie.value,
    }))
  },
  setCookie: async (profile: string, url: string, cookie: string) => {
    const targetProfile = profile || 'default'
    const targetUrl = new URL(url)
    const ses = session.fromPartition(`persist:${targetProfile}`)
    const items = cookie.split(';').map((x) => x.trim())

    for (const item of items) {
      const index = item.indexOf('=')
      if (index === -1) continue

      const name = item.slice(0, index)
      const value = item.slice(index + 1)
      if (!name || !value) continue

      const details: any = {
        url: targetUrl.origin,
        name,
        value,
        path: '/',
        expirationDate: Math.floor(Date.now() / 1000) + 31536000,
      }

      if (name.startsWith('__Host-')) {
        details.secure = true
      } else if (name.startsWith('__Secure-')) {
        details.secure = true
      }

      try {
        await ses.cookies.set(details)
      } catch (error) {
        console.error(`Failed to set cookie ${name} for ${targetProfile}`, error)
      }
    }
  },
  deleteBlocklistMatcherSnapshot: deleteDesktopBlocklistMatcherSnapshot,
  deleteBlocklistSources: deleteDesktopBlocklistSources,
  hasBlocklistSourceFiles: hasDesktopBlocklistSourceFiles,
  readBlocklistMatcherSnapshot: readDesktopBlocklistMatcherSnapshot,
  readBlocklistSource: readDesktopBlocklistSource,
  writeBlocklistSource: writeDesktopBlocklistSource,
  writeBlocklistMatcherSnapshot: writeDesktopBlocklistMatcherSnapshot,
  setBlocklist: setDesktopBlocklist,
  setBlocklistExcludedHosts: setDesktopBlocklistExcludedHosts,
  setLinkHandlingSettings,
  setWebRtcProtection,
  watchFetch,
  abortWatchFetch,
  downloadWatchMedia,
  saveWatchMediaToDownloads,
  setWatchPageScript,
  showItemInFolder: (filePath: string) => shell.showItemInFolder(filePath),
  // A notification of Nora's own was clicked.
  showMainWindow: () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  },
}

export type MainInterface = typeof interfaces
type MainInterfaceKey = keyof MainInterface

function setupChannel() {
  ipcMain.handle(MAIN_CHANNEL, (event, name: string, ...args) => {
    if (!fromMainWindow(event)) throw new Error('not allowed')
    console.log(MAIN_CHANNEL, name, JSON.stringify(args).slice(0, 100))
    const fn = interfaces[name as MainInterfaceKey]
    if (!fn) {
      console.error(`${fn} unimplemented`)
      return
    }
    // @ts-expect-error ??
    return fn(...args)
  })
}

export function initMainChannel() {
  setupChannel()
}
