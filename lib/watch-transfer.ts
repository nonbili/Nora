/**
 * Watched sources out of Nora and back: as OPML, as a section of the settings backup, and from a list of
 * links someone else made, an OPML file of an RSS reader or plain links one per line.
 */

import { addKeyword } from '@/lib/watch/keywords'
import { batch } from '@legendapp/state'
import { getTimeline, watch$, type WatchedProfile } from '@/states/watch'
import { cleanEmoji, decodeEntities, getFeedTarget, getWatchTarget, watchKey, watchProfileUrl, watchSiteLabels, watchSourceLabel, type WatchSite, type WatchTarget } from './watch'

/** A watched source as it travels: what was chosen for it, not what was last read from the site. */
export interface WatchSourceBackup extends WatchTarget {
  url?: string
  name?: string
  // Only there when it has a choice of its own, as its timeline's or the whole feed's is taken otherwise.
  notify?: boolean
  checkIntervalMinutes?: number
  // The name of the timeline it is in, as timelines are told apart by name across devices.
  timeline?: string
}

export interface WatchTimelineBackup {
  name: string
  checkIntervalMinutes?: number
  pinned?: boolean
  mediaOnly?: boolean
  emoji?: string
  // Only there when it has a choice of its own, as the whole feed's is taken otherwise.
  notify?: boolean
}

export interface WatchBackup {
  checkIntervalMinutes?: number
  mediaWifiOnly?: boolean
  mediaLimitMB?: number
  postsPerSource?: number
  // Only there when the whole feed is not pinned to the new tab page.
  feedPinned?: false
  feedEmoji?: string
  // Only there when the whole feed notifies of new posts.
  feedNotify?: true
  // Only there when Instagram reels are skipped.
  instagramIncludeReels?: false
  mutedKeywords?: string[]
  profiles: WatchSourceBackup[]
  timelines: WatchTimelineBackup[]
}

export interface SourceListImport extends WatchBackup {
  // Links in the list that are not of a source Nora can watch.
  unrecognized: number
}

export interface WatchImportResult {
  added: number
  existing: number
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const positiveNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** The posts, the media and how the last check went stay behind: they are of this device. */
export const createWatchBackup = (): WatchBackup => ({
  checkIntervalMinutes: watch$.checkIntervalMinutes.get(),
  mediaWifiOnly: watch$.mediaWifiOnly.get(),
  mediaLimitMB: watch$.mediaLimitMB.get(),
  postsPerSource: watch$.postsPerSource.get(),
  ...(watch$.feedPinned.get() ? {} : { feedPinned: false as const }),
  ...(watch$.feedEmoji.get() ? { feedEmoji: watch$.feedEmoji.get() } : {}),
  ...(watch$.feedNotify.get() ? { feedNotify: true as const } : {}),
  ...(watch$.instagramIncludeReels.get() ? {} : { instagramIncludeReels: false as const }),
  ...(watch$.mutedKeywords.get().length ? { mutedKeywords: [...watch$.mutedKeywords.get()] } : {}),
  profiles: watch$.profiles.get().map((profile) => {
    const timeline = getTimeline(profile.timelineId)
    return {
      site: profile.site,
      handle: profile.handle,
      ...(profile.url ? { url: profile.url } : {}),
      ...(profile.name ? { name: profile.name } : {}),
      ...(profile.notify !== undefined ? { notify: profile.notify } : {}),
      ...(profile.checkIntervalMinutes ? { checkIntervalMinutes: profile.checkIntervalMinutes } : {}),
      ...(timeline ? { timeline: timeline.name } : {}),
    }
  }),
  timelines: watch$.timelines.get().map((timeline) => ({
    name: timeline.name,
    ...(timeline.checkIntervalMinutes ? { checkIntervalMinutes: timeline.checkIntervalMinutes } : {}),
    ...(timeline.pinned ? { pinned: true } : {}),
    ...(timeline.mediaOnly ? { mediaOnly: true } : {}),
    ...(timeline.emoji ? { emoji: timeline.emoji } : {}),
    ...(watch$.timelineNotify[timeline.id].get() !== undefined ? { notify: watch$.timelineNotify[timeline.id].get() } : {}),
  })),
})

/** A portable source list, with timelines as folders; settings and posts stay in Nora. */
export const exportSourcesOpml = (backup: WatchBackup = createWatchBackup()): string => {
  const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
  })[char]!)
  const sourceOutline = (profile: WatchSourceBackup) =>
    // Its page is left out, as it could be read back as a source of its own.
    profile.site === 'rss'
      ? `<outline type="rss" text="${escape(profile.name || watchSourceLabel(profile))}" xmlUrl="${escape(profile.handle)}" />`
      : `<outline text="${escape(profile.name || watchSourceLabel(profile))}" htmlUrl="${escape(watchProfileUrl({ site: profile.site, handle: profile.handle }))}" />`
  const groups = new Map<string, WatchSourceBackup[]>(backup.timelines.map((timeline) => [timeline.name, []]))
  const outlines: string[] = []
  for (const profile of backup.profiles) {
    if (profile.timeline) {
      if (!groups.has(profile.timeline)) groups.set(profile.timeline, [])
      groups.get(profile.timeline)!.push(profile)
    } else outlines.push(`    ${sourceOutline(profile)}`)
  }
  for (const [name, profiles] of groups) {
    outlines.push(`    <outline text="${escape(name)}">`)
    outlines.push(...profiles.map((profile) => `      ${sourceOutline(profile)}`))
    outlines.push('    </outline>')
  }
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<opml version="2.0">',
    '  <head><title>Nora sources</title></head>', '  <body>', ...outlines, '  </body>', '</opml>', ''].join('\n')
}

