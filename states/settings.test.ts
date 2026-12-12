import { beforeEach, describe, expect, it, test } from 'bun:test'
import { getSettingsSnapshot, isServiceEnabled, normalizeSettings, settings$ } from './settings'

beforeEach(() => {
  settings$.profiles.set([{ id: 'default', name: 'Default', color: '#6366f1', isDefault: true }])
  settings$.anonymousMode.set(false)
  settings$.anonymousDisabledHosts.set([])
  settings$.proxyUsername.set('')
  settings$.proxyPassword.set('')
})

describe('X Latest search preference', () => {
  it('defaults to off for old or malformed settings', () => {
    expect(getSettingsSnapshot({}).xDefaultSearchLatest).toBe(false)
    expect(normalizeSettings({} as Partial<import('./settings').Settings>).xDefaultSearchLatest).toBe(false)
    expect(normalizeSettings({ xDefaultSearchLatest: 'true' } as any).xDefaultSearchLatest).toBe(false)
  })

  it('preserves the option in backup snapshots and restored settings', () => {
    expect(getSettingsSnapshot({ xDefaultSearchLatest: true }).xDefaultSearchLatest).toBe(true)
    expect(normalizeSettings({ xDefaultSearchLatest: true }).xDefaultSearchLatest).toBe(true)
  })
})

describe('hidden header menu actions', () => {
  it('keeps every action visible by default for older settings', () => {
    expect(getSettingsSnapshot({}).hiddenHeaderMenuActions).toEqual([])
    expect(normalizeSettings({} as Partial<import('./settings').Settings>).hiddenHeaderMenuActions).toEqual([])
  })

  it('preserves only valid hidden actions in snapshots and restored settings', () => {
    const settings = { hiddenHeaderMenuActions: ['reload', 'settings', 'reload', 'tools'] } as any
    expect(getSettingsSnapshot(settings).hiddenHeaderMenuActions).toEqual(['reload', 'tools'])
    expect(normalizeSettings(settings).hiddenHeaderMenuActions).toEqual(['reload', 'tools'])
  })
})

describe('device-local proxy credentials', () => {
  it('defaults credentials to empty strings', () => {
    expect(settings$.proxyUsername.get()).toBe('')
    expect(settings$.proxyPassword.get()).toBe('')
  })

  it('excludes credentials from an explicit backup snapshot', () => {
    const snapshot = getSettingsSnapshot({
      proxyEnabled: true,
      proxyHost: 'proxy.example.com',
      proxyUsername: 'device user',
      proxyPassword: 'päss:@/% word',
    })
    expect(snapshot.proxyEnabled).toBe(true)
    expect(snapshot.proxyHost).toBe('proxy.example.com')
    expect(snapshot).not.toHaveProperty('proxyUsername')
    expect(snapshot).not.toHaveProperty('proxyPassword')
  })

  it('excludes stored credentials from the default snapshot and preserves them on restore', () => {
    settings$.proxyUsername.set('device user')
    settings$.proxyPassword.set('device password')
    const snapshot = getSettingsSnapshot()
    expect(snapshot).not.toHaveProperty('proxyUsername')
    expect(snapshot).not.toHaveProperty('proxyPassword')

    settings$.assign(snapshot)
    expect(settings$.proxyUsername.get()).toBe('device user')
    expect(settings$.proxyPassword.get()).toBe('device password')
  })
})

describe('Anonymous profile', () => {
  it('is not there until something asks for it', () => {
    expect(settings$.profiles.get().map((profile) => profile.id)).toEqual(['default'])
  })

  it('is created once, however often it is asked for', () => {
    expect(settings$.ensureAnonymousProfile()).toBe('anonymous')
    expect(settings$.ensureAnonymousProfile()).toBe('anonymous')
    expect(settings$.profiles.get().filter((profile) => profile.id === 'anonymous')).toHaveLength(1)
  })

  it('is created by turning the mode on, and not by turning it off', () => {
    settings$.setAnonymousMode(false)
    expect(settings$.profiles.get().some((profile) => profile.id === 'anonymous')).toBe(false)

    settings$.setAnonymousMode(true)
    expect(settings$.anonymousMode.get()).toBe(true)
    expect(settings$.profiles.get().some((profile) => profile.id === 'anonymous')).toBe(true)

    settings$.setAnonymousMode(false)
    expect(settings$.anonymousMode.get()).toBe(false)
  })
})

