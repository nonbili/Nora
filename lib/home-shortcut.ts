import { Platform } from 'react-native'
import { t } from 'i18next'
import NoraViewModule from '@/modules/nora-view'
import { showToast } from '@/lib/toast'
import { getUserAgent } from '@/lib/useragent'
import { getFeedTimelineId, isFeedTabUrl } from '@/lib/feed-tab'
import { getTimeline, timelineEmoji } from '@/states/watch'
import type { Tab } from '@/states/tabs'

const getHost = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

// Only Android exposes a way to pin a shortcut from inside the app; iOS has no API for
// it, and the desktop build has no launcher to pin to.
export function canPinTabToHomeScreen(tab: Pick<Tab, 'url'>) {
  if (Platform.OS !== 'android' || !tab.url) {
    return false
  }
  try {
    return NoraViewModule.isPinShortcutSupported?.() ?? false
  } catch {
    return false
  }
}

type PinnableTab = Pick<Tab, 'id' | 'url' | 'title' | 'icon' | 'manifest' | 'profile' | 'desktopMode'>

function pinPage(tab: PinnableTab) {
  return NoraViewModule.pinTabShortcut?.(
    tab.id,
    tab.url,
    tab.title?.trim() || getHost(tab.url) || tab.url,
    tab.icon ?? null,
    tab.manifest ?? null,
    tab.profile || 'default',
    getUserAgent('android', tab.desktopMode),
  )
}

function pinFeed(url: string) {
  const timelineId = getFeedTimelineId(url)
  return NoraViewModule.pinFeedShortcut?.(url, getTimeline(timelineId)?.name || t('feed.label'), timelineEmoji(timelineId))
}

export async function pinTabToHomeScreen(tab: PinnableTab) {
  if (!tab.url) {
    return
  }

  try {
    const pinned = await (isFeedTabUrl(tab.url) ? pinFeed(tab.url) : pinPage(tab))
    // A launcher can refuse the request outright (some OEM launchers do), and the system
    // dialog itself is not confirmed here -- so only report the request being accepted.
    if (!pinned) {
      showToast(t('toast.addToHomeScreenFailed'))
    }
  } catch (e) {
    console.error(e)
    showToast(t('toast.addToHomeScreenFailed'))
  }
}
