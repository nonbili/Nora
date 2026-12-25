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

  it('does not match part of a letter with a combining mark', () => {
    expect(matches('a', 'a\u0338')).toBe(false)
    expect(matches('cat', 'a\u0338cat')).toBe(false)
    expect(matches('a', 'a\u0338 and a')).toBe(true)
  })

  it('matches whole words in alphabets outside the basic multilingual plane', () => {
    const word = '𐐀𐐁'
    expect(matches(word, `(${word.toLowerCase()})`)).toBe(true)
    expect(matches(word, `𐐂${word}`)).toBe(false)
    expect(matches(word, `${word}𐐂`)).toBe(false)
  })

  it('matches Turkish capitals with a dotted İ', () => {
    expect(matches('taksi', 'TAKSİ durağı')).toBe(true)
    expect(matches('VERGİ', 'yeni vergi')).toBe(true)
    expect(matches('taksi', 'TAKSİLER')).toBe(false)
  })

  it('matches a word next to an emoji or a symbol made of letters or digits', () => {
    expect(matches('spoiler', '1\ufe0f\u20e3Spoiler ahead')).toBe(true)
    expect(matches('spoiler', '\u2139\ufe0fSpoiler')).toBe(true)
    expect(matches('spoiler', '\u2139Spoiler')).toBe(true)
    expect(matches('trump', '🅱trump rally')).toBe(true)
    expect(matches('trump', 'trump🅱')).toBe(true)
  })

  it('matches a word followed by a variation selector', () => {
    expect(matches('trump', 'trump\ufe0f')).toBe(true)
    expect(matches('trump', 'trump\ufe0e rally')).toBe(true)
  })

  it('ignores stress marks on Cyrillic letters', () => {
    expect(matches('вода', 'вода\u0301')).toBe(true)
    expect(matches('вода', 'во\u0301да')).toBe(true)
    expect(matches('вода\u0301', 'чистая вода')).toBe(true)
    expect(matches('вода', 'вода\u0301ми')).toBe(false)
    expect(matches('и', 'и\u0306')).toBe(false)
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
