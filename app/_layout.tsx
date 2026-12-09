import '@/lib/i18n'
import './global.css'

import { StatusBar } from 'expo-status-bar'
import { AppState, Appearance, LogBox, View, useColorScheme } from 'react-native'
import { useObserveEffect, useValue } from '@legendapp/state/react'
import { Slot } from 'expo-router'
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
import { settings$ } from '@/states/settings'
import { ui$ } from '@/states/ui'
import { useEffect } from 'react'
import { applyPalette, getDynamicPalette } from '@/lib/dynamic-palette'
import { dynamicPalette$ } from '@/lib/theme'
import { useToolbarBesideWindowControls } from '@/lib/hooks/useToolbarBesideWindowControls'
import { useWindowControlsInsets } from '@/lib/hooks/useWindowControlsInsets'

// The banners LogBox shows in development cover the toolbar at the bottom.
LogBox.ignoreAllLogs()

function RootLayoutContent() {
  useObserveEffect(settings$.theme, ({ value }) => {
    Appearance.setColorScheme(value ?? 'unspecified')
  })

  const dynamicColor = useValue(settings$.dynamicColor)
  useEffect(() => {
    const update = () => {
      const palette = dynamicColor ? getDynamicPalette() : null
      if (JSON.stringify(palette) !== JSON.stringify(dynamicPalette$.peek())) {
        dynamicPalette$.set(palette)
        applyPalette(palette)
      }
    }
    update()
    // The wallpaper may have changed while the app was in the background.
    const sub = AppState.addEventListener('change', (state) => state === 'active' && update())
    return () => sub.remove()
  }, [dynamicColor])

  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const windowControls = useWindowControlsInsets()
  const headerHeight = useValue(ui$.headerHeight)
  // A toolbar row beside the iPadOS window controls moves up so its center lines
  // up with theirs: the controls sit centered in the `top` band below the safe
  // area. Anything else (bottom or hideable toolbar, desktop sidebar) starts below
  // them.
  const toolbarBesideControls = useToolbarBesideWindowControls()
  const topInset = toolbarBesideControls
    ? Math.max(0, insets.top - (windowControls.left > 0 ? Math.max(0, (headerHeight - windowControls.top) / 2) : 0))
    : insets.top + windowControls.top

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View className={isDark ? 'bg-zinc-800' : 'bg-zinc-100'} style={{ height: topInset, zIndex: 10 }} />
      <Slot />
      <View className={isDark ? 'bg-zinc-800' : 'bg-zinc-100'} style={{ height: insets.bottom }} />
    </>
  )
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <RootLayoutContent />
    </SafeAreaProvider>
  )
}
