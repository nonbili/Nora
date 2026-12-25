import '../../test/component'
import { afterAll, afterEach, beforeEach, expect, it, mock } from 'bun:test'
import TestRenderer, { act } from 'react-test-renderer'
import type { WatchPost } from '@/lib/watch'
import { testVideoSources } from '../../test/video'

let download: () => Promise<{ uri: string; bytes: number }>
const files = { ...(await import('@/lib/watch-media-files')) }
mock.module('@/lib/watch-media-files', () => ({
  ...files,
  downloadMediaFile: () => download(),
  mediaFileExists: () => true,
  mediaFileUri: (name: string) => `file:///${name}`,
  listMediaFiles: () => [],
  deleteMediaFile: () => {},
}))
const { GalleryItem } = await import('./FeedGalleryModal')
const { settings$ } = await import('@/states/settings')
const { watchMedia$ } = await import('@/lib/watch-media')

const url = 'https://video.invalid/a.mp4'
// Another for each test: a download still out is shared by whoever asks for the same post.
let count = 0
const newPost = () => ({
  key: `mastodon:${++count}`, id: `${count}`, site: 'mastodon', handle: 'a', url: 'https://mastodon.invalid/1', createdAtMs: Date.now(),
  media: [{ type: 'video', url }],
}) as unknown as WatchPost
let post: WatchPost

let renderer: TestRenderer.ReactTestRenderer
const gallery = () => (
  <GalleryItem post={post} index={0} item={post.media![0]} active width={390} height={800} onZoomChange={() => {}} onOpenOriginal={() => {}} />
)
const mount = () =>
  act(async () => {
    renderer = TestRenderer.create(gallery())
  })

beforeEach(() => {
  post = newPost()
  settings$.assign({ proxyEnabled: false, proxyHost: '' })
  testVideoSources.length = 0
  watchMedia$.files.set({})
})
afterEach(async () => {
  await act(async () => renderer.unmount())
  settings$.assign({ proxyEnabled: false, proxyHost: '' })
  watchMedia$.files.set({})
})
afterAll(() => void mock.module('@/lib/watch-media-files', () => files))

it('plays a video from the site without a proxy', async () => {
  await mount()
  expect(testVideoSources).toEqual([url])
})

it('with a proxy, only plays a video once it is downloaded', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  let finish!: () => void
  download = () => new Promise((resolve) => { finish = () => resolve({ uri: 'file:///a.mp4', bytes: 1 }) })
  await mount()
  expect(testVideoSources).toEqual([])
  await act(async () => finish())
  expect(testVideoSources).toHaveLength(1)
  expect(testVideoSources[0]).toStartWith('file:///')
})

it('with a proxy, never plays from the site when the download fails', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  download = () => Promise.reject(new Error('proxy down'))
  await mount()
  expect(testVideoSources).toEqual([])
})

it('stops playing from the site when a proxy is turned on', async () => {
  download = () => new Promise(() => {})
  await mount()
  expect(renderer.root.findAllByType('VideoView' as never)).toHaveLength(1)
  await act(async () => void settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' }))
  expect(renderer.root.findAllByType('VideoView' as never)).toHaveLength(0)
})

const setProxy = (on: boolean) => act(async () => void settings$.assign({ proxyEnabled: on, proxyHost: on ? '127.0.0.1' : '' }))
const videos = () => renderer.root.findAllByType('VideoView' as never)

it('plays the downloaded video though its cover did not load', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  let finish!: () => void
  download = () => new Promise((resolve) => { finish = () => resolve({ uri: 'file:///a.mp4', bytes: 1 }) })
  await mount()
  const cover = renderer.root.findByType('ExpoImage' as never)
  expect(cover.props.source).toBeUndefined()
  await act(async () => cover.props.onError?.())
  await act(async () => finish())
  expect(videos()).toHaveLength(1)
})

it('tries again when the proxy is turned on or off after a failure', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  download = () => Promise.reject(new Error('proxy down'))
  await mount()
  expect(videos()).toHaveLength(0)
  await setProxy(false)
  expect(videos()).toHaveLength(1)
  download = async () => ({ uri: 'file:///a.mp4', bytes: 1 })
  await setProxy(true)
  expect(videos()).toHaveLength(1)
  expect(testVideoSources.at(-1)).toStartWith('file:///')
})

it('keeps playing when a download from before the proxy was turned off fails', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  let fail!: () => void
  download = () => new Promise((_, reject) => { fail = () => reject(new Error('timed out')) })
  await mount()
  await setProxy(false)
  await act(async () => fail())
  expect(videos()).toHaveLength(1)
})

it('gives up when a download fails again after its post was read again', async () => {
  settings$.assign({ proxyEnabled: true, proxyHost: '127.0.0.1' })
  post = { ...post, site: 'threads', mediaComplete: true } as WatchPost
  let downloads = 0
  download = async () => {
    downloads++
    throw new Error('HTTP 403')
  }
  const originalFetch = globalThis.fetch
  let reads = 0
  globalThis.fetch = (async () => {
    // The post read again is a new one for the gallery.
    if (++reads < 10) {
      post = { ...post, media: post.media!.map((item) => ({ ...item })) }
      renderer.update(gallery())
    }
    await new Promise((resolve) => setTimeout(resolve, 1))
    return new Response('<html></html>')
  }) as unknown as typeof fetch
  try {
    await mount()
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 100))))
  } finally {
    globalThis.fetch = originalFetch
  }
  expect({ reads, downloads }).toEqual({ reads: 1, downloads: 1 })
  expect(renderer.root.findAllByType('ActivityIndicator' as never)).toHaveLength(0)
  expect(videos()).toHaveLength(0)
})
