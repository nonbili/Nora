import { useEffect } from 'react'
import { AppState } from 'react-native'
import { clearSharedPayloads, getSharedPayloads } from 'expo-sharing'
import { parseSharedUrl } from '@/lib/share-intent'

/** The link expo-sharing announces a share with, which is not a page to open. */
export const isShareAnnouncement = (url: string) => /^[\w.+-]+:\/\/expo-sharing\/?$/.test(url)

/**
 * Opens the links shared to the app, as they were shared. The hook of expo-sharing first requests
 * each one itself to resolve it, which goes around the proxy.
 */
export function useIncomingShare(open: (url: string) => void) {
  useEffect(() => {
    const openShared = () => {
      try {
        const [payload] = getSharedPayloads()
        if (!payload) return
        // Taken once: it would still be there the next time the app comes to the front.
        clearSharedPayloads()
        const url = parseSharedUrl({ text: payload.value })
        if (url) open(url)
      } catch (error) {
        console.error('Could not read what was shared', error)
      }
    }
    openShared()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') openShared()
    })
    return () => subscription.remove()
  }, [open])
}
