import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest, mock } from 'bun:test'

// Desktop wakes the restored tabs by itself; phones wait until each is shown.
const utils = { ...(await import('@/lib/utils')) }
const setDesktop = (isWeb: boolean) => mock.module('@/lib/utils', () => ({ ...utils, isWeb }))
setDesktop(true)
const { getOrderedTabIds, restoreTabsState, tabs$ } = await import('./tabs')
const { tabGroups$ } = await import('./tab-groups')

// bun shares one module registry across test files, so this module may already have
// hydrated (and been mutated) by the time this file runs. Drive the cold-start restore
// explicitly instead of relying on import-time hydration from a seeded MMKV payload.
const dormancy = () => tabs$.tabs.get().map((tab) => Boolean(tab.isDormant))

beforeAll(() => {
  jest.useFakeTimers()
  // The restore arms the dormant-wake fallback timer, so fake timers go in first.
  const restored = restoreTabsState({
    tabs: [
      { id: 'tab-a', url: 'https://a.test' },
      { id: 'tab-b', url: 'https://b.test', isDormant: true, isLoading: true },
      { id: 'tab-c', url: 'https://c.test' },
    ],
    activeTabIndex: 1,
    orders: { 'tab-a': 0, 'tab-b': 1, 'tab-c': 2 },
    recentlyClosedTabs: [],
  })
  tabs$.tabs.set(restored.tabs)
  tabs$.orders.set(restored.orders)
  tabs$.recentlyClosedTabs.set(restored.recentlyClosedTabs)
  tabs$.activeTabIndex.set(restored.activeTabIndex)
})

afterAll(() => {
  jest.useRealTimers()
  setDesktop(utils.isWeb)
})

describe('cold-start restore', () => {
  // Ordered: the fallback timer can only fire once, so the tests that depend on it
  // still being armed run before the one that advances it.
  it('mounts only the active tab and holds the restored siblings back', () => {
    expect(tabs$.activeTabIndex.get()).toBe(1)
    expect(dormancy()).toEqual([true, false, true])
  })

  it('does not resurrect a stale persisted flag on the active tab', () => {
    expect(tabs$.tabs[1].isDormant.get()).toBe(false)
    expect(tabs$.tabs[1].isLoading.get()).toBe(false)
  })

  it('wakes a tab the user switches to, and only that tab', () => {
    tabs$.setActiveTabById('tab-c')

    expect(dormancy()).toEqual([true, false, false])
  })

  it('wakes the tabs still held back when the active tab never finishes loading', () => {
    jest.advanceTimersByTime(11000)

    expect(dormancy()).toEqual([false, false, false])
  })

  it('wakes every dormant tab once the active tab reports a finished load', () => {
    // What NoraTab's setTabLoading(false) does on the active tab.
    tabs$.tabs[0].isDormant.set(true)
    tabs$.tabs[2].isDormant.set(true)

    tabs$.wakeDormantTabs()

    expect(dormancy()).toEqual([false, false, false])
  })

  it('leaves the tabs of a phone alone until they are shown', () => {
    setDesktop(false)
    try {
      tabs$.tabs[0].isDormant.set(true)
      tabs$.wakeDormantTabs()
      expect(dormancy()).toEqual([true, false, false])
      tabs$.setActiveTabById('tab-a')
      expect(dormancy()).toEqual([false, false, false])
    } finally {
      setDesktop(true)
    }
  })

  it('keeps a woken tab loaded across a navigation and a pause round trip', () => {
    tabs$.tabs[0].isDormant.set(true)
    tabs$.updateTabUrl('https://moved.test', 0)
    expect(tabs$.tabs[0].isDormant.get()).toBe(false)

    tabs$.tabs[0].isDormant.set(true)
    tabs$.setTabPaused(true, 0)
    tabs$.setTabPaused(false, 0)
    expect(tabs$.tabs[0].isDormant.get()).toBe(false)
  })
})

it('opens a child in its supplied profile even with one tab per site enabled', async () => {
  const { settings$ } = await import('./settings')
  const { ui$ } = await import('./ui')
  const previousTabs = tabs$.tabs.get()
  const previousIndex = tabs$.activeTabIndex.get()
  const previousOneTab = settings$.oneTabPerSite.get()
  const previousOneProfile = settings$.oneProfilePerSite.get()
  const previousProfile = ui$.lastSelectedProfileId.get()
  try {
    settings$.oneTabPerSite.set(true)
    settings$.oneProfilePerSite.set(false)
    ui$.lastSelectedProfileId.set('other')
    tabs$.tabs.set([
      { id: 'source', url: 'https://source.test', profile: 'work' },
      { id: 'other', url: 'https://target.test', profile: 'other' },
    ])
    tabs$.activeTabIndex.set(1)
    const id = tabs$.openTab('https://target.test/image-link', {
      parentTabId: 'source', profile: 'work', source: 'child',
    })
    expect(id).not.toBe('other')
    expect(tabs$.tabs.get().find((tab) => tab.id === id)?.profile).toBe('work')
    expect(tabs$.tabs.get().find((tab) => tab.id === 'other')?.url).toBe('https://target.test')
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.activeTabIndex.set(previousIndex)
    settings$.oneTabPerSite.set(previousOneTab)
    settings$.oneProfilePerSite.set(previousOneProfile)
    ui$.lastSelectedProfileId.set(previousProfile)
  }
})

