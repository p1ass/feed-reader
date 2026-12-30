import { resolveHref } from '../html.ts'
import {
  asArray,
  attr,
  decodeRawText,
  isNode,
  parseXml,
  textOf,
  type XmlNode,
} from '../xml.ts'

export type ParsedEntry = {
  guid: string
  url: string | null
  title: string | null
  author: string | null
  publishedAt: number | null
  contentHtml: string | null
}

export type ParsedFeed = {
  title: string | null
  siteUrl: string | null
  entries: ParsedEntry[]
}

export type ParseResult =
  | { ok: true; feed: ParsedFeed }
  | { ok: false; message: string }

export function parseFeed(xml: string): ParseResult {
  let doc: XmlNode
  try {
    doc = parseXml(xml)
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
  if (isNode(doc.rss)) return parseRss(doc.rss.channel, doc.rss.channel)
  if (isNode(doc.RDF)) return parseRss(doc.RDF.channel, doc.RDF)
  if (isNode(doc.feed)) return parseAtom(doc.feed)
  return { ok: false, message: 'not an RSS or Atom document' }
}

function parseRss(channel: unknown, itemParent: unknown): ParseResult {
  if (!isNode(channel)) return { ok: false, message: 'RSS without channel' }
  const items = isNode(itemParent) ? asArray(itemParent.item) : []
  return {
    ok: true,
    feed: {
      title: textOf(channel.title),
      siteUrl: rssLink(channel.link),
      entries: items.filter(isNode).flatMap(item => {
        const url = relayedUrl(rssLink(item.link))
        const title = textOf(item.title)
        const publishedAt = parseDate(
          textOf(item.pubDate) ?? textOf(item.date) ?? textOf(item.issued),
        )
        const guid =
          textOf(item.guid) ??
          attr(item, 'about') ??
          url ??
          fallbackGuid(title, publishedAt)
        if (!guid) return []
        return [
          {
            guid,
            url,
            title,
            author: textOf(item.creator) ?? textOf(item.author),
            publishedAt,
            contentHtml: textOf(item.encoded) ?? textOf(item.description),
          },
        ]
      }),
    },
  }
}

function parseAtom(feed: XmlNode): ParseResult {
  return {
    ok: true,
    feed: {
      title: textOf(feed.title),
      siteUrl: atomLink(feed.link),
      entries: asArray(feed.entry)
        .filter(isNode)
        .flatMap(entry => {
          const url = atomLink(entry.link)
          const title = textOf(entry.title)
          const publishedAt = parseDate(
            textOf(entry.published) ?? textOf(entry.updated),
          )
          const guid =
            textOf(entry.id) ?? url ?? fallbackGuid(title, publishedAt)
          if (!guid) return []
          const author = asArray(entry.author)[0]
          return [
            {
              guid,
              url,
              title,
              author: isNode(author) ? textOf(author.name) : textOf(author),
              publishedAt,
              contentHtml:
                atomContent(entry.content) ?? atomContent(entry.summary),
            },
          ]
        }),
    },
  }
}

function rssLink(links: unknown): string | null {
  for (const link of asArray(links)) {
    if (typeof link === 'string' && link.trim()) return link.trim()
  }
  return atomLink(links)
}

const RELAYS: readonly { host: string; path: string; param: string }[] = [
  { host: 'www.bing.com', path: '/news/apiclick.aspx', param: 'url' },
]

function relayedUrl(link: string | null): string | null {
  if (link === null || !URL.canParse(link)) return link
  const url = new URL(link)
  const relay = RELAYS.find(r => r.host === url.host && r.path === url.pathname)
  const target = relay && url.searchParams.get(relay.param)
  return (target && resolveHref(target)?.href) || link
}

function atomLink(links: unknown): string | null {
  const candidates = asArray(links).filter(isNode)
  const alternate =
    candidates.find(l => attr(l, 'rel') === 'alternate') ??
    candidates.find(l => attr(l, 'rel') === null)
  return attr(alternate, 'href')
}

function atomContent(node: unknown): string | null {
  const first = asArray(node)[0]
  const raw = textOf(first)
  if (raw === null) return null
  switch (attr(first, 'type')) {
    case 'xhtml':
      return raw.replace(/^<div[^>]*>([\s\S]*)<\/div>$/, '$1').trim() || null
    case 'text':
    case null:
      return escapeHtml(decodeRawText(raw))
    default:
      return decodeRawText(raw)
  }
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>]/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] ?? c,
  )
}

function parseDate(value: string | null): number | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

function fallbackGuid(title: string | null, publishedAt: number | null) {
  return title && publishedAt !== null ? `${title}@${publishedAt}` : null
}
