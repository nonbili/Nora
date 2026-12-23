import { describe, expect, it } from 'bun:test'
import { addKeyword, keywordMatcher } from './keywords'

const matches = (keyword: string, text: string, quote?: string) =>
  keywordMatcher([keyword])({ text, ...(quote ? { quote: { text: quote } } : {}) })

describe('keywordMatcher', () => {
  it('matches whole words in any case', () => {
    expect(matches('cat', 'My CAT, asleep')).toBe(true)
    expect(matches('cat', 'Education and cats')).toBe(false)
    expect(matches('ΝΈΑ', 'τα νέα σήμερα')).toBe(true)
    expect(matches('кот', 'который')).toBe(false)
  })

  it('goes on past a part of another word', () => {
    expect(matches('ai', 'He said AI')).toBe(true)
  })

  it('matches phrases, hashtags and keywords with symbols', () => {
    expect(matches('world  cup', 'The World\nCup final')).toBe(true)
    expect(matches('spoiler', '#spoiler ahead')).toBe(true)
    expect(matches('#ad', 'Thanks! #ad')).toBe(true)
    expect(matches('#ad', '#adventure')).toBe(false)
    expect(matches('c++', 'learning C++17')).toBe(true)
  })

  it('matches inside text written without spaces', () => {
    expect(matches('ネタバレ', '映画のネタバレ注意')).toBe(true)
  })

  it('looks at the quoted post too, and matches nothing without keywords', () => {
    expect(matches('election', 'look', 'Election results')).toBe(true)
    expect(keywordMatcher([])({ text: 'anything' })).toBe(false)
    expect(matches('  ', 'anything at all')).toBe(false)
  })
})

it('adds a keyword once, trimmed', () => {
  expect(addKeyword(['Cat'], ' dog ')).toEqual(['Cat', 'dog'])
  expect(addKeyword(['Cat'], 'cat')).toEqual(['Cat'])
  expect(addKeyword([], '  ')).toEqual([])
})
