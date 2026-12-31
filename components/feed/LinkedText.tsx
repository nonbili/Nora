import { useMemo } from 'react'
import { splitLinks } from '@/lib/watch'
import { NouText } from '../NouText'

/** The text of a post with its links shortened and to be tapped; goes inside a text. */
export const LinkedText: React.FC<{ children: string; onOpenLink: (url: string) => void; className?: string }> = ({
  children,
  onOpenLink,
  className = 'text-indigo-600 dark:text-indigo-400',
}) => {
  const parts = useMemo(() => splitLinks(children), [children])
  return parts.map(({ text, url }, index) =>
    url ? (
      <NouText key={index} className={className} accessibilityRole="link" onPress={() => onOpenLink(url)}>
        {text}
      </NouText>
    ) : (
      text
    ),
  )
}
