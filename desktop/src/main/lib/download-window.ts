import path from 'path'
import fs from 'fs/promises'
import { app, BrowserWindow, ipcMain, IpcMainEvent, session, WebPreferences } from 'electron'
import { is } from '@electron-toolkit/utils'
import contentJs from '@/assets/scripts/main.bjs?raw'
import { attachWebRtcProtection } from './webrtc.js'
import { uiClient } from 'main/ipc/ui'
import { normalizeDownloadUrl } from '@/content/download'
import { getPostId, getPostMedia, type PostMedia } from '@/content/services/twitter/media'
import { sanitizeDownloadName } from '@/content/blob-download'
import { isDownloadPageUrl } from './download-hosts'
import { isHttpUrl } from './link-handling'

/** Loads X's page as usual, handing over the photos and videos of the post once a response has them. */
async function handleProtocolRequest(
  req: Request,
  postId: string,
  callback: (media: PostMedia[]) => void,
): Promise<Response> {
  const res = await session.defaultSession.fetch(req, { bypassCustomProtocolHandlers: true })
  if (req.url.startsWith('https://api.x.com/graphql/') || req.url.startsWith('https://x.com/i/api/graphql/')) {
    void res
      .clone()
      .text()
      .then((body) => {
        const media = getPostMedia(body, postId)
        if (media) callback(media)
      })
      .catch((error) => console.error('Failed to read post media:', error))
  }
  return res
}

export async function openDownloadWindow(url: string) {
  url = normalizeDownloadUrl(url)
  if (!isHttpUrl(url)) return
  let win: BrowserWindow | undefined
  const webPreferences: WebPreferences = {
    sandbox: true,
    // The window shows a web page: the preload gives it no more than it gives a tab.
    additionalArguments: ['--nora-tab-guest'],
  }

  const ses = session.defaultSession
  const downloadPostMedia = (media: PostMedia[]) => {
    if (!win) return
    if (media.length) for (const item of media) ses.downloadURL(item.url)
    else uiClient.showToast('No photos or videos in this post')
    win.close()
    win = undefined
  }

  const download = (videoUrl: string) => {
    if (win && videoUrl) {
      ses.downloadURL(videoUrl)
      win.close()
      win = undefined
    }
  }

  const { host } = new URL(url)
  switch (host) {
    case 'm.facebook.com':
    case 'www.facebook.com':
    case 'www.instagram.com':
    case 'www.tiktok.com':
      webPreferences.preload = path.join(__dirname, '../preload/index.js')
      break
    case 'x.com':
      const postId = getPostId(new URL(url).pathname)
      if (!postId) return
      // Another post's window may still be open: the newest one takes over.
      if (ses.protocol.isProtocolHandled('https')) ses.protocol.unhandle('https')
      ses.protocol.handle('https', (req) => handleProtocolRequest(req, postId, downloadPostMedia))
      break
  }

  win = new BrowserWindow({
    width: 400,
    height: 800,
    autoHideMenuBar: true,
    webPreferences,
  })

  attachWebRtcProtection(win.webContents)
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.loadURL(url)

  const saveFile = async (content: string, fileName?: string) => {
    const name = sanitizeDownloadName(fileName || 'download')
    const outputPath = path.join(app.getPath('downloads'), name)
    await fs.writeFile(outputPath, Buffer.from(content, 'base64'))
    uiClient.showDownloadToast(`Download finished: ${outputPath}`, outputPath)
    if (win) {
      win.close()
      win = undefined
    }
  }

  const onMessage = (e: IpcMainEvent, payload: { type: string; data: any }) => {
    // Every tab sends its content messages on this channel too.
    if (!win || e.sender !== win.webContents || !isDownloadPageUrl(e.senderFrame?.url)) return
    if (is.dev) {
      console.log('onMessage', payload)
    }
    const { type, data } = payload
    switch (type) {
      case 'download':
        download(data.url)
        break
      case 'save-file':
        void saveFile(data.content, data.fileName).catch(() => {
          uiClient.showToast('Download failed')
        })
        break
      case 'redirect':
        if (!isDownloadPageUrl(data.url)) return
        void win?.loadURL(data.url).then(() => {
          win?.webContents.executeJavaScript(contentJs)
          win?.webContents.executeJavaScript('window.Nora.getVideoUrl()')
        })
        break
    }
  }

  switch (host) {
    case 'm.facebook.com':
    case 'www.facebook.com':
    case 'www.instagram.com':
    case 'www.tiktok.com':
      ipcMain.addListener('channel:content', onMessage)
      win.webContents.executeJavaScript(contentJs)
      win.webContents.executeJavaScript('window.Nora.getVideoUrl()')
      break
    case 'x.com':
      break
  }

  if (is.dev) {
    win.webContents.openDevTools()
  }

  win.on('closed', () => {
    ipcMain.removeListener('channel:content', onMessage)
  })
}
