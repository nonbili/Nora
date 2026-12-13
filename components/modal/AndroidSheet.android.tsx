import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useColorScheme, useWindowDimensions, View } from 'react-native'
import { Host, ModalBottomSheet, type ModalBottomSheetRef, RNHostView } from '@expo/ui/jetpack-compose'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTwColor } from '@/lib/theme'
import { WindowOriginContext } from '@/lib/window-origin'
import type { AndroidSheetProps } from './AndroidSheet'

// A fraction of the window height.
const MAX_HEIGHT = 0.9
// A short window, as in split screen, still has room for a few rows.
const MIN_MAX_HEIGHT = 360

// Material's own sheet: it is as tall as its content, and once a scroll view inside is at
// its top, pulling further down drags the sheet.
// Compose's component rather than the universal `BottomSheet`, which either fills the screen
// or adds a half-height stop.
export const AndroidSheet: React.FC<AndroidSheetProps> = ({
  children,
  gesturesEnabled = true,
  ref,
  onClose,
  onShow,
}) => {
  const tw = useTwColor()
  const isDark = useColorScheme() === 'dark'
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const [size, setSize] = useState({ width, height: 0 })
  // The sheet is centered at the bottom of the window, above the navigation bar.
  const origin = useMemo(
    () => ({ x: (width - size.width) / 2, y: height - insets.bottom - size.height }),
    [width, height, insets.bottom, size],
  )

  const sheetRef = useRef<ModalBottomSheetRef>(null)
  useImperativeHandle(ref, () => ({ close: () => void sheetRef.current?.hide().then(onClose) }), [onClose])

  useEffect(() => {
    onShow?.()
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Host style={{ position: 'absolute' }} pointerEvents="none">
      <ModalBottomSheet
        ref={sheetRef}
        onDismissRequest={onClose}
        skipPartiallyExpanded
        sheetGesturesEnabled={gesturesEnabled}
        // Material's own handle has a wide margin above and below: a tighter one is drawn instead.
        showDragHandle={false}
        containerColor={isDark ? tw('#030712') : tw('#f4f4f5')}
      >
        <RNHostView matchContents={{ vertical: true }}>
          {/* The sheet itself pads for the navigation bar, below this view. */}
          <View
            style={{ maxHeight: Math.min(Math.max(height * MAX_HEIGHT, MIN_MAX_HEIGHT), height - insets.top - 8) - insets.bottom }}
            onLayout={(event) => setSize(event.nativeEvent.layout)}
          >
            <View className="items-center py-4">
              <View className="h-1 w-8 rounded-full bg-zinc-400 dark:bg-zinc-600" />
            </View>
            <WindowOriginContext.Provider value={origin}>{children}</WindowOriginContext.Provider>
          </View>
        </RNHostView>
      </ModalBottomSheet>
    </Host>
  )
}
