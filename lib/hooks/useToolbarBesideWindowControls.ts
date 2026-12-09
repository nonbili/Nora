import { useValue } from '@legendapp/state/react'
import { isAndroid, isWeb } from '@/lib/utils'
import { useDesktopLayout } from '@/lib/hooks/useDesktopLayout'
import { settings$ } from '@/states/settings'

/**
 * True when the toolbar row sits next to the iPadOS window controls: a top toolbar
 * that is always shown. NouHeader then pads the row clear of them, and the root
 * layout lines the row up with them. A toolbar that can hide would leave the page
 * under the controls once it is gone, so it stays below them like the bottom
 * toolbar and the desktop sidebar.
 */
export function useToolbarBesideWindowControls(): boolean {
  const nativeDesktop = useDesktopLayout() && !isWeb
  const headerPosition = useValue(settings$.headerPosition)
  const autoHideHeader = useValue(settings$.autoHideHeader)
  const hideToolbarWhenScrolled = useValue(settings$.hideToolbarWhenScrolled)
  const doubleTapToToggleHeader = useValue(settings$.doubleTapToToggleHeader)
  const hideableHeader = autoHideHeader || hideToolbarWhenScrolled || (isAndroid && doubleTapToToggleHeader)
  return !nativeDesktop && headerPosition === 'top' && !hideableHeader
}
