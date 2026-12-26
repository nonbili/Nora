import { batch, observable, type Observable } from '@legendapp/state'
import { syncObservable } from '@legendapp/state/sync'
import { ObservablePersistMMKV } from '@legendapp/state/persist-plugins/mmkv'
import { genId, isWeb } from '@/lib/utils'
import { ui$ } from './ui'
import { settings$ } from './settings'
import { DECK_VIEW_ID, savedViews$ } from './saved-views'
import { getDefaultGroupName, getGroupedTabIds, sanitizeGroupTabIds, type TabGroupLayout } from '@/lib/tab-groups'
import { getSidebarItems, groupItemKey, tabItemKey } from '@/lib/sidebar-order'
import { tabGroups$ } from './tab-groups'
import { sortBy } from 'es-toolkit'
import {
  consumeChildBackTarget,
  getChildBackTarget,
  invalidateChildBackTargetOnUserSwitch,
  pruneChildBackParentByTabId,
  pruneRecentTabIds,
  resolveCloseTarget,
  shouldTabStartDormant,
  updateRecentTabIds,
  type ChildBackParentByTabId,
} from '@/lib/tab-behavior'
import { removeTrackingParams } from '@/lib/url'
import { wantsDesktopSite } from '@/lib/desktop-site'
import { isFeedTabUrl } from '@/lib/feed-tab'
import { autoProfiles$ } from './auto-profiles'
import { isAnonymousProfile } from '@/lib/anonymous'
import {
  AUTO_PROFILE_ID,
  getSiteFromProfileId,
  getSiteProfileId,
  isSiteProfileId,
  type ProfileMode,
} from '@/lib/site-profile'

export interface Tab {
  id: string
  url: string
  title?: string
  icon?: string
  manifest?: string
  isLoading?: boolean
  isPaused?: boolean
  // Set on cold start for every restored tab except the active one: the webview is not
  // mounted, so the active tab gets the network and renderer to itself. Cleared when the
  // tab is shown or, on desktop, by wakeDormantTabs() once the active tab has finished loading.
  isDormant?: boolean
  desktopMode?: boolean
  profile?: string
  profileMode?: ProfileMode
  backToNewTab?: boolean
}

export interface ClosedTab extends Tab {
  closedAt: number
  groupId?: string | null
  groupName?: string
  groupLayout?: TabGroupLayout
  // Slot count at close time, so a rebuilt split group keeps its empty panes.
  groupSlotCount?: number
  groupSlotIndex?: number
  // Shared by tabs closed in one action, so reopening restores them together.
  closedBatchId?: string
  precedingTabId?: string | null
}

interface Store {
  tabs: Tab[]
  activeTabIndex: number
  orders: Record<string, number>
  recentlyClosedTabs: ClosedTab[]

  currentTab: () => Tab | undefined
  // currentUrl: () => string

  openTab: (url: string, options?: OpenTabOptions) => string | undefined
  reorderTabs: (orderedIds: string[]) => void
  duplicateTab: (tabId: string) => string | undefined
  setTabProfile: (tabId: string, profileId: string) => void
  closeTab: (index: number) => void
  closeTabsByIds: (tabIds: string[]) => void
  /** Returns what undoes it, unless there was nothing but blank tabs. */
  closeAll: () => (() => void) | undefined
  deleteProfileData: (profileId: string) => void
  reopenClosedTab: (tabId: string) => string | undefined
  reopenClosedTabBatch: (tabId: string) => string | undefined
  removeClosedTab: (tabId: string) => void
  clearRecentlyClosedTabs: () => void
  updateTabUrl: (url: string, index?: number) => void
  setTabLoading: (loading: boolean, index?: number) => void
  setTabPaused: (paused: boolean, index?: number) => void
  wakeDormantTabs: () => void
  setActiveTabIndex: (index: number, reason?: TabActivationReason) => void
  setActiveTabById: (tabId: string, reason?: TabActivationReason) => void
  handleBackPress: () => boolean
}

let lastOpenedUrl = ''
let recentTabIds: string[] = []
let dormantWakeTimer: ReturnType<typeof setTimeout> | null = null
// If the active tab never reports a finished load (offline, a hung page, a URL the
// webview silently drops), the background tabs must still come back on their own.
const DORMANT_WAKE_FALLBACK_DELAY = 10000
let childBackParentByTabId: ChildBackParentByTabId = {}
const MAX_RECENTLY_CLOSED_TABS = 10

const findGroupForTab = (tabId: string) => {
  const groups = tabGroups$.groups.get()
  for (const group of groups) {
    const slotIndex = group.tabIds.findIndex((currentTabId) => currentTabId === tabId)
    if (slotIndex !== -1) {
      return {
        groupId: group.id,
        groupName: group.name,
        groupLayout: group.layout,
        groupSlotCount: group.tabIds.length,
        groupSlotIndex: slotIndex,
      }
    }
  }
  return undefined
}

