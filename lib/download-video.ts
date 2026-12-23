import { mainClient } from '@/desktop/src/renderer/ipc/main'
import { normalizeDownloadUrl } from '@/content/download'
import { ui$ } from '@/states/ui'
import { isWeb } from '@/lib/utils'

/** Opens what reads the photos or videos of a page and downloads them: a window on desktop, a dialog on phones. */
export const openVideoDownload = (url: string) => {
  const normalizedUrl = normalizeDownloadUrl(url)
  if (!normalizedUrl) return
  if (isWeb) {
    mainClient.downloadVideo(normalizedUrl)
    return
  }
  ui$.downloadVideoModalUrl.set(normalizedUrl)
}
