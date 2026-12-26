import '../test/component'
import { expect, it } from 'bun:test'
import { act } from 'react'
import TestRenderer from 'react-test-renderer'

const icons = await import('./icons')

it('hides the character of an icon from screen readers', async () => {
  for (const Icon of Object.values(icons) as React.ComponentType<any>[]) {
    let renderer!: TestRenderer.ReactTestRenderer
    await act(async () => {
      renderer = TestRenderer.create(<Icon name="add" size={12} />)
    })
    const [inner] = renderer.root.children as TestRenderer.ReactTestInstance[]
    expect(inner.props).toMatchObject({ 'aria-hidden': true, name: 'add', size: 12 })
    await act(async () => renderer.unmount())
  }
})
