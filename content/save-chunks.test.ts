import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { handOverBlob } from './save-chunks'

const globals = globalThis as any
const original = { window: globals.window, FileReader: globals.FileReader }

describe('handing a file over to the app', () => {
  beforeEach(() => {
    globals.FileReader = class {
      result = ''
      onloadend = () => {}
      async readAsDataURL(blob: Blob) {
        this.result = `data:;base64,${Buffer.from(await blob.arrayBuffer()).toString('base64')}`
        this.onloadend()
      }
    }
  })
  afterEach(() => {
    Object.assign(globals, original)
  })

  it('sends pieces that join into the same file', async () => {
    const calls: [string, string][] = []
    globals.window = { NoraI: { saveChunk: (id: string, content: string) => !!calls.push([id, content]) } }
    const bytes = Buffer.alloc(2.5 * 1024 * 1024, 'nora')
    const file = await handOverBlob(new Blob([bytes]))
    expect(calls).toHaveLength(3)
    expect(new Set(calls.map(([id]) => id))).toEqual(new Set([(file as { fileId: string }).fileId]))
    expect(Buffer.concat(calls.map(([, content]) => Buffer.from(content, 'base64'))).equals(bytes)).toBe(true)
  })

  it('stops at a piece the app could not store', async () => {
    let calls = 0
    globals.window = { NoraI: { saveChunk: () => ++calls < 2 } }
    await expect(handOverBlob(new Blob([Buffer.alloc(5 * 1024 * 1024)]))).rejects.toThrow('could not be stored')
    expect(calls).toBe(2)
  })

  it('sends an empty file, and the whole file where there are no pieces', async () => {
    let calls = 0
    globals.window = { NoraI: { saveChunk: () => !!++calls } }
    await handOverBlob(new Blob([]))
    expect(calls).toBe(1)
    globals.window = { NoraI: {} }
    expect(await handOverBlob(new Blob(['nora']))).toEqual({ content: 'bm9yYQ==' })
  })
})
