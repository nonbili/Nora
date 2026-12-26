import { afterAll, expect, it, mock } from 'bun:test'
import '../../test/component'
import { act } from 'react'
import TestRenderer from 'react-test-renderer'
import { AppState } from 'react-native'

let shared: { value: string }[] = []
const getResolvedSharedPayloadsAsync = mock(async () => [])
const original = { ...(await import('expo-sharing')) }
mock.module('expo-sharing', () => ({
  ...original,
  getResolvedSharedPayloadsAsync,
  getSharedPayloads: () => shared,
  clearSharedPayloads: () => void (shared = []),
}))
afterAll(() => void mock.module('expo-sharing', () => original))
const { isShareAnnouncement, useIncomingShare } = await import('./useIncomingShare')

it('opens each shared link once, without having it resolved', async () => {
  let toFront = () => {}
  const addEventListener = AppState.addEventListener
  AppState.addEventListener = ((_: string, listener: (state: string) => void) => {
    toFront = () => listener('active')
    return { remove: () => {} }
  }) as typeof addEventListener
  const open = mock((_url: string) => {})
  const Host = () => {
    useIncomingShare(open)
    return null
  }
  try {
    shared = [{ value: 'https://a.test/1' }]
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => void (renderer = TestRenderer.create(<Host />)))
    toFront()
    shared = [{ value: 'Look at this https://b.test/2' }]
    toFront()
    shared = [{ value: 'content://media/1' }]
    toFront()
    expect(open.mock.calls).toEqual([['https://a.test/1'], ['https://b.test/2']])
    expect(getResolvedSharedPayloadsAsync).not.toHaveBeenCalled()
    await act(async () => renderer.unmount())
  } finally {
    AppState.addEventListener = addEventListener
  }
})

it('tells the announcement of a share from a link', () => {
  expect(isShareAnnouncement('nora://expo-sharing')).toBe(true)
  expect(isShareAnnouncement('nora://x.com/expo-sharing')).toBe(false)
  expect(isShareAnnouncement('https://expo-sharing.example/')).toBe(false)
})
