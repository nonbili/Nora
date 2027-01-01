import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { settings$ } from '@/states/settings'
import { tabs$ } from '@/states/tabs'
import { closeTabsOfLastRun } from './close-all-tabs'

const reset = () => {
  settings$.closeTabsOnExit.set(false)
  tabs$.assign({ tabs: [], activeTabIndex: 0, orders: {}, recentlyClosedTabs: [] })
}

describe('closing tabs on exit', () => {
  beforeEach(() => {
    reset()
    tabs$.assign({
      tabs: [
        { id: 'a', url: 'https://a.test' },
        { id: 'b', url: 'https://b.test' },
      ],
      activeTabIndex: 1,
    })
  })
  afterEach(reset)

  const urls = () => tabs$.tabs.get().map((tab) => tab.url)

  it('keeps the tabs of the last run by default', () => {
    closeTabsOfLastRun()
    expect(urls()).toEqual(['https://a.test', 'https://b.test'])
    expect(tabs$.activeTabIndex.get()).toBe(1)
  })

  it('starts with a new tab when on, and keeps the closed ones in the history', () => {
    settings$.closeTabsOnExit.set(true)
    closeTabsOfLastRun()
    expect(urls()).toEqual([''])
    expect(tabs$.activeTabIndex.get()).toBe(0)
    expect(tabs$.recentlyClosedTabs.get().map((tab) => tab.url).toSorted()).toEqual(['https://a.test', 'https://b.test'])
  })

  it('adds nothing to the history when the last run left only a new tab', () => {
    settings$.closeTabsOnExit.set(true)
    closeTabsOfLastRun()
    closeTabsOfLastRun()
    expect(urls()).toEqual([''])
    expect(tabs$.recentlyClosedTabs.get()).toHaveLength(2)
  })
})