it('opens a child in the profile of its parent tab, not the last chosen one', async () => {
  const { settings$ } = await import('./settings')
  const { ui$ } = await import('./ui')
  const previousTabs = tabs$.tabs.get()
  const previousIndex = tabs$.activeTabIndex.get()
  const previousOneTab = settings$.oneTabPerSite.get()
  const previousOneProfile = settings$.oneProfilePerSite.get()
  const previousProfile = ui$.lastSelectedProfileId.get()
  try {
    settings$.oneTabPerSite.set(false)
    settings$.oneProfilePerSite.set(false)
    ui$.lastSelectedProfileId.set('other')
    tabs$.tabs.set([{ id: 'source', url: 'https://source.test', profile: 'work' }])
    tabs$.activeTabIndex.set(0)
    const id = tabs$.openTab('https://target.test/post', { parentTabId: 'source', source: 'child' })
    expect(tabs$.tabs.get().find((tab) => tab.id === id)?.profile).toBe('work')

    // A tab the user opens still takes the last chosen profile.
    const manual = tabs$.openTab('https://manual.test')
    expect(tabs$.tabs.get().find((tab) => tab.id === manual)?.profile).toBe('other')
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.activeTabIndex.set(previousIndex)
    settings$.oneTabPerSite.set(previousOneTab)
    settings$.oneProfilePerSite.set(previousOneProfile)
    ui$.lastSelectedProfileId.set(previousProfile)
  }
})

it('keeps the profile asked for when reusing a tab with one profile per site', async () => {
  const { settings$ } = await import('./settings')
  const previousTabs = tabs$.tabs.get()
  const previousIndex = tabs$.activeTabIndex.get()
  const previousOneTab = settings$.oneTabPerSite.get()
  const previousOneProfile = settings$.oneProfilePerSite.get()
  try {
    settings$.oneTabPerSite.set(true)
    settings$.oneProfilePerSite.set(true)
    tabs$.tabs.set([{ id: 'ig', url: 'https://www.instagram.com/', profile: 'default' }])
    tabs$.activeTabIndex.set(0)
    const url = 'https://www.instagram.com/direct/t/1/'
    expect(tabs$.openTab(url, { profile: 'default', source: 'shared' })).toBe('ig')
    expect(tabs$.tabs.get()).toHaveLength(1)
    expect(tabs$.tabs[0].url.get()).toBe(url)
    expect(tabs$.tabs[0].profile.get()).toBe('default')
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.activeTabIndex.set(previousIndex)
    settings$.oneTabPerSite.set(previousOneTab)
    settings$.oneProfilePerSite.set(previousOneProfile)
  }
})

it("keeps a tab opened in its site's own profile automatic", async () => {
  const { settings$ } = await import('./settings')
  const previousTabs = tabs$.tabs.get()
  const previousIndex = tabs$.activeTabIndex.get()
  const previousOneTab = settings$.oneTabPerSite.get()
  const previousOneProfile = settings$.oneProfilePerSite.get()
  try {
    settings$.oneTabPerSite.set(false)
    settings$.oneProfilePerSite.set(true)
    const open = (url: string, profile: string) => {
      const id = tabs$.openTab(url, { profile, source: 'shared' })
      const tab = tabs$.tabs.get().find((t) => t.id === id)
      return [tab?.profile, tab?.profileMode]
    }
    expect(open('https://www.instagram.com/p/auto/', 'site:instagram.com')).toEqual(['site:instagram.com', 'auto'])
    expect(open('https://www.instagram.com/p/manual/', 'work')).toEqual(['work', 'manual'])
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.activeTabIndex.set(previousIndex)
    settings$.oneTabPerSite.set(previousOneTab)
    settings$.oneProfilePerSite.set(previousOneProfile)
  }
})

it('reopens a tab in another profile in its place', () => {
  const previousTabs = tabs$.tabs.get()
  try {
    tabs$.tabs.set([
      { id: 'first', url: 'https://first.test', profile: 'default' },
      { id: 'second', url: 'https://second.test', profile: 'work', profileMode: 'manual' },
    ])
    tabs$.setTabProfile('second', 'other')
    expect(tabs$.tabs.get().map((tab) => [tab.id, tab.url, tab.profile])).toEqual([
      ['first', 'https://first.test', 'default'],
      ['second', 'https://second.test', 'other'],
    ])
    expect(tabs$.tabs[1].profileMode.get()).toBe('manual')

    tabs$.setTabProfile('second', 'auto')
    expect(tabs$.tabs[1].profileMode.get()).toBe('auto')
  } finally {
    tabs$.tabs.set(previousTabs)
  }
})

