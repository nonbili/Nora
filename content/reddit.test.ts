import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { keepNewReddit } from './reddit'

const globals = globalThis as any
const pageGlobals = ['window', 'document', 'sessionStorage']
let originalGlobals: Map<string, PropertyDescriptor | undefined>

beforeEach(() => {
  originalGlobals = new Map(pageGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globals, key)]))
})

afterEach(() => {
  for (const [key, descriptor] of originalGlobals) {
    if (descriptor) Object.defineProperty(globals, key, descriptor)
    else delete globals[key]
  }
})

function setupPage(hostname: string, cookie: string, { app = true, framed = false } = {}) {
  const page = { reloads: 0, cookie, written: [] as string[] }
  const storage = new Map<string, string>()
  const win: any = { NoraI: app ? {} : undefined }
  win.top = framed ? {} : win
  const define = (key: string, value: unknown) => Object.defineProperty(globals, key, { value, configurable: true, writable: true })
  define('window', win)
  define('sessionStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  })
  define('document', {
    location: { hostname, reload: () => page.reloads++ },
    get cookie() {
      return page.cookie
    },
    set cookie(value: string) {
      page.written.push(value)
    },
  })
  return page
}

describe('keepNewReddit', () => {
  it('drops the opt-out cookie and reloads www.reddit.com', () => {
    const page = setupPage('www.reddit.com', 'a=1; redesign_optout=true; b=2')
    expect(keepNewReddit()).toBe(true)
    expect(page.reloads).toBe(1)
    expect(page.written).toContain('redesign_optout=; Max-Age=0; path=/; domain=.reddit.com')
  })

  it('does not reload forever when the cookie keeps coming back', () => {
    const page = setupPage('www.reddit.com', 'redesign_optout=true')
    keepNewReddit()
    expect(keepNewReddit()).toBe(false)
    expect(page.reloads).toBe(1)
  })

  it('reloads again for a cookie set after a clean page', () => {
    const page = setupPage('www.reddit.com', 'redesign_optout=true')
    keepNewReddit()
    page.cookie = ''
    keepNewReddit()
    page.cookie = 'redesign_optout=true'
    expect(keepNewReddit()).toBe(true)
    expect(page.reloads).toBe(2)
  })

  it('neither throws nor reloads when session storage is unavailable', () => {
    const page = setupPage('www.reddit.com', 'redesign_optout=true')
    const fail = () => {
      throw new Error('QuotaExceededError')
    }
    globals.sessionStorage = { getItem: () => null, setItem: fail, removeItem: fail }
    expect(keepNewReddit()).toBe(false)
    expect(page.reloads).toBe(0)
    expect(page.written.length).toBeGreaterThan(0)
    page.cookie = ''
    expect(keepNewReddit()).toBe(false)
  })

  it('drops the cookie on old.reddit.com without leaving the page', () => {
    const page = setupPage('old.reddit.com', 'redesign_optout=true')
    expect(keepNewReddit()).toBe(false)
    expect(page.reloads).toBe(0)
    expect(page.written.length).toBeGreaterThan(0)
  })

  it('leaves desktop, frames, other sites and pages without the cookie alone', () => {
    const cases: Parameters<typeof setupPage>[] = [
      ['www.reddit.com', 'redesign_optout=true', { app: false }],
      ['www.reddit.com', 'redesign_optout=true', { framed: true }],
      ['example.com', 'redesign_optout=true'],
      ['www.reddit.com', 'redesign_optout=false'],
    ]
    for (const args of cases) {
      const page = setupPage(...args)
      expect(keepNewReddit()).toBe(false)
      expect(page.written).toEqual([])
      expect(page.reloads).toBe(0)
    }
  })
})
