import { Share } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { removeTrackingParams } from './url'
import { isWeb } from './utils'
import { t } from 'i18next'
import { showToast } from './toast'

export async function copyLink(url: string) {
  await Clipboard.setStringAsync(removeTrackingParams(url))
  showToast(t('toast.linkCopied'))
}

export function share(url: string) {
  url = removeTrackingParams(url)
  if (isWeb) {
    navigator.clipboard.writeText(url)
    showToast(t('toast.linkCopied'))
  } else {
    Share.share({ message: url })
  }
}