describe('deleting the Anonymous profile', () => {
  it('turns the mode off with it', () => {
    settings$.setAnonymousMode(true)
    settings$.deleteProfile('anonymous')
    expect(settings$.anonymousMode.get()).toBe(false)
    expect(settings$.profiles.get().some((profile) => profile.id === 'anonymous')).toBe(false)
  })
})

describe('anonymous mode per-site switch', () => {
  it('turns the mode off for a site and back on, covering subdomains', () => {
    settings$.setAnonymousHostDisabled('www.reddit.com', true)
    expect(settings$.anonymousDisabledHosts.get()).toEqual(['reddit.com'])

    settings$.setAnonymousHostDisabled('old.reddit.com', false)
    expect(settings$.anonymousDisabledHosts.get()).toEqual([])
  })
})

describe('Anonymous profile and the mode', () => {
  it('is added to a backup that has the mode on and no such profile', () => {
    const snapshot = getSettingsSnapshot({ anonymousMode: true, profiles: [{ id: 'default', name: 'Default', color: '#6366f1', isDefault: true }] })
    expect(snapshot.profiles.map((profile) => profile.id)).toEqual(['default', 'anonymous'])
  })

  it('is not added when the mode is off, or twice', () => {
    expect(getSettingsSnapshot({ anonymousMode: false }).profiles.some((profile) => profile.id === 'anonymous')).toBe(false)
    const once = getSettingsSnapshot({ anonymousMode: true })
    expect(getSettingsSnapshot(once).profiles.filter((profile) => profile.id === 'anonymous')).toHaveLength(1)
  })

  it('is added when settings are loaded with the mode on and no such profile', () => {
    const loaded = normalizeSettings({ anonymousMode: true, profiles: [{ id: 'default', name: 'Default', color: '#000', isDefault: true }] } as any)
    expect(loaded!.profiles!.some((profile: { id: string }) => profile.id === 'anonymous')).toBe(true)
  })
})

test('pinterest starts off and is turned on through the enabled list', () => {
  expect(isServiceEnabled({ disabledServicesArr: [], enabledServicesArr: [] }, 'pinterest')).toBe(false)
  expect(isServiceEnabled({ disabledServicesArr: ['pinterest'], enabledServicesArr: [] }, 'pinterest')).toBe(false)
  expect(isServiceEnabled({ disabledServicesArr: [], enabledServicesArr: ['pinterest'] }, 'pinterest')).toBe(true)
})

test('xueqiu starts off and is turned on through the enabled list', () => {
  expect(isServiceEnabled({ disabledServicesArr: [], enabledServicesArr: [] }, 'xueqiu')).toBe(false)
  expect(isServiceEnabled({ disabledServicesArr: ['xueqiu'], enabledServicesArr: [] }, 'xueqiu')).toBe(false)
  expect(isServiceEnabled({ disabledServicesArr: [], enabledServicesArr: ['xueqiu'] }, 'xueqiu')).toBe(true)
})

test('other services start on and are turned off through the disabled list', () => {
  expect(isServiceEnabled({ disabledServicesArr: [], enabledServicesArr: [] }, 'x')).toBe(true)
  expect(isServiceEnabled({ disabledServicesArr: ['x'], enabledServicesArr: ['x'] }, 'x')).toBe(false)
})

test('settings stored before the enabled list existed read as off', () => {
  expect(isServiceEnabled({ disabledServicesArr: [] } as any, 'pinterest')).toBe(false)
  expect(isServiceEnabled({ disabledServicesArr: [] } as any, 'xueqiu')).toBe(false)
})
