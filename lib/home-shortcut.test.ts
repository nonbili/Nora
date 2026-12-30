import { afterAll, beforeEach, describe, expect, it, mock } from 'bun:test'
import '../test/component'

const { default: NoraViewModule } = await import('@/modules/nora-view')
const { pinTabToHomeScreen } = await import('./home-shortcut')
const { watch$ } = await import('@/states/watch')

const pinTabShortcut = mock(async (..._args: unknown[]) => true)
const pinFeedShortcut = mock(async (..._args: unknown[]) => true)
const native = NoraViewModule as unknown as Record<string, unknown>
const original = {
  pinTabShortcut: native.pinTabShortcut,
  pinFeedShortcut: native.pinFeedShortcut,
  timelines: watch$.timelines.peek(),
}

afterAll(() => {
  native.pinTabShortcut = original.pinTabShortcut
  native.pinFeedShortcut = original.pinFeedShortcut
  watch$.timelines.set(original.timelines)
})

const tab = { id: 'tab-1', title: 'Some title', profile: 'default' }

describe('pinTabToHomeScreen', () => {
  beforeEach(() => {
    native.pinTabShortcut = pinTabShortcut
    native.pinFeedShortcut = pinFeedShortcut
    pinTabShortcut.mockClear()
    pinFeedShortcut.mockClear()
    watch$.timelines.set([{ id: 'art', name: 'Art', emoji: '🎨' }])
  })

  it('pins a web page as a page', async () => {
    await pinTabToHomeScreen({ ...tab, url: 'https://x.com/nora' })
    expect(pinTabShortcut.mock.calls[0].slice(0, 3)).toEqual(['tab-1', 'https://x.com/nora', 'Some title'])
    expect(pinFeedShortcut).not.toHaveBeenCalled()
  })

  it('pins a timeline as a feed, with its name and emoji', async () => {
    await pinTabToHomeScreen({ ...tab, url: 'nora://feed?timeline=art' })
    expect(pinFeedShortcut).toHaveBeenCalledWith('nora://feed?timeline=art', 'Art', '🎨')
    expect(pinTabShortcut).not.toHaveBeenCalled()
  })

  it('pins the whole feed as a feed', async () => {
    await pinTabToHomeScreen({ ...tab, url: 'nora://feed' })
    expect(pinFeedShortcut.mock.calls[0][0]).toBe('nora://feed')
  })
})
