import { Share } from 'react-native'
import { removeTrackingParams } from '@/lib/page'
import { isWeb } from './utils'
import { t } from 'i18next'
import { showToast } from './toast'

export function share(url: string) {
  url = removeTrackingParams(url)
  if (isWeb) {
    navigator.clipboard.writeText(url)
    showToast(t('toast.linkCopied'))
  } else {
    Share.share({ message: url })
  }
}
