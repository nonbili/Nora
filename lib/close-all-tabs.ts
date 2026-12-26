import { t } from 'i18next'
import { tabs$ } from '@/states/tabs'
import { showActionToast } from './toast'

/** Closes every tab, and offers to undo it. */
export const closeAllTabs = () => {
  const undo = tabs$.closeAll()
  if (undo) showActionToast(t('toast.allTabsClosed'), undo, t('buttons.undo'))
}
