import { asArray, attr, isNode, parseXml } from '../xml.ts'

export type OpmlFeed = {
  url: string
  title: string
  siteUrl: string | null
}

export type OpmlFolder = {
  name: string
  feeds: OpmlFeed[]
}

export type Opml = {
  folders: OpmlFolder[]
  unfiled: OpmlFeed[]
}

export function parseOpml(xml: string): Opml {
  const root = parseXml(xml).opml
  const body = isNode(root) ? root.body : undefined
  const top = isNode(body) ? asArray(body.outline) : []
  const folders: OpmlFolder[] = []
  const unfiled: OpmlFeed[] = []
  for (const outline of top) {
    const feed = toFeed(outline)
    if (feed) {
      unfiled.push(feed)
      continue
    }
    const name = attr(outline, 'title') ?? attr(outline, 'text')
    if (!name) continue
    folders.push({ name, feeds: collectFeeds(outline) })
  }
  return { folders, unfiled }
}

function collectFeeds(outline: unknown): OpmlFeed[] {
  if (!isNode(outline)) return []
  return asArray(outline.outline).flatMap(child => {
    const feed = toFeed(child)
    return feed ? [feed] : collectFeeds(child)
  })
}

function toFeed(outline: unknown): OpmlFeed | null {
  const url = attr(outline, 'xmlUrl')
  if (!url) return null
  return {
    url,
    title: attr(outline, 'title') ?? attr(outline, 'text') ?? url,
    siteUrl: attr(outline, 'htmlUrl'),
  }
}
