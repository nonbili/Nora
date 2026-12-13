import type { ReactNode, Ref } from 'react'

export interface AndroidSheetOptions {
  // A fraction of the window height.
  maxHeight?: number
  // Off while something inside is dragged, or the sheet takes over the touch.
  gesturesEnabled?: boolean
  // `close` slides the sheet away, then calls `onClose`.
  ref?: Ref<{ close: () => void }>
}

export interface AndroidSheetProps extends AndroidSheetOptions {
  children: ReactNode
  onClose: () => void
  onShow?: () => void
}

export const AndroidSheet: React.FC<AndroidSheetProps> = () => null