const restoreTabOrder = (tabId: string, precedingTabId?: string | null) => {
  const orderedTabIds = getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get())
  const withoutTab = orderedTabIds.filter((id) => id !== tabId)
  // No preceding tab means it sat at the very front of the list.
  if (precedingTabId == null) {
    const nextOrder = [tabId, ...withoutTab]
    tabs$.orders.set(Object.fromEntries(nextOrder.map((id, index) => [id, index])))
    return
  }
  const precedingIndex = withoutTab.indexOf(precedingTabId)
  // Preceding tab is gone; leave the reopened tab at the end (default).
  if (precedingIndex === -1) {
    return
  }
  const insertIndex = precedingIndex + 1
  const nextOrder = [...withoutTab.slice(0, insertIndex), tabId, ...withoutTab.slice(insertIndex)]
  tabs$.orders.set(Object.fromEntries(nextOrder.map((id, index) => [id, index])))
}

// The sidebar keeps an order of its own, and a reopened tab comes back under a new id, so
// restoring `orders` alone leaves it at the bottom of the list -- where the next sidebar
// drag would write it back over the order just restored.
const restoreSidebarOrder = (tabId: string, precedingTabId?: string | null) => {
  const storedOrder = tabGroups$.sidebarOrder.get()
  // Nothing has been reordered yet, so the list follows `orders`, which is already right.
  if (!storedOrder.length) {
    return
  }

  const groups = tabGroups$.groups.get()
  const groupedTabIds = getGroupedTabIds(groups)
  const ungroupedTabIds = getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get()).filter(
    (currentTabId) => !groupedTabIds.has(currentTabId),
  )
  const key = tabItemKey(tabId)
  const keys = getSidebarItems(ungroupedTabIds, groups.map((group) => group.id), storedOrder).map((item) => item.key)
  const without = keys.filter((currentKey) => currentKey !== key)

  if (precedingTabId == null) {
    tabGroups$.setSidebarOrder([key, ...without])
    return
  }

  // The tab it followed may since have joined a group, and then the group is the item it
  // sits behind in the list.
  const precedingGroupId = findGroupForTab(precedingTabId)?.groupId
  const precedingIndex = without.indexOf(precedingGroupId ? groupItemKey(precedingGroupId) : tabItemKey(precedingTabId))
  // Whatever it followed is gone from the list; leave it at the end, as the tab order does.
  if (precedingIndex === -1) {
    return
  }

  const insertIndex = precedingIndex + 1
  tabGroups$.setSidebarOrder([...without.slice(0, insertIndex), key, ...without.slice(insertIndex)])
}

// Trim to the cap without cutting a batch in half: a half-kept batch would reopen a
// group with tabs missing, so the newest batch is allowed to overflow the limit.
const trimClosedTabHistory = (history: ClosedTab[]) => {
  if (history.length <= MAX_RECENTLY_CLOSED_TABS) {
    return history
  }
  let cutIndex = MAX_RECENTLY_CLOSED_TABS
  const cutBatchId = history[cutIndex - 1]?.closedBatchId
  if (cutBatchId) {
    while (cutIndex < history.length && history[cutIndex].closedBatchId === cutBatchId) {
      cutIndex += 1
    }
  }
  return history.slice(0, cutIndex)
}

const pushRecentlyClosedTabs = (closedTabs: Tab[], closedBatchId?: string) => {
  const orderedTabIds = getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get())
  const nextClosedTabs = closedTabs
    .filter((tab): tab is Tab => tab != null && Boolean(tab.url))
    .map((tab) => {
      const groupInfo = findGroupForTab(tab.id)
      const orderIndex = orderedTabIds.indexOf(tab.id)
      const precedingTabId = orderIndex > 0 ? orderedTabIds[orderIndex - 1] : null
      return { ...tab, closedAt: Date.now(), ...groupInfo, closedBatchId, precedingTabId }
    })

  if (!nextClosedTabs.length) {
    return
  }

  const history = tabs$.recentlyClosedTabs.get()
  const nextHistory = [...nextClosedTabs.reverse(), ...history]
  tabs$.recentlyClosedTabs.set(trimClosedTabHistory(nextHistory))
}

export type OpenTabOptions = {
  parentTabId?: string
  profile?: string
  profileMode?: ProfileMode
  source?: 'manual' | 'child' | 'shared' | 'reuse'
}

export type TabActivationReason = 'user' | 'open' | 'close' | 'back' | 'system'

export const getOrderedTabIds = (tabs: Pick<Tab, 'id'>[], orders: Record<string, number>) => {
  const existingIds = new Set(tabs.map((tab) => tab.id))
  const orderedIds = sortBy(Object.entries(orders), [(entry) => entry[1]])
    .map(([tabId]) => tabId)
    .filter((tabId) => existingIds.has(tabId))

  for (const tab of tabs) {
    if (!(tab.id in orders)) {
      orderedIds.push(tab.id)
    }
  }

  return orderedIds
}

export const sortTabsByOrder = <T extends Pick<Tab, 'id'>>(tabs: T[], orders: Record<string, number>) => {
  const tabById = new Map(tabs.map((tab) => [tab.id, tab]))
  return getOrderedTabIds(tabs, orders)
    .map((tabId) => tabById.get(tabId))
    .filter((tab): tab is T => tab != null)
}

const getActiveTabId = () => {
  const index = tabs$.activeTabIndex.get()
  return tabs$.tabs[index]?.id.get()
}

const syncRuntimeTabMetadata = () => {
  const existingTabIds = tabs$.tabs.get().map((tab) => tab.id)
  recentTabIds = pruneRecentTabIds(recentTabIds, existingTabIds)
  childBackParentByTabId = pruneChildBackParentByTabId(childBackParentByTabId, existingTabIds)
}

