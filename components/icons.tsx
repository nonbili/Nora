import AntDesignIcon from '@react-native-vector-icons/ant-design'
import MaterialCommunityIcon from '@react-native-vector-icons/material-design-icons'
import MaterialIcon from '@react-native-vector-icons/material-icons'
import type { ComponentProps, ComponentType } from 'react'

export type { MaterialIconsIconName } from '@react-native-vector-icons/material-icons'

// An icon is a character of a font, which a screen reader would read out as part of
// the button's name. The button has to be named by its text or an accessibilityLabel.
const silent = <T extends ComponentType<any>>(Icon: T) => {
  const SilentIcon = (props: ComponentProps<T>) => <Icon aria-hidden {...(props as any)} />
  return SilentIcon
}

export const AntDesign = silent(AntDesignIcon)
export const MaterialCommunityIcons = silent(MaterialCommunityIcon)
export const MaterialIcons = silent(MaterialIcon)