it('does not reuse a tab of the Anonymous profile for a link from a tab of another profile', async () => {
  const { settings$ } = await import('./settings')
  const previousTabs = tabs$.tabs.get()
  const previousIndex = tabs$.activeTabIndex.get()
  const previousOneTab = settings$.oneTabPerSite.get()
  try {
    settings$.oneTabPerSite.set(true)
    tabs$.tabs.set([
      { id: 'source', url: 'https://source.test', profile: 'default' },
      { id: 'anon', url: 'https://target.test', profile: 'anonymous' },
    ])
    tabs$.activeTabIndex.set(0)
    const id = tabs$.openTab('https://target.test/post', { parentTabId: 'source', source: 'child' })
    expect(id).not.toBe('anon')
    expect(tabs$.tabs.get().find((tab) => tab.id === 'anon')?.url).toBe('https://target.test')

    // A link that asks for the Anonymous profile does reuse it.
    const again = tabs$.openTab('https://target.test/other', { profile: 'anonymous', source: 'child' })
    expect(again).toBe('anon')
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.activeTabIndex.set(previousIndex)
    settings$.oneTabPerSite.set(previousOneTab)
  }
})

it('moves tabs in the saved order without changing the active tab or tab instances', async () => {
  const { getOrderedTabIds } = await import('./tabs')
  const previousTabs = tabs$.tabs.get()
  const previousOrders = tabs$.orders.get()
  const previousIndex = tabs$.activeTabIndex.get()
  try {
    tabs$.tabs.set([
      { id: 'move-a', url: 'https://a.test' },
      { id: 'move-b', url: 'https://b.test' },
      { id: 'move-c', url: 'https://c.test' },
    ])
    tabs$.activeTabIndex.set(1)
    // Restored orders may contain closed tabs and omit newly opened tabs.
    tabs$.orders.set({ 'move-a': 0, stale: 1, 'move-b': 2 })
    const original = tabs$.tabs.get()
    tabs$.reorderTabs(['move-b', 'move-c', 'move-a'])
    expect(getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get())).toEqual(['move-b', 'move-c', 'move-a'])
    expect(tabs$.tabs.get()).toBe(original)
    expect(tabs$.activeTabIndex.get()).toBe(1)

    // A tab opened during a drag is retained; closed and duplicate IDs are ignored.
    tabs$.tabs.push({ id: 'new-tab', url: 'https://new.test' })
    tabs$.reorderTabs(['move-a', 'closed-tab', 'move-b', 'move-a', 'move-c'])
    expect(getOrderedTabIds(tabs$.tabs.get(), tabs$.orders.get())).toEqual(['move-a', 'move-b', 'move-c', 'new-tab'])
    expect(tabs$.activeTabIndex.get()).toBe(1)
  } finally {
    tabs$.tabs.set(previousTabs)
    tabs$.orders.set(previousOrders)
    tabs$.activeTabIndex.set(previousIndex)
  }
})

describe('undoing Close All on a phone', () => {
  const previous = {
    tabs: tabs$.tabs.get(),
    orders: tabs$.orders.get(),
    activeTabIndex: tabs$.activeTabIndex.get(),
    recentlyClosedTabs: tabs$.recentlyClosedTabs.get(),
  }
  afterEach(() => {
    setDesktop(true)
    tabs$.assign(previous)
    tabs$.orders.set(previous.orders)
  })
  beforeEach(() => {
    setDesktop(false)
    tabGroups$.groups.set([])
    tabs$.recentlyClosedTabs.set([])
    tabs$.orders.set({})
  })

  const urls = () => {
    const tabs = tabs$.tabs.get()
    return getOrderedTabIds(tabs, tabs$.orders.get()).map((id) => tabs.find((tab) => tab.id === id)!.url)
  }
  const activeUrl = () => tabs$.tabs.get()[tabs$.activeTabIndex.get()].url

  it('brings back all tabs in their order, more than the history keeps, and loads only the active one', () => {
    const tabs = Array.from({ length: 25 }, (_, index) => ({ id: `t${index}`, url: `https://${index}.test` }))
    tabs$.tabs.set(tabs)
    // Shown in another order than they were opened in.
    tabs$.orders.set(Object.fromEntries(tabs.map((tab, index) => [tab.id, 24 - index])))
    tabs$.activeTabIndex.set(7)
    const before = urls()

    const undo = tabs$.closeAll()
    expect(urls()).toEqual([''])
    undo!()

    expect(urls()).toEqual(before)
    expect(activeUrl()).toBe('https://7.test')
    expect(tabs$.tabs.get().filter((tab) => !tab.isDormant).map((tab) => tab.url)).toEqual(['https://7.test'])
    expect(tabs$.recentlyClosedTabs.get()).toEqual([])
  })

  it('keeps a page opened before the undo', () => {
    tabs$.tabs.set([{ id: 'a', url: 'https://a.test' }])
    tabs$.activeTabIndex.set(0)
    const undo = tabs$.closeAll()
    tabs$.updateTabUrl('https://new.test', 0)
    undo!()
    expect(urls().toSorted()).toEqual(['https://a.test', 'https://new.test'])
    expect(activeUrl()).toBe('https://a.test')
  })

  it('has nothing to undo when only blank tabs were closed', () => {
    tabs$.tabs.set([{ id: 'blank', url: '' }])
    tabs$.activeTabIndex.set(0)
    expect(tabs$.closeAll()).toBeUndefined()
  })
})