const getClosePreferredTabIds = (availableTabIds: string[]) => {
  const activeViewId = savedViews$.activeViewId.get()
  if (activeViewId === DECK_VIEW_ID) {
    return undefined
  }

  const activeView = savedViews$.savedViews.get().find((view) => view.id === activeViewId)
  if (!activeView) {
    return undefined
  }

  const availableTabIdSet = new Set(availableTabIds)
  return activeView.slotTabIds.filter((tabId): tabId is string => typeof tabId === 'string' && availableTabIdSet.has(tabId))
}

const recordAutoProfile = (profileId?: string) => {
  const site = getSiteFromProfileId(profileId)
  if (site) {
    autoProfiles$.recordProfile(profileId!, site)
  }
}

const resolveOpenProfile = (url: string, options?: OpenTabOptions): Pick<Tab, 'profile' | 'profileMode'> => {
  const oneProfilePerSite = settings$.oneProfilePerSite.get()
  const tabs = tabs$.tabs.get()
  const parentTab = options?.parentTabId ? tabs.find((tab) => tab.id === options.parentTabId) : undefined
  const requestedAuto = options?.profile === AUTO_PROFILE_ID || options?.profileMode === 'auto'
  const requestedProfile = requestedAuto ? undefined : options?.profile
  const fallbackProfile = requestedProfile || ui$.lastSelectedProfileId.get() || 'default'
  // The feed tab has no site of its own: what it opens takes the profile of its own site.
  const inheritsParentProfile = options?.source === 'child' && parentTab?.profile && !isFeedTabUrl(parentTab.url)

  if (!oneProfilePerSite) {
    // A link opens in the profile of the tab it came from, not whichever profile was chosen last.
    const profile = requestedProfile || (inheritsParentProfile ? parentTab.profile : undefined) || fallbackProfile
    return { profile, profileMode: 'manual' }
  }

  if (inheritsParentProfile) {
    recordAutoProfile(parentTab.profile)
    return {
      profile: parentTab.profile,
      profileMode: parentTab.profileMode || (isSiteProfileId(parentTab.profile) ? 'auto' : 'manual'),
    }
  }

  // Asking for the profile a site has to itself is no choice against the automatic one.
  const profileMode: ProfileMode = requestedProfile && requestedProfile !== getSiteProfileId(url) ? 'manual' : 'auto'
  if (profileMode === 'auto') {
    const siteProfile = getSiteProfileId(url)
    if (siteProfile) {
      recordAutoProfile(siteProfile)
      return { profile: siteProfile, profileMode: 'auto' }
    }
    return { profile: fallbackProfile, profileMode: 'auto' }
  }

  return { profile: fallbackProfile, profileMode: 'manual' }
}

const shouldResolveTabUrlAsAutoProfile = (tab: Tab) => {
  if (!settings$.oneProfilePerSite.get()) {
    return false
  }
  if (tab.profileMode === 'manual') {
    return false
  }
  if (tab.profileMode === 'auto' || isSiteProfileId(tab.profile)) {
    return true
  }
  return !tab.profile || tab.profile === 'default'
}

const setActiveTabIndexInternal = (index: number, reason: TabActivationReason = 'user') => {
  const tabs = tabs$.tabs.get()
  if (index < 0 || index >= tabs.length) {
    return
  }

  const activeIndex = tabs$.activeTabIndex.get()
  const previousTabId = tabs[activeIndex]?.id
  const nextTabId = tabs[index]?.id
  if (!nextTabId) {
    return
  }

  if (reason === 'user') {
    childBackParentByTabId = invalidateChildBackTargetOnUserSwitch(childBackParentByTabId, previousTabId, nextTabId)
  }

  const shouldTrackRecentTabs = reason === 'user' || reason === 'open' || reason === 'back'
  if (previousTabId !== nextTabId) {
    if (shouldTrackRecentTabs) {
      recentTabIds = updateRecentTabIds(recentTabIds, previousTabId, nextTabId)
    }
    ui$.activeCanGoBack.set(false)
  }

  // The desktop workspace only shows the active group's tabs and swaps any other active
  // tab back out, so the group has to follow the tab -- otherwise closing a tab, going
  // back, or jumping to a tab in another group lands on whatever that view shows first.
  const nextGroupId = findGroupForTab(nextTabId)?.groupId ?? null
  if (tabGroups$.activeGroupId.get() !== nextGroupId) {
    tabGroups$.setActiveGroup(nextGroupId)
  }

  // Visiting a dormant tab is the strongest possible signal that it should load now.
  if (tabs[index]?.isDormant) {
    tabs$.tabs[index].isDormant.set(false)
  }

  tabs$.activeTabIndex.set(index)
}

export const openDesktopTab = (url: string, options?: OpenTabOptions) =>
  tabs$.openTab(url, options) as string | undefined

