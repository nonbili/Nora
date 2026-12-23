import { expect, test } from 'bun:test'
import { filterFetch } from '../../ad-xhr'
import { TwitterService } from '../twitter'
import { filterXWebResponse, isXWebTimelineRequest } from './x-web'

const tweet = (id: string, promotedMetadata: unknown = null) => ({
  entry_id: id,
  content: { __typename: 'TimelineTimelineItem', itemContent: { __typename: 'TimelineTweet', promotedMetadata } },
})
const moduleItem = (id: string, promotedMetadata: unknown = null) => ({
  entry_id: id,
  item: { itemContent: { __typename: 'TimelineTweet', promotedMetadata } },
})
const thread = (id: string, items: unknown[]) => ({
  entry_id: id,
  content: { __typename: 'TimelineTimelineModule', items },
})
const home = (...instructions: unknown[]) =>
  JSON.stringify({ data: { home: { home_timeline_urt: { instructions } } } })
const add = (...entries: unknown[]) => ({ __typename: 'TimelineAddEntries', entries })
const instructionsOf = (res: string | null) => JSON.parse(res!).data.home.home_timeline_urt.instructions
const entryIds = (res: string | null) => instructionsOf(res)[0].entries.map((x: any) => x.entry_id)

const url = 'https://api.x.com/graphql/jbbpMZyox_LlWQ3XWrW1bA/HomeTimeline?variables=%7B%7D'

test('matches timeline queries of the new client, but not an advertiser\'s own promotions', () => {
  expect(isXWebTimelineRequest(url)).toBe(true)
  expect(isXWebTimelineRequest('https://x.com/i/api/graphql/abc/SearchByRawQuery')).toBe(true)
  expect(isXWebTimelineRequest('https://api.x.com/graphql/abc/boostedPostsQuery')).toBe(false)
  expect(isXWebTimelineRequest('https://api.x.com/1.1/jot/client_event.json')).toBe(false)
})

test('drops promoted entries by id or metadata and keeps earned ones', () => {
  const res = home(add(
    tweet('tweet-1'),
    tweet('promoted-tweet-2'),
    tweet('tweet-3', { impression_id: 'x', disclosure_type: 'NoDisclosure' }),
    tweet('tweet-4', { disclosure_type: 'Earned' }),
    { entry_id: 'cursor-bottom-1', content: { __typename: 'TimelineTimelineCursor' } },
  ))
  expect(entryIds(filterXWebResponse(res))).toEqual(['tweet-1', 'tweet-4', 'cursor-bottom-1'])
})

test('drops promoted module items, and modules that are ads', () => {
  const res = home(add(
    thread('conversationthread-1', [moduleItem('a'), moduleItem('b', { impression_id: 'x' })]),
    thread('conversationthread-2', [moduleItem('conversationthread-2-promoted-tweet-1'), moduleItem('reply')]),
    thread('conversationthread-3', [moduleItem('c', { impression_id: 'x' })]),
  ))
  const [{ entries }] = instructionsOf(filterXWebResponse(res))
  expect(entries).toHaveLength(1)
  expect(entries[0].content.items.map((x: any) => x.entry_id)).toEqual(['a'])
})

test('drops ads added to a module or swapped in for an entry', () => {
  const res = home(
    { __typename: 'TimelineAddToModule', module_items: [moduleItem('a'), moduleItem('promoted-tweet-1')] },
    { __typename: 'TimelineReplaceEntry', entry_id_to_replace: 'x', entry: tweet('promoted-tweet-2') },
  )
  const instructions = instructionsOf(filterXWebResponse(res))
  expect(instructions).toHaveLength(1)
  expect(instructions[0].module_items.map((x: any) => x.entry_id)).toEqual(['a'])
})

test('leaves responses without ads alone', () => {
  expect(filterXWebResponse(home(add(tweet('tweet-1'))))).toBeNull()
  expect(filterXWebResponse('{"data":{}}')).toBeNull()
})

test('fetch responses are filtered unless ad blocking is off', async () => {
  const g = globalThis as any
  const previous = g.document
  g.document = { location: { href: 'https://x.com/home', pathname: '/home' } }
  try {
    const body = home(add(tweet('tweet-1'), tweet('promoted-tweet-2')))
    const original = Response.json(JSON.parse(body), { headers: { 'x-test': '1' } })
    const fetchIt = (enabled: boolean) =>
      filterFetch(new TwitterService(), () => enabled, (async () => original.clone()) as unknown as typeof fetch)(url)

    const filtered = await fetchIt(true)
    expect(filtered.headers.get('x-test')).toBe('1')
    expect(filtered.headers.get('content-type')).toContain('application/json')
    expect(entryIds(await filtered.text())).toEqual(['tweet-1'])
    expect(entryIds(await (await fetchIt(false)).text())).toEqual(['tweet-1', 'promoted-tweet-2'])
  } finally {
    g.document = previous
  }
})
