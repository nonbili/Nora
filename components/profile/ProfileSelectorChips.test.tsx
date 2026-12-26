import '../../test/component'
import { expect, it } from 'bun:test'
import { act } from 'react'
import { Pressable } from 'react-native'
import TestRenderer from 'react-test-renderer'

const { ProfileSelectorChips } = await import('./ProfileSelectorChips')

it('tells a screen reader which profile is selected', async () => {
  const profiles = [
    { id: 'default', name: 'Default', color: '#000000' },
    { id: 'work', name: 'Work', color: '#ffffff' },
  ]
  let renderer!: TestRenderer.ReactTestRenderer
  await act(async () => {
    renderer = TestRenderer.create(
      <ProfileSelectorChips profiles={profiles as any} selectedProfileId="work" onSelectProfile={() => {}} />,
    )
  })
  const chips = renderer.root.findAllByType(Pressable as any)
  expect(chips.map((chip) => chip.props.accessibilityState.selected)).toEqual([false, true])
  await act(async () => renderer.unmount())
})
