import { useEffect, useState } from 'react'
import { Image } from 'expo-image'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { View, useColorScheme } from 'react-native'
import { services } from './Services'
import { IconDuckDuckGo, IconGoogle } from '../icons/Icons'
import { ResolvedSearchProvider } from '@/lib/search'
import { colors } from '@/lib/colors'
import { useTwColor } from '@/lib/theme'

const SearchIcon = ({ name, size, color }: { name: MaterialIconsIconName; size: number; color: string }) => (
  <MaterialIcons name={name} size={size} color={color} />
)

export const SearchProviderIcon: React.FC<{
  provider: Pick<ResolvedSearchProvider, 'id' | 'kind' | 'serviceId' | 'iconUrl'>
  size?: number
}> = ({ provider, size = 20 }) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme === 'dark'
  const [errored, setErrored] = useState(false)
  const faviconUrl = provider.kind === 'custom' ? provider.iconUrl : undefined

  useEffect(() => {
    setErrored(false)
  }, [faviconUrl])

  if (provider.kind === 'url') {
    return <SearchIcon name="language" size={size} color={isDark ? tw(colors.iconMutedDark) : tw(colors.iconLight)} />
  }

  if (provider.id === 'duckduckgo') {
    return <IconDuckDuckGo width={size} height={size} />
  }

  if (provider.id === 'google') {
    return <IconGoogle width={size} height={size} />
  }

  if (faviconUrl && !errored) {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Image
          source={faviconUrl}
          style={{ width: size, height: size, borderRadius: size / 4 }}
          contentFit="contain"
          onError={() => setErrored(true)}
        />
      </View>
    )
  }

  const serviceIcon = provider.serviceId ? services[provider.serviceId]?.[1]?.() : null
  if (serviceIcon) {
    return <View style={{ transform: [{ scale: size / 24 }] }}>{serviceIcon}</View>
  }

  return <SearchIcon name="search" size={size} color={tw('#a1a1aa')} />
}
