export interface PostMedia {
  type: 'photo' | 'video'
  url: string
  fileName: string
}

interface Variant {
  bitrate?: number
  content_type?: string
  url?: string
}

interface MediaNode {
  type?: string
  media_url_https?: string
  video_info?: { variants?: Variant[] | null } | null
}

interface PostNode {
  rest_id?: string
  edit_control?: { edit_tweet_ids?: string[] | null } | null
  // Where X's new web client has it.
  media_entities2?: MediaNode[] | null
  // The old client's; the new one leaves only links in `entities.media`.
  legacy?: { extended_entities?: { media?: MediaNode[] | null } | null; entities?: { media?: MediaNode[] | null } | null } | null
}

/** The id in the address of a post, as of `/nasa/status/1/photo/2` or `/i/status/1`. */
export const getPostId = (pathname: string) => pathname.match(/^\/[^/]+\/status\/(\d+)(?:\/|$)/)?.[1]

const isPost = (node: PostNode, id: string) =>
  Boolean(node.media_entities2 || node.legacy) &&
  (node.rest_id === id || node.edit_control?.edit_tweet_ids?.includes(id) === true)

/** Found by the post's own id: the media itself links to another post when it was shared from there. */
function findPost(node: unknown, id: string): PostNode | undefined {
  if (typeof node !== 'object' || node === null) {
    return
  }
  if (!Array.isArray(node) && isPost(node, id)) {
    return node
  }
  for (const value of Object.values(node)) {
    const found = findPost(value, id)
    if (found) {
      return found
    }
  }
}

const bestVideoUrl = (variants: Variant[]) =>
  variants
    .filter((variant) => variant.url && variant.content_type === 'video/mp4')
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0))[0]?.url

/** The photos and videos of a post, each at its best quality; undefined when the response is not of the post. */
export function getPostMedia(res: string, id: string): PostMedia[] | undefined {
  if (!res.includes(id)) {
    return
  }
  const post = findPost(JSON.parse(res), id)
  if (!post) {
    return
  }
  const nodes = post.media_entities2 ?? post.legacy?.extended_entities?.media ?? post.legacy?.entities?.media ?? []
  const found = nodes.flatMap((node): { type: PostMedia['type']; url: string; ext: string }[] => {
    if (node.video_info) {
      const url = bestVideoUrl(node.video_info.variants ?? [])
      return url ? [{ type: 'video', url, ext: 'mp4' }] : []
    }
    if (node.type !== 'photo' || !node.media_url_https) {
      return []
    }
    const url = new URL(node.media_url_https)
    url.searchParams.set('name', 'orig')
    return [{ type: 'photo', url: url.href, ext: url.pathname.match(/\.(\w+)$/)?.[1] ?? 'jpg' }]
  })
  return found.map(({ type, url, ext }, index) => ({
    type,
    url,
    fileName: `${id}${found.length > 1 ? `_${index + 1}` : ''}.${ext}`,
  }))
}
