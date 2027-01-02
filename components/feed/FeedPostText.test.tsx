import { expect, it, spyOn } from 'bun:test'
import * as Clipboard from 'expo-clipboard'
import React, { act } from 'react'
import TestRenderer from 'react-test-renderer'
import { FeedPostText } from './FeedPostText'

it('allows selecting post text without activating the separate expansion control', async () => {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(<FeedPostText onOpenLink={() => {}} style={{ fontSize: 14 }}>A long post</FeedPostText>)
  })
  const text = () => renderer.root.findAllByType('Text' as never)[0]
  expect(text().props.selectable).toBe(true)
  expect(text().props.onPress).toBeUndefined()
  expect(text().props.numberOfLines).toBe(8)
  expect(renderer.root.findAllByType('Pressable' as never)).toHaveLength(0)
  const measurement = () => renderer.root.findAllByType('Text' as never).find((node) => node.props.onTextLayout)!
  expect(measurement().props.numberOfLines).toBeUndefined()
  const measurementContainer = renderer.root.findAllByType('View' as never)
    .find((node) => node.props.importantForAccessibility === 'no-hide-descendants')
  expect(measurementContainer?.props.pointerEvents).toBe('none')
  await act(async () => measurement().props.onTextLayout({ nativeEvent: { lines: Array(8).fill({}) } }))
  expect(renderer.root.findAllByType('Pressable' as never)).toHaveLength(0)
  await act(async () => measurement().props.onTextLayout({ nativeEvent: { lines: Array(9).fill({}) } }))
  const button = () => renderer.root.findByType('Pressable' as never)
  expect(button().props.accessibilityState.expanded).toBe(false)
  expect(text().parent?.type).not.toBe('Pressable')
  await act(async () => button().props.onPress())
  expect(text().props.selectable).toBe(true)
  expect(text().props.numberOfLines).toBeUndefined()
  expect(button().props.accessibilityState.expanded).toBe(true)
  await act(async () => button().props.onPress())
  expect(text().props.numberOfLines).toBe(8)
  // Reflowing to fit the text removes the control too.
  await act(async () => measurement().props.onTextLayout({ nativeEvent: { lines: Array(7).fill({}) } }))
  expect(renderer.root.findAllByType('Pressable' as never)).toHaveLength(0)
  await act(async () => renderer.unmount())
})

it('does not offer expansion for a quote that fits exactly six lines', async () => {
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(<FeedPostText onOpenLink={() => {}} style={{ fontSize: 14 }} lines={6}>A quote</FeedPostText>)
  })
  const measurement = renderer.root.findAllByType('Text' as never).find((node) => node.props.onTextLayout)!
  await act(async () => measurement.props.onTextLayout({ nativeEvent: { lines: Array(6).fill({}) } }))
  expect(renderer.root.findAllByType('Pressable' as never)).toHaveLength(0)
  await act(async () => renderer.unmount())
})

it('opens a link in the text, shown shortened, and measures the text as shown', async () => {
  const opened: string[] = []
  const url = `https://www.example.com/${'long-'.repeat(20)}?utm_source=x`
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(
      <FeedPostText style={{ fontSize: 14 }} onOpenLink={(link) => opened.push(link)}>{`Read ${url} now`}</FeedPostText>,
    )
  })
  const links = renderer.root.findAllByType('Text' as never).filter((node) => node.props.accessibilityRole === 'link')
  // The text and its hidden measurement.
  expect(links).toHaveLength(2)
  expect(links[0].props.children).toBe('example.com/long-long-long-long-long-lo…')
  expect(links[1].props.children).toBe(links[0].props.children)
  await act(async () => links[0].props.onPress())
  expect(opened).toEqual([url])
  const setString = spyOn(Clipboard, 'setStringAsync').mockResolvedValue(true)
  await act(async () => links[0].props.onLongPress())
  expect(setString).toHaveBeenCalledWith(url.replace('?utm_source=x', ''))
  expect(opened).toEqual([url])
  setString.mockRestore()
  await act(async () => renderer.unmount())
})
