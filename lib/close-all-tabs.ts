import { t } from 'i18next'
import { settings$ } from '@/states/settings'
import { tabs$ } from '@/states/tabs'
import { showActionToast } from './toast'

/** Closes every tab, and offers to undo it. */
export const closeAllTabs = () => {
  const undo = tabs$.closeAll()
  if (undo) showActionToast(t('toast.allTabsClosed'), undo, t('buttons.undo'))
}

/**
 * Closes the tabs of the last run, if they are to be closed on exit. It is done on start, as an app
 * that is swiped away or killed is not told of it.
 */
export const closeTabsOfLastRun = () => {
  if (settings$.closeTabsOnExit.peek()) tabs$.closeAll()
}
