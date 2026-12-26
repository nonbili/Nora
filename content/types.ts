import type { ElectronAPI } from '@electron-toolkit/preload'
import type { PostMedia } from './services/twitter/media'

interface NoraI {
  onMessage: (payload: string) => void
  notify: (title: string, author: string, seconds: number, thumbnail: string) => void
  notifyProgress: (playing: boolean, pos: number) => void
  /** Android only, and only on builds that ship the pull to refresh gesture. */
  setScrolledRegions?: (rects: string) => void
  /** Android only. */
  setPullToRefreshSuspended?: (suspended: boolean) => void
  /** Android only. */
  setContextMenuSuppressed?: (suppressed: boolean) => void
  /** Android only: keeps a piece of a file, in base64. False when it could not. */
  saveChunk?: (fileId: string, content: string) => boolean
}

declare global {
  interface Window {
    _lact: number
    NoraI: NoraI
    Nora: any
    /** Sites ad blocking is off for, injected at document start. */
    __noraBlocklistExcludedHosts?: string[]
    /** Sites the anonymous mode is off for; present only when the mode is on for this tab. */
    __noraAnonymousDisabledHosts?: string[]
    /** Set once the XHR response filter is installed, so a second bundle does not stack another. */
    __noraAdXhrInstalled?: boolean
    /** The photos and videos of the X post the page is of, by its id. */
    __noraPostMedia?: Record<string, PostMedia[]>
    electron: ElectronAPI
  }
}
