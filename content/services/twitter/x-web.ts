/**
 * X's rewritten web client ("x-web"), which it is moving accounts to. Unlike the old client
 * it loads timelines with `fetch`, through Relay, and its schema is snake_case: entries have
 * an `entry_id`, and the instruction type is in `__typename`.
 */
interface ItemContent {
  promotedMetadata?: PromotedMetadata | null
  promoted_metadata?: PromotedMetadata | null
}

interface PromotedMetadata {
  disclosure_type?: string | null
}

interface TimelineItem {
  // Queries alias `content` to `itemContent`.
  itemContent?: ItemContent | null
  content?: ItemContent | null
}

interface ModuleItem {
  entry_id?: string
  item?: TimelineItem | null
}

interface Entry {
  entry_id?: string
  content?: (TimelineItem & { items?: (ModuleItem | null)[] | null }) | null
}

interface Instruction {
  entries?: (Entry | null)[] | null
  /** TimelineReplaceEntry, TimelinePinEntry */
  entry?: Entry | null
  /** TimelineAddToModule */
  module_items?: (ModuleItem | null)[] | null
}

const graphqlRe = /^https:\/\/(?:api\.x\.com|x\.com\/i\/api)\/graphql\/[\w-]+\/(\w+)(?:\?|$)/
// Where advertisers look at their own promoted posts.
const ownPromotionsRe = /^boost|^professionalHomePromotions/

/** Any query can hold a timeline, and their names keep changing, so they are not listed. */
export const isXWebTimelineRequest = (url: string) => {
  const name = url.match(graphqlRe)?.[1]
  return name != null && !ownPromotionsRe.test(name)
}

const isPromotedId = (id?: string) => id?.includes('promoted') === true

const isPromotedContent = (item?: TimelineItem | null) =>
  [item?.itemContent, item?.content].some((content) => {
    const metadata = content?.promotedMetadata ?? content?.promoted_metadata
    // "Earned" is an ordinary post or account that an ad happens to have been made from.
    return metadata != null && metadata.disclosure_type !== 'Earned'
  })

const isPromotedItem = (item: ModuleItem | null) => isPromotedId(item?.entry_id) || isPromotedContent(item?.item)

const isPromotedEntry = (entry?: Entry | null) =>
  isPromotedId(entry?.entry_id) ||
  isPromotedContent(entry?.content) ||
  // An ad shown as a thread.
  isPromotedId(entry?.content?.items?.[0]?.entry_id)

function filterInstructions(instructions: (Instruction | null)[]) {
  let changed = false
  const without = <T>(list: T[], isAd: (value: T) => boolean) => {
    const kept = list.filter((value) => !isAd(value))
    changed ||= kept.length !== list.length
    return kept
  }

  const result = without(instructions, (instruction) => isPromotedEntry(instruction?.entry))
  for (const instruction of result) {
    if (Array.isArray(instruction?.module_items)) {
      instruction.module_items = without(instruction.module_items, isPromotedItem)
    }
    if (!Array.isArray(instruction?.entries)) {
      continue
    }
    instruction.entries = without(instruction.entries, (entry) => {
      if (isPromotedEntry(entry)) {
        return true
      }
      const items = entry?.content?.items
      if (!Array.isArray(items) || !items.length) {
        return false
      }
      entry!.content!.items = without(items, isPromotedItem)
      return !entry!.content!.items.length
    })
  }
  return changed ? result : null
}

/** Filters every timeline in the tree, wherever the query nests it. */
function filterTimelines(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) {
    return false
  }
  let changed = false
  for (const [key, value] of Object.entries(node)) {
    if (key === 'instructions' && Array.isArray(value)) {
      const filtered = filterInstructions(value)
      if (filtered) {
        ;(node as Record<string, unknown>)[key] = filtered
        changed = true
      }
    } else if (filterTimelines(value)) {
      changed = true
    }
  }
  return changed
}

/** The response without its ads, or null when it has none. */
export function filterXWebResponse(res: string) {
  if (!res.includes('promoted')) {
    return null
  }
  const data = JSON.parse(res)
  return filterTimelines(data) ? JSON.stringify(data) : null
}
