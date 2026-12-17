import type { WebContents, WebFrameMain } from 'electron'
import { mainWindow } from '../lib/main-window.js'

/**
 * Only Nora's own window reaches the privileged channels. Tabs, the hidden webview and the
 * download window all show web pages, and the last of them is a `window` too, so its type
 * does not tell them apart.
 */
export function fromMainWindow({ sender, senderFrame }: { sender: WebContents; senderFrame: WebFrameMain | null }) {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  const { webContents } = mainWindow
  return sender === webContents && senderFrame === webContents.mainFrame
}
