import { pickDirectory } from './pick-directory'

/** Whether each site's files go to a folder of their own: not while asking, when the setting is not shown either. */
export const usesSiteFolders = (settings: { askDownloadDestination?: boolean; downloadFolderPerSite?: boolean }) =>
  Boolean(settings.downloadFolderPerSite) && !settings.askDownloadDestination

/** Where a site's files go: its folder in the picked one, or in Downloads/Nora, when each site has one. */
export const siteFolderLabel = (folder: string, site: string) => `${folder ? downloadFolderLabel(folder) : 'Downloads/Nora'}/${site}`

export type DownloadDestination = 'downloads' | 'ask' | 'folder'

/** Where Android saves downloads: asking wins over a picked folder, which wins over Downloads. */
export const getDownloadDestination = (settings: {
  askDownloadDestination?: boolean
  downloadFolder?: string
}): DownloadDestination => (settings.askDownloadDestination ? 'ask' : settings.downloadFolder ? 'folder' : 'downloads')

/**
 * A readable name for a tree URI from the system folder picker, e.g.
 * `content://com.android.externalstorage.documents/tree/primary%3ADownload%2FNora` → `Download/Nora`.
 */
export const downloadFolderLabel = (uri: string) => {
  const treeId = uri.split('/tree/')[1]?.split('/')[0]
  if (!treeId) return uri
  let id: string
  try {
    id = decodeURIComponent(treeId)
  } catch {
    return uri
  }
  // Internal storage is "primary:"; an SD card keeps its volume id, which tells it apart.
  const path = id.startsWith('primary:') ? id.slice('primary:'.length) : id
  return path || id
}

/** Opens the system folder picker, starting in the current folder. Null when the user cancels. */
export const pickDownloadFolder = (current: string) => pickDirectory(current.startsWith('content://') ? current : null)