export const tabs$: Observable<Store> = observable<Store>({
  tabs: [],
  activeTabIndex: 0,
  orders: {},
  reorderTabs: (orderedIds) => {
    const currentIds = getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get())
    const existingIds = new Set(currentIds)
    const nextIds = [...new Set(orderedIds.filter((id) => existingIds.has(id)))]
    const included = new Set(nextIds)
    nextIds.push(...currentIds.filter((id) => !included.has(id)))
    tabs$.orders.set(Object.fromEntries(nextIds.map((id, index) => [id, index])))
  },
  recentlyClosedTabs: [],

  currentTab: (): Tab | undefined => {
    const index = tabs$.activeTabIndex.get()
    if (index < 0 || index >= tabs$.tabs.length) return undefined
    return tabs$.tabs[index].get()
  },
  // currentUrl: (): string => tabs$.tabs[tabs$.activeTabIndex.get()].get()?.url,

  openTab: (url, options): string | undefined => {
    const cleaned = removeTrackingParams(url.replace('nora://', 'https://'))
    if (cleaned && cleaned === lastOpenedUrl) {
      return undefined
    }
    lastOpenedUrl = cleaned
    setTimeout(() => {
      lastOpenedUrl = ''
    }, 1000)

    // Each feed tab can show a timeline of its own.
    if (settings$.oneTabPerSite.get() && !isFeedTabUrl(url)) {
      try {
        const newUrl = new URL(url)
        if (newUrl.hostname) {
          const tabs = tabs$.tabs.get()
          const existingTabIndex = tabs.findIndex((t) => {
            try {
              const tabUrl = new URL(t.url)
              return tabUrl.hostname === newUrl.hostname &&
                (!options?.profile || options.profile === AUTO_PROFILE_ID || (t.profile || 'default') === options.profile) &&
                // A link from a tab of another profile is not taken into the Anonymous one, which has no account
                // and hides things: it is only reused by a link that asked for that profile.
                (!isAnonymousProfile(t.profile) || options?.profile === t.profile)
            } catch {
              return false
            }
          })

          if (existingTabIndex !== -1) {
            tabs$.setActiveTabIndex(existingTabIndex, 'open')
            const existingTab = tabs[existingTabIndex]
            if (existingTab && options?.source === 'child' && options.parentTabId && options.parentTabId !== existingTab.id) {
              childBackParentByTabId[existingTab.id] = options.parentTabId
            }
            // A tab matched by the profile asked for stays in it.
            const matchedProfile = options?.profile && options.profile !== AUTO_PROFILE_ID
            if (
              existingTab &&
              !matchedProfile &&
              options?.source !== 'child' &&
              shouldResolveTabUrlAsAutoProfile(existingTab)
            ) {
              const siteProfile = getSiteProfileId(url)
              if (siteProfile) {
                recordAutoProfile(siteProfile)
                tabs$.tabs[existingTabIndex].profile.set(siteProfile)
                tabs$.tabs[existingTabIndex].profileMode.set('auto')
              }
            }
            if (wantsDesktopSite(url)) {
              tabs$.tabs[existingTabIndex].desktopMode.set(true)
            }
            tabs$.tabs[existingTabIndex].url.set(url)
            tabs$.tabs[existingTabIndex].isLoading.set(Boolean(url))
            return tabs$.tabs[existingTabIndex].id.get()
          }
        }
      } catch {
        // ignore
      }
    }

    const profile = resolveOpenProfile(cleaned || url, options)
    const tab: Tab = {
      id: genId(),
      url,
      isLoading: Boolean(url) && !isFeedTabUrl(url),
      ...profile,
      backToNewTab: !url,
      ...(wantsDesktopSite(url) ? { desktopMode: true } : {}),
    }
    tabs$.tabs.push(tab)
    if (options?.source === 'child' && options.parentTabId && options.parentTabId !== tab.id) {
      childBackParentByTabId[tab.id] = options.parentTabId
    }
    tabs$.setActiveTabIndex(tabs$.tabs.length - 1, 'open')
    return tab.id
  },

  closeTab: (index) => {
    const tabs = tabs$.tabs.get()
    const closedTab = tabs[index]
    const tabId = closedTab?.id
    if (!tabId) {
      return
    }

    const activeIndex = tabs$.activeTabIndex.get()
    const activeTabId = tabs[activeIndex]?.id
    const remainingTabIds = tabs.filter((_, tabIndex) => tabIndex !== index).map((tab) => tab.id)
    const adjacentTabId = tabs[index + 1]?.id || tabs[index - 1]?.id
    const preferredTabIds = getClosePreferredTabIds(remainingTabIds)
    const nextActiveTabId = resolveCloseTarget({
      activeTabId,
      closingTabId: tabId,
      recentTabIds,
      availableTabIds: remainingTabIds,
      preferredTabIds,
      adjacentTabId,
    })

    pushRecentlyClosedTabs(closedTab ? [closedTab] : [])
    tabs$.tabs.splice(index, 1)
    if (tabId in tabs$.orders.get()) {
      tabs$.orders[tabId].delete()
    }
    savedViews$.cleanupClosedTabIds([tabId])
    tabGroups$.cleanupClosedTabIds([tabId])
    syncRuntimeTabMetadata()

    const remainingTabs = tabs$.tabs.get()
    if (!remainingTabs.length) {
      tabs$.activeTabIndex.set(0)
      ui$.activeCanGoBack.set(false)
      return
    }

    if (activeTabId && nextActiveTabId === activeTabId) {
      const nextIndex = remainingTabs.findIndex((tab) => tab.id === activeTabId)
      if (nextIndex !== -1) {
        tabs$.activeTabIndex.set(nextIndex)
        return
      }
    }

    tabs$.setActiveTabById(nextActiveTabId || remainingTabs[0].id, 'close')
  },

  closeTabsByIds: (tabIds) => {
    const closingTabIds = new Set(tabIds)
    if (!closingTabIds.size) {
      return
    }

    const tabs = tabs$.tabs.get()
    const closedTabs = tabs.filter((tab) => closingTabIds.has(tab.id))
    if (!closedTabs.length) {
      return
    }

    const activeTabId = tabs[tabs$.activeTabIndex.get()]?.id
    const remainingTabs = tabs.filter((tab) => !closingTabIds.has(tab.id))
    const remainingTabIds = remainingTabs.map((tab) => tab.id)
    const firstClosedIndex = tabs.findIndex((tab) => closingTabIds.has(tab.id))
    const lastClosedIndex = tabs.findLastIndex((tab) => closingTabIds.has(tab.id))
    const adjacentTabId =
      tabs.slice(lastClosedIndex + 1).find((tab) => !closingTabIds.has(tab.id))?.id ||
      tabs
        .slice(0, firstClosedIndex)
        .findLast((tab) => !closingTabIds.has(tab.id))?.id
    const nextActiveTabId =
      activeTabId && closingTabIds.has(activeTabId)
        ? resolveCloseTarget({
            activeTabId,
            closingTabId: activeTabId,
            recentTabIds,
            availableTabIds: remainingTabIds,
            preferredTabIds: getClosePreferredTabIds(remainingTabIds),
            adjacentTabId,
          })
        : activeTabId

    // Tag the batch so reopening any of them restores the whole group at once.
    pushRecentlyClosedTabs(closedTabs, closedTabs.length > 1 ? genId() : undefined)
    batch(() => {
      tabs$.tabs.set(remainingTabs)
      const orders = tabs$.orders.get()
      const nextOrders = Object.fromEntries(
        Object.entries(orders).filter(([tabId]) => !closingTabIds.has(tabId)),
      )
      tabs$.orders.set(nextOrders)
    })
    const closedTabIds = closedTabs.map((tab) => tab.id)
    savedViews$.cleanupClosedTabIds(closedTabIds)
    tabGroups$.cleanupClosedTabIds(closedTabIds)
    syncRuntimeTabMetadata()

    if (!remainingTabs.length) {
      tabs$.activeTabIndex.set(0)
      ui$.activeCanGoBack.set(false)
      return
    }

    tabs$.setActiveTabById(nextActiveTabId || remainingTabs[0].id, 'close')
  },

  closeAll: () => {
    const closedTabs = tabs$.tabs.get()
    const closedTabIds = closedTabs.map((tab) => tab.id)
    const activeTabId = getActiveTabId()
    const reopenTabIds = getOrderedTabIds(closedTabs, tabs$.orders.get()).filter((tabId) =>
      closedTabs.some((tab) => tab.id === tabId && tab.url),
    )
    pushRecentlyClosedTabs(closedTabs, reopenTabIds.length > 1 ? genId() : undefined)
    const blankTabId = genId()
    tabs$.assign({ tabs: [{ id: blankTabId, url: '' }], activeTabIndex: 0 })
    recentTabIds = []
    childBackParentByTabId = {}
    ui$.activeCanGoBack.set(false)
    savedViews$.cleanupClosedTabIds(closedTabIds)
    tabGroups$.cleanupClosedTabIds(closedTabIds)
    if (!reopenTabIds.length) return undefined

    return () => {
      batch(() => {
        let shownTabId: string | undefined
        const reopenedTabIds = new Set<string>()
        for (const tabId of reopenTabIds) {
          const reopenedTabId = tabs$.reopenClosedTab(tabId)
          if (!reopenedTabId) continue
          reopenedTabIds.add(reopenedTabId)
          if (tabId === activeTabId || !shownTabId) shownTabId = reopenedTabId
        }
        if (!shownTabId) return
        // The new tab that took their place, unless it has been used since.
        const blankIndex = tabs$.tabs.get().findIndex((tab) => tab.id === blankTabId && !tab.url)
        if (blankIndex !== -1) tabs$.closeTab(blankIndex)
        tabs$.setActiveTabById(shownTabId)
        // A phone loads each of the others when it is shown, as after a restart.
        if (isWeb) return
        tabs$.tabs.get().forEach((tab, index) => {
          if (tab.id === shownTabId || !reopenedTabIds.has(tab.id)) return
          tabs$.tabs[index].assign({ isDormant: true, isLoading: false })
        })
      })
    }
  },

  deleteProfileData: (profileId) => {
    if (!profileId) {
      return
    }

    const matchesProfile = (tabProfile: string | undefined) =>
      profileId === 'default' ? !tabProfile || tabProfile === 'default' : tabProfile === profileId

    const tabs = tabs$.tabs.get()
    const activeTabId = tabs[tabs$.activeTabIndex.get()]?.id
    const removedTabs = tabs.filter((tab) => matchesProfile(tab?.profile))
    const removedTabIds = removedTabs.map((tab) => tab.id)
    const nextRecentlyClosedTabs = tabs$.recentlyClosedTabs.get().filter((tab) => !matchesProfile(tab?.profile))

    if (!removedTabIds.length && nextRecentlyClosedTabs.length === tabs$.recentlyClosedTabs.get().length) {
      return
    }

    if (removedTabIds.length) {
      const removedTabIdSet = new Set(removedTabIds)
      const remainingTabs = tabs.filter((tab) => !matchesProfile(tab?.profile))
      const nextOrders = Object.fromEntries(Object.entries(tabs$.orders.get()).filter(([tabId]) => !removedTabIdSet.has(tabId)))

      tabs$.orders.set(nextOrders)
      tabs$.tabs.set(remainingTabs.length ? remainingTabs : [{ id: genId(), url: '' }])
      savedViews$.cleanupClosedTabIds(removedTabIds)
      tabGroups$.cleanupClosedTabIds(removedTabIds)
      syncRuntimeTabMetadata()

      const activeDeleted = activeTabId != null && removedTabIdSet.has(activeTabId)
      const nextTabs = tabs$.tabs.get()
      const nextActiveIndex = activeDeleted ? 0 : Math.max(0, nextTabs.findIndex((tab) => tab.id === activeTabId))
      tabs$.activeTabIndex.set(nextActiveIndex)
      if (activeDeleted) {
        ui$.webview.set(undefined)
        ui$.activeCanGoBack.set(false)
      }
    }

    tabs$.recentlyClosedTabs.set(nextRecentlyClosedTabs)
  },

  // The tab keeps its place and its url, and its page loads again in the other profile.
  setTabProfile: (tabId, profileId) => {
    const index = tabs$.tabs.get().findIndex((tab) => tab.id === tabId)
    if (index === -1) {
      return
    }
    const tab$ = tabs$.tabs[index]
    if (profileId === AUTO_PROFILE_ID) {
      const currentUrl = tab$.url.peek()
      tab$.profile.set((currentUrl && getSiteProfileId(currentUrl)) || 'default')
      tab$.profileMode.set('auto')
    } else {
      tab$.profile.set(profileId)
      tab$.profileMode.set('manual')
    }
  },

  duplicateTab: (tabId) => {
    const tabs = tabs$.tabs.get()
    const source = tabs.find((tab) => tab.id === tabId)
    if (!source) {
      return undefined
    }

    const duplicated: Tab = {
      ...source,
      id: genId(),
      isLoading: Boolean(source.url),
    }
    tabs$.tabs.push(duplicated)

    const orders = tabs$.orders.get()
    const sourceOrder = orders[tabId]
    if (typeof sourceOrder === 'number') {
      const nextOrders: Record<string, number> = {}
      Object.entries(orders).forEach(([id, order]) => {
        nextOrders[id] = order > sourceOrder ? order + 1 : order
      })
      nextOrders[duplicated.id] = sourceOrder + 1
      tabs$.orders.set(nextOrders)
    }

    const activeViewId = savedViews$.activeViewId.get()
    if (activeViewId && activeViewId !== DECK_VIEW_ID) {
      const viewIndex = savedViews$.savedViews.get().findIndex((view) => view?.id === activeViewId)
      if (viewIndex !== -1) {
        const view$ = savedViews$.savedViews[viewIndex]
        const layout = view$.layout.get()
        const slotTabIds = view$.slotTabIds.get()
        const sourceSlotIndex = slotTabIds.findIndex((slotTabId) => slotTabId === tabId)
        if (sourceSlotIndex !== -1) {
          if (layout === 'split-view') {
            view$.slotTabIds.splice(sourceSlotIndex + 1, 0, duplicated.id)
          } else {
            const emptySlotIndex = slotTabIds.findIndex((slotTabId) => !slotTabId)
            if (emptySlotIndex !== -1) {
              view$.slotTabIds[emptySlotIndex].set(duplicated.id)
            }
          }
        }
      }
    }
    const activeGroupId = tabGroups$.activeGroupId.get()
    if (activeGroupId) {
      const group = tabGroups$.groups.get().find((currentGroup) => currentGroup?.id === activeGroupId)
      const sourceSlotIndex = group?.tabIds.findIndex((slotTabId) => slotTabId === tabId) ?? -1
      if (group && sourceSlotIndex !== -1) {
        if (group.layout === 'grid-4') {
          const emptySlotIndex = group.tabIds.findIndex((slotTabId) => !slotTabId)
          if (emptySlotIndex !== -1) {
            tabGroups$.assignGroupSlot(group.id, emptySlotIndex, duplicated.id)
          }
        } else {
          tabGroups$.moveTabToGroup(duplicated.id, group.id, sourceSlotIndex + 1)
        }
      }
    }

    tabs$.setActiveTabIndex(tabs$.tabs.length - 1, 'open')
    return duplicated.id
  },

  reopenClosedTab: (tabId) => {
    const recentlyClosedTabs = tabs$.recentlyClosedTabs.get()
    const closedTab = recentlyClosedTabs.find((tab) => tab.id === tabId)
    if (!closedTab) {
      return undefined
    }

    tabs$.recentlyClosedTabs.set(recentlyClosedTabs.filter((tab) => tab.id !== tabId))
    const {
      id: _closedTabId,
      closedAt: _closedAt,
      closedBatchId: _closedBatchId,
      groupId,
      groupName,
      groupLayout,
      groupSlotCount,
      groupSlotIndex,
      precedingTabId,
      ...rest
    } = closedTab

    // The group may have been closed along with its tabs; rebuild it so the tab goes home.
    if (groupId && groupLayout && !tabGroups$.groups.get().some((group) => group?.id === groupId)) {
      tabGroups$.groups.set([
        ...tabGroups$.groups.get(),
        {
          id: groupId,
          name: groupName || getDefaultGroupName(tabGroups$.groups.get().length + 1),
          layout: groupLayout,
          tabIds:
            groupLayout === 'split-view' && groupSlotCount
              ? Array.from({ length: groupSlotCount }, () => null)
              : sanitizeGroupTabIds(groupLayout, []),
        },
      ])
      tabGroups$.setActiveGroup(groupId)
    }
    const reopenedTab: Tab = { ...rest, id: genId(), isLoading: Boolean(rest.url) }
    tabs$.tabs.push(reopenedTab)

    if (groupId && tabGroups$.groups.get().some((group) => group?.id === groupId)) {
      const group = tabGroups$.groups.get().find((currentGroup) => currentGroup?.id === groupId)!
      const isSlotLayout = group.layout === 'grid-4' || group.layout === 'split-view'
      const targetSlot = !isSlotLayout
        ? -1
        : typeof groupSlotIndex === 'number' && groupSlotIndex >= 0 && groupSlotIndex < group.tabIds.length && !group.tabIds[groupSlotIndex]
          ? groupSlotIndex
          : group.tabIds.findIndex((slotTabId) => !slotTabId)
      if (targetSlot !== -1) {
        tabGroups$.assignGroupSlot(groupId, targetSlot, reopenedTab.id)
      } else if (group.layout !== 'grid-4') {
        tabGroups$.moveTabToGroup(reopenedTab.id, groupId, groupSlotIndex)
      }
    } else {
      restoreTabOrder(reopenedTab.id, precedingTabId)
      restoreSidebarOrder(reopenedTab.id, precedingTabId)
    }

    tabs$.setActiveTabIndex(tabs$.tabs.length - 1, 'open')
    return reopenedTab.id
  },

  reopenClosedTabBatch: (tabId) => {
    const closedTab = tabs$.recentlyClosedTabs.get().find((tab) => tab.id === tabId)
    if (!closedTab) {
      return undefined
    }
    if (!closedTab.closedBatchId) {
      return tabs$.reopenClosedTab(tabId)
    }

    // Oldest first, so the reopened tabs keep their original order.
    const batchTabIds = tabs$.recentlyClosedTabs
      .get()
      .filter((tab) => tab.closedBatchId === closedTab.closedBatchId)
      .map((tab) => tab.id)
      .reverse()

    let lastReopenedTabId: string | undefined
    for (const batchTabId of batchTabIds) {
      lastReopenedTabId = tabs$.reopenClosedTab(batchTabId) || lastReopenedTabId
    }
    return lastReopenedTabId
  },

  removeClosedTab: (tabId) => {
    const recentlyClosedTabs = tabs$.recentlyClosedTabs.get()
    const nextRecentlyClosedTabs = recentlyClosedTabs.filter((tab) => tab.id !== tabId)
    if (nextRecentlyClosedTabs.length !== recentlyClosedTabs.length) {
      tabs$.recentlyClosedTabs.set(nextRecentlyClosedTabs)
    }
  },

  clearRecentlyClosedTabs: () => {
    if (tabs$.recentlyClosedTabs.get().length) {
      tabs$.recentlyClosedTabs.set([])
    }
  },

  updateTabUrl: (url, index) => {
    if (!tabs$.tabs.length) {
      return tabs$.openTab(url)
    }
    const targetIndex = index ?? tabs$.activeTabIndex.get()
      const tab$ = tabs$.tabs[targetIndex]
    const tab = tab$.get()
    if (tab) {
      const previousUrl = tab$.url.get()
      if (url && shouldResolveTabUrlAsAutoProfile(tab)) {
        const siteProfile = getSiteProfileId(url)
        if (siteProfile) {
          recordAutoProfile(siteProfile)
          tab$.profile.set(siteProfile)
          tab$.profileMode.set('auto')
        }
      }
      // Set before the url, so the page is loaded with the desktop user agent.
      if (wantsDesktopSite(url)) {
        tab$.desktopMode.set(true)
      }
      tab$.url.set(url)
      tab$.isLoading.set(Boolean(url))
      tab$.isPaused.set(false)
      tab$.isDormant.set(false)
      if (!previousUrl && url) {
        tab$.backToNewTab.set(true)
      }
      if (!url) {
        tab$.title.set(undefined)
        tab$.icon.set(undefined)
      }
    }
  },

  setTabLoading: (loading, index) => {
    const targetIndex = index ?? tabs$.activeTabIndex.get()
    const tab$ = tabs$.tabs[targetIndex]
    if (tab$.get()) {
      tab$.isLoading.set(loading)
    }
  },

  setTabPaused: (paused, index) => {
    const targetIndex = index ?? tabs$.activeTabIndex.get()
    const tab$ = tabs$.tabs[targetIndex]
    if (tab$.get()) {
      tab$.isPaused.set(paused)
      if (paused) {
        tab$.isLoading.set(false)
      } else {
        tab$.isDormant.set(false)
      }
    }
  },

  wakeDormantTabs: () => {
    // Desktop loads them all, as sites notify from tabs in the background. A phone pauses those
    // anyway, so there each one waits, at no cost, until it is shown.
    if (!isWeb) return
    if (dormantWakeTimer) {
      clearTimeout(dormantWakeTimer)
      dormantWakeTimer = null
    }
    const tabs = tabs$.tabs.get()
    tabs.forEach((tab, index) => {
      if (tab?.isDormant) {
        tabs$.tabs[index].isDormant.set(false)
      }
    })
  },

  setActiveTabIndex: (index, reason = 'user') => {
    setActiveTabIndexInternal(index, reason)
  },

  setActiveTabById: (tabId, reason = 'user') => {
    const index = tabs$.tabs.get().findIndex((tab) => tab?.id === tabId)
    if (index !== -1) {
      setActiveTabIndexInternal(index, reason)
    }
  },

  handleBackPress: () => {
    const activeTabId = getActiveTabId()
    const webview = ui$.webview.get()
    const canGoBack = ui$.activeCanGoBack.get()
    if (canGoBack) {
      webview?.goBack?.()
      return true
    }

    const targetTabId = getChildBackTarget(
      childBackParentByTabId,
      activeTabId,
      canGoBack,
      tabs$.tabs.get().map((tab) => tab.id),
    )
    if (!targetTabId) {
      const activeIndex = tabs$.activeTabIndex.get()
      const activeTab = tabs$.tabs[activeIndex].get()
      if (activeTab?.url && activeTab.backToNewTab) {
        tabs$.updateTabUrl('', activeIndex)
        ui$.webview.set(undefined)
        ui$.activeCanGoBack.set(false)
        return true
      }
      return false
    }

    childBackParentByTabId = consumeChildBackTarget(childBackParentByTabId, activeTabId)
    const activeIndex = tabs$.tabs.get().findIndex((tab) => tab?.id === activeTabId)
    if (activeIndex === -1) {
      return false
    }

    const closedTab = tabs$.tabs[activeIndex].get()
    pushRecentlyClosedTabs(closedTab ? [closedTab] : [])
    tabs$.tabs.splice(activeIndex, 1)
    if (activeTabId && activeTabId in tabs$.orders.get()) {
      tabs$.orders[activeTabId].delete()
    }
    savedViews$.cleanupClosedTabIds(activeTabId ? [activeTabId] : [])
    tabGroups$.cleanupClosedTabIds(activeTabId ? [activeTabId] : [])
    syncRuntimeTabMetadata()
    ui$.webview.set(undefined)
    ui$.activeCanGoBack.set(false)

    const remainingTabs = tabs$.tabs.get()
    if (!remainingTabs.length) {
      tabs$.assign({ tabs: [{ id: genId(), url: '' }], activeTabIndex: 0 })
      return true
    }

    tabs$.setActiveTabById(targetTabId, 'back')
    return true
  },
})