/** A source of a backup, when it is one Nora could have watched: its page has to read back as the same source. */
export const validTarget = (site: unknown, handle: unknown): WatchTarget | null => {
  const cleanHandle = text(handle)
  if (typeof site !== 'string' || !Object.hasOwn(watchSiteLabels, site) || !cleanHandle) return null
  const target = { site: site as WatchSite, handle: cleanHandle }
  const parsed = target.site === 'rss' ? getFeedTarget(cleanHandle) : getWatchTarget(watchProfileUrl(target))
  return parsed && watchKey(parsed) === watchKey(target) ? target : null
}

const timelineName = (name: string) => name.trim().toLowerCase()

/** The watch section of a settings backup, cleaned up; undefined when there is none. */
export const normalizeWatchBackup = (value: unknown): WatchBackup | undefined => {
  if (!isObject(value)) return undefined

  const profiles = new Map<string, WatchSourceBackup>()
  for (const item of Array.isArray(value.profiles) ? value.profiles : []) {
    if (!isObject(item)) continue
    const target = validTarget(item.site, item.handle)
    if (!target || profiles.has(watchKey(target))) continue
    const url = text(item.url)
    const name = text(item.name)
    const checkIntervalMinutes = positiveNumber(item.checkIntervalMinutes)
    const timeline = text(item.timeline)
    profiles.set(watchKey(target), {
      ...target,
      ...(url && /^https?:\/\//i.test(url) ? { url } : {}),
      ...(name ? { name } : {}),
      ...(typeof item.notify === 'boolean' ? { notify: item.notify } : {}),
      ...(checkIntervalMinutes ? { checkIntervalMinutes } : {}),
      ...(timeline ? { timeline } : {}),
    })
  }

  const timelines = new Map<string, WatchTimelineBackup>()
  for (const item of Array.isArray(value.timelines) ? value.timelines : []) {
    if (!isObject(item)) continue
    const name = text(item.name)
    if (!name) continue
    const checkIntervalMinutes = positiveNumber(item.checkIntervalMinutes)
    const pinned = item.pinned === true
    const mediaOnly = item.mediaOnly === true
    const emoji = cleanEmoji(item.emoji)
    const notify = typeof item.notify === 'boolean' ? item.notify : undefined
    const existing = timelines.get(timelineName(name))
    if (existing) {
      if (checkIntervalMinutes && !existing.checkIntervalMinutes) existing.checkIntervalMinutes = checkIntervalMinutes
      if (pinned) existing.pinned = true
      if (mediaOnly) existing.mediaOnly = true
      if (emoji && !existing.emoji) existing.emoji = emoji
      // On wins over off, as for the other choices of the same name.
      if (notify !== undefined && !existing.notify) existing.notify = notify
    } else {
      timelines.set(timelineName(name), {
        name,
        ...(checkIntervalMinutes ? { checkIntervalMinutes } : {}),
        ...(pinned ? { pinned } : {}),
        ...(mediaOnly ? { mediaOnly } : {}),
        ...(emoji ? { emoji } : {}),
        ...(notify !== undefined ? { notify } : {}),
      })
    }
  }

  const checkIntervalMinutes = positiveNumber(value.checkIntervalMinutes)
  const mediaLimitMB = positiveNumber(value.mediaLimitMB)
  const postsPerSource = positiveNumber(value.postsPerSource)
  const mutedKeywords = (Array.isArray(value.mutedKeywords) ? value.mutedKeywords : [])
    .filter((keyword) => typeof keyword === 'string')
    .reduce<string[]>(addKeyword, [])
  return {
    ...(checkIntervalMinutes ? { checkIntervalMinutes } : {}),
    ...(typeof value.mediaWifiOnly === 'boolean' ? { mediaWifiOnly: value.mediaWifiOnly } : {}),
    ...(mediaLimitMB ? { mediaLimitMB } : {}),
    ...(postsPerSource ? { postsPerSource: Math.round(postsPerSource) } : {}),
    ...(value.feedPinned === false ? { feedPinned: false as const } : {}),
    ...(cleanEmoji(value.feedEmoji) ? { feedEmoji: cleanEmoji(value.feedEmoji) } : {}),
    ...(value.feedNotify === true ? { feedNotify: true as const } : {}),
    ...(value.instagramIncludeReels === false ? { instagramIncludeReels: false as const } : {}),
    ...(mutedKeywords.length ? { mutedKeywords } : {}),
    // A source's timeline is one the backup has, or it is in none.
    profiles: [...profiles.values()].map(({ timeline, ...source }) => {
      const known = timeline && timelines.get(timelineName(timeline))
      return known ? { ...source, timeline: known.name } : source
    }),
    timelines: [...timelines.values()],
  }
}

/**
 * Adds the sources that are not watched yet, and puts them in their timelines, made when there is
 * none of that name; a source already in a timeline here stays in it. Nothing already watched is
 * taken away; the choices the backup has for a source are taken over, except notifications, which
 * are turned on with watchNotifyKeys and watchNotifyTimelineIds.
 */
export const applyWatchBackup = (backup: WatchBackup): WatchImportResult => {
  let added = 0
  let existing = 0
  batch(() => {
    if (backup.checkIntervalMinutes) watch$.checkIntervalMinutes.set(backup.checkIntervalMinutes)
    if (typeof backup.mediaWifiOnly === 'boolean') watch$.mediaWifiOnly.set(backup.mediaWifiOnly)
    if (backup.mediaLimitMB) watch$.mediaLimitMB.set(backup.mediaLimitMB)
    if (backup.postsPerSource) watch$.postsPerSource.set(backup.postsPerSource)
    if (backup.feedPinned === false) watch$.feedPinned.set(false)
    if (backup.instagramIncludeReels === false) watch$.instagramIncludeReels.set(false)
    // Added to those muted here.
    if (backup.mutedKeywords) watch$.mutedKeywords.set(backup.mutedKeywords.reduce(addKeyword, watch$.mutedKeywords.peek()))
    // What was chosen here stays.
    if (backup.feedEmoji && !watch$.feedEmoji.peek()) watch$.feedEmoji.set(backup.feedEmoji)

    const timelineIds = new Map<string, string>()
    for (const timeline of backup.timelines) {
      const same = watch$.timelines.peek().find((t) => timelineName(t.name) === timelineName(timeline.name))
      if (same) {
        if (timeline.pinned && !same.pinned) watch$.updateTimeline(same.id, { pinned: true })
        if (timeline.emoji && !same.emoji) watch$.updateTimeline(same.id, { emoji: timeline.emoji })
        if (timeline.checkIntervalMinutes && !same.checkIntervalMinutes) {
          watch$.updateTimeline(same.id, { checkIntervalMinutes: timeline.checkIntervalMinutes })
        }
        timelineIds.set(timelineName(timeline.name), same.id)
      } else {
        const id = watch$.createTimeline(timeline.name, [])
        if (timeline.pinned) watch$.updateTimeline(id, { pinned: true })
        // How a timeline already here is shown stays as it was chosen here.
        if (timeline.mediaOnly) watch$.updateTimeline(id, { mediaOnly: true })
        if (timeline.emoji) watch$.updateTimeline(id, { emoji: timeline.emoji })
        if (timeline.checkIntervalMinutes) watch$.updateTimeline(id, { checkIntervalMinutes: timeline.checkIntervalMinutes })
        timelineIds.set(timelineName(timeline.name), id)
      }
      // Off needs no permission, and on is left for watchNotifyTimelineIds; a choice made here stays.
      const id = timelineIds.get(timelineName(timeline.name))!
      if (timeline.notify === false && watch$.timelineNotify[id].peek() === undefined) watch$.setTimelineNotify(id, false)
    }

    const current = new Map(watch$.profiles.peek().map((profile) => [profile.key, profile]))
    for (const source of backup.profiles) {
      const key = watchKey(source)
      const profile = current.get(key)
      if (profile) {
        existing++
      } else {
        watch$.watch({ site: source.site, handle: source.handle })
        added++
      }
      const patch: Partial<WatchedProfile> = {}
      if (source.url && !profile?.url) patch.url = source.url
      if (source.name && !profile?.name) patch.name = source.name
      // Turned on only through enableWatchNotifications, which asks the system for permission first;
      // turning off needs no permission.
      if (source.notify === false) patch.notify = false
      if (source.checkIntervalMinutes) patch.checkIntervalMinutes = source.checkIntervalMinutes
      const timelineId = source.timeline && timelineIds.get(timelineName(source.timeline))
      if (timelineId && !getTimeline(profile?.timelineId)) patch.timelineId = timelineId
      if (Object.keys(patch).length) watch$.updateProfile(key, patch)
    }
  })
  return { added, existing }
}

/** The sources of a backup that notify, to turn on once permission is given on this device. */
export const watchNotifyKeys = (backup: WatchBackup) =>
  backup.profiles.filter((source) => source.notify).map(watchKey)

/**
 * The timelines of a backup that notify, by the id of the one here of the same name, once the backup
 * is applied; undefined for the whole feed. To turn on once permission is given on this device.
 */
export const watchNotifyTimelineIds = (backup: WatchBackup): (string | undefined)[] => [
  ...(backup.feedNotify ? [undefined] : []),
  ...backup.timelines
    .filter((timeline) => timeline.notify)
    .map((timeline) => watch$.timelines.peek().find((t) => timelineName(t.name) === timelineName(timeline.name))?.id)
    .filter((id): id is string => Boolean(id)),
]

// The feeds the sites have for a source: /r/name/.rss, /@user.rss, /profile/handle/rss.
const FEED_SUFFIX = /(?:\/\.?|\.)(?:rss|atom)$/i

/** The profile a link is of: its page, or the RSS feed its site has for it. */
const profileFromUrl = (value: string): WatchTarget | null => {
  const link = value.trim()
  if (!link) return null
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(link) ? link : `https://${link}`
  const target = getWatchTarget(url)
  if (target) return target
  try {
    const parsed = new URL(url)
    if (!FEED_SUFFIX.test(parsed.pathname)) return null
    // Mastodon also has /users/name.atom, of the profile /@name.
    parsed.pathname = parsed.pathname.replace(FEED_SUFFIX, '').replace(/^\/users\/([^/]+)$/, '/@$1')
    parsed.search = ''
    return getWatchTarget(parsed.toString())
  } catch {
    return null
  }
}

/** The source a link is of: a profile on one of the sites, or else a web feed. */
export const sourceFromUrl = (value: string): WatchTarget | null => profileFromUrl(value) || getFeedTarget(value)

interface ListedSource {
  target: WatchTarget
  // What the list calls a web feed, until it is read.
  name?: string
  folder?: string
}

const OUTLINE_TAG = /<(\/?)outline\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gi
const ATTRIBUTE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

const attributesOf = (source: string) => {
  const attributes: Record<string, string> = {}
  for (const match of source.matchAll(ATTRIBUTE)) {
    attributes[match[1].toLowerCase()] = decodeEntities(match[2] ?? match[3] ?? '')
  }
  return attributes
}

/** The sources of an OPML file, each in the folder it is in: a folder is an outline with no link. */
const parseOpml = (opml: string) => {
  const sources: ListedSource[] = []
  const folders: string[] = []
  const foldersWithLinks = new Set<string>()
  let unrecognized = 0
  // The name of each open outline that is a folder; undefined for one that is a source.
  const open: (string | undefined)[] = []
  for (const [, closing, attributeSource, selfClosing] of opml.matchAll(OUTLINE_TAG)) {
    if (closing) {
      open.pop()
      continue
    }
    const attributes = attributesOf(attributeSource)
    const links = [attributes.htmlurl, attributes.xmlurl, attributes.url].filter(Boolean)
    const folder = links.length ? undefined : text(attributes.title) || text(attributes.text)
    if (folder) folders.push(folder)
    if (links.length) {
      for (const ancestor of open) {
        if (ancestor) foldersWithLinks.add(timelineName(ancestor))
      }
      // Of a web feed, only its own address: its page may have others.
      const target = links.map(profileFromUrl).find(Boolean) || (attributes.xmlurl && getFeedTarget(attributes.xmlurl))
      if (target) {
        const name = target.site === 'rss' ? text(attributes.title) || text(attributes.text) : undefined
        sources.push({ target, name, folder: open.findLast(Boolean) })
      } else {
        unrecognized++
      }
    }
    if (!selfClosing) {
      open.push(folder)
    }
  }
  // Truly empty folders can be saved as templates; folders with unsupported feeds are skipped.
  return { sources, folders: folders.filter((name) => !foldersWithLinks.has(timelineName(name))), unrecognized }
}

/** The sources of plain text: links one per line, or apart by spaces or commas; a line starting with # is not read. */
const parseLinks = (list: string) => {
  const sources: ListedSource[] = []
  let unrecognized = 0
  for (const line of list.split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue
    for (const link of line.split(/[\s,]+/).filter(Boolean)) {
      const target = sourceFromUrl(link)
      if (target) {
        sources.push({ target })
      } else {
        unrecognized++
      }
    }
  }
  return { sources, folders: [], unrecognized }
}

/** The sources of an OPML file or of a list of links, with the OPML folders as timelines. */
export const parseSourceList = (list: string): SourceListImport => {
  const { sources, folders, unrecognized } = /<outline\b/i.test(list) ? parseOpml(list) : parseLinks(list)
  const profiles = new Map<string, WatchSourceBackup>()
  const timelines = new Map<string, WatchTimelineBackup>()
  for (const name of folders) {
    if (!timelines.has(timelineName(name))) timelines.set(timelineName(name), { name })
  }
  for (const { target, name, folder } of sources) {
    const key = watchKey(target)
    // A source in more than one folder is in the first.
    if (profiles.has(key)) continue
    const source = name ? { ...target, name } : target
    if (!folder) {
      profiles.set(key, source)
      continue
    }
    const timeline = timelines.get(timelineName(folder)) || { name: folder }
    timelines.set(timelineName(folder), timeline)
    profiles.set(key, { ...source, timeline: timeline.name })
  }
  return { profiles: [...profiles.values()], timelines: [...timelines.values()], unrecognized }
}
