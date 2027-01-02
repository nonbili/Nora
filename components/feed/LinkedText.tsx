import { useMemo } from 'react'
import { copyLink } from '@/lib/share'
import { removeTrackingParams } from '@/lib/url'
import { isWeb } from '@/lib/utils'
import { splitLinks } from '@/lib/watch'
import { NouText } from '../NouText'

/** On desktop a real link, for the context menu to copy its address; elsewhere a long press copies it. */
export const linkProps = (url: string, onOpenLink: (url: string) => void): { onPress?: () => void; onLongPress?: () => void } => {
  if (!isWeb) return { onPress: () => onOpenLink(url), onLongPress: () => void copyLink(url) }
  // Props only React Native Web knows. Not onPress, which a Pressable leaves out of an Alt+click:
  // that would download the page.
  const props = {
    // As the long press copies it.
    href: removeTrackingParams(url),
    onClick: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      // The link opens in a tab, not in place of the app.
      event.preventDefault()
      event.stopPropagation()
      onOpenLink(url)
    },
  }
  return props as {}
}

/** The text of a post with its links shortened, to be tapped or copied; goes inside a text. */
export const LinkedText: React.FC<{
  children: string
  onOpenLink: (url: string) => void
  /** Tells when a link is held down, and when it is let go. */
  onLinkHeld?: (held: boolean) => void
  className?: string
}> = ({
  children,
  onOpenLink,
  onLinkHeld,
  className = 'text-indigo-600 dark:text-indigo-400',
}) => {
  const parts = useMemo(() => splitLinks(children), [children])
  return parts.map(({ text, url }, index) =>
    url ? (
      <NouText
        key={index}
        className={className}
        accessibilityRole="link"
        {...linkProps(url, onOpenLink)}
        {...(onLinkHeld ? { onPressIn: () => onLinkHeld(true), onPressOut: () => onLinkHeld(false) } : null)}
      >
        {text}
      </NouText>
    ) : (
      text
    ),
  )
}