type PersistedTabs = Pick<Store, 'tabs' | 'activeTabIndex' | 'orders' | 'recentlyClosedTabs'>

// Exported so the cold-start tests can drive a restore directly: bun shares one module
// registry across test files, so seeding MMKV before importing this module only works for
// whichever file happens to import it first.
export const restoreTabsState = <T extends PersistedTabs>(data: T): T => {
  if (data?.tabs) {
    const seenIds = new Set<string>()
    data.tabs = data.tabs
      .filter((tab) => tab != null)
      .map((tab) => {
        if (!tab.id || seenIds.has(tab.id)) {
          tab.id = genId()
        }
        tab.isLoading = false
        if (isSiteProfileId(tab.profile)) {
          tab.profileMode = 'auto'
          recordAutoProfile(tab.profile)
        } else if (tab.profileMode !== 'auto' && tab.profileMode !== 'manual') {
          tab.profileMode = undefined
        }
        tab.backToNewTab = Boolean(tab.backToNewTab || !tab.url)
        seenIds.add(tab.id)
        return tab
      })
    if (!data.tabs.length) {
      data.tabs = [{ id: genId(), url: '' }]
    }
    if (typeof data.activeTabIndex !== 'number' || data.activeTabIndex < 0) {
      data.activeTabIndex = 0
    }
    if (data.activeTabIndex >= data.tabs.length) {
      data.activeTabIndex = data.tabs.length - 1
    }

    // Restore lazily: only the active tab mounts a webview now, the rest wait to be
    // shown (or, on desktop, for wakeDormantTabs()). The flag is recomputed
    // from scratch on every hydrate, so a persisted value never leaks across starts.
    data.tabs.forEach((tab, index) => {
      tab.isDormant = shouldTabStartDormant(data.tabs, data.activeTabIndex, index, !isWeb)
    })
    if (isWeb && data.tabs.some((tab) => tab.isDormant)) {
      if (dormantWakeTimer) {
        clearTimeout(dormantWakeTimer)
      }
      dormantWakeTimer = setTimeout(() => tabs$.wakeDormantTabs(), DORMANT_WAKE_FALLBACK_DELAY)
    }
  }
  if (data?.recentlyClosedTabs) {
    data.recentlyClosedTabs = data.recentlyClosedTabs
      .filter((tab): tab is ClosedTab => tab != null && typeof tab.url === 'string')
      .map((tab) => ({
        ...tab,
        id: tab.id || genId(),
        closedAt: typeof tab.closedAt === 'number' ? tab.closedAt : Date.now(),
      }))
    data.recentlyClosedTabs = trimClosedTabHistory(data.recentlyClosedTabs)
  }
  return data
}

syncObservable(tabs$, {
  persist: {
    name: 'tabs',
    plugin: ObservablePersistMMKV,
    transform: {
      load: restoreTabsState,
    },
  },
})
