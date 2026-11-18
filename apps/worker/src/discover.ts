import type { DiscoveryFailure } from '@feed-reader/shared/subscriptions'
import { parseFeed } from './feed/parse.ts'
import { type Crawler, crawl, decodeBody, fetchFeed } from './fetch-feed.ts'
import type { FetchOutcome } from './schedule.ts'

export type Found = { url: string; title: string | null }

export type RawDiscovery =
  | { kind: 'feed'; feed: Found }
  | { kind: 'candidates'; candidates: Found[] }
  | DiscoveryFailure

export const CONVENTIONAL_PATHS = [
  '/feed',
  '/rss',
  '/atom.xml',
  '/index.xml',
  '/feed.xml',
]

const PAGE_ACCEPT =
  'text/html, application/xhtml+xml, application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.1'

export function parseHttpUrl(input: string): URL | DiscoveryFailure {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return { kind: 'invalid-url', message: 'URL として解釈できません' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      kind: 'invalid-url',
      message: 'http か https の URL を入力してください',
    }
  }
  url.hash = ''
  return url
}

export async function discover(
  input: string,
  crawler: Crawler,
  now: () => number,
): Promise<RawDiscovery> {
  const url = parseHttpUrl(input)
  if (!(url instanceof URL)) return url
  const page = await crawl(url, new Headers({ Accept: PAGE_ACCEPT }), crawler)
  switch (page.kind) {
    case 'robots-disallowed':
      return { kind: 'blocked-by-robots', url: url.href }
    case 'network-error':
      return { kind: 'fetch-error', url: url.href, message: page.message }
  }
  const { res, body } = page
  if (!res.ok) {
    return { kind: 'fetch-error', url: url.href, message: `HTTP ${res.status}` }
  }
  const pageUrl = res.url || url.href
  const text = decodeBody(body, res.headers.get('Content-Type'))
  const parsed = parseFeed(text)
  if (parsed.ok) {
    return { kind: 'feed', feed: { url: pageUrl, title: parsed.feed.title } }
  }

  const links = alternateLinks(text, pageUrl)
  const [only] = links
  if (links.length > 1) return { kind: 'candidates', candidates: links }
  if (only) {
    const outcome = await fetchFeed(
      { url: only.url, etag: null, lastModified: null },
      crawler,
      now,
    )
    return outcome.kind === 'ok'
      ? {
          kind: 'feed',
          feed: { url: only.url, title: outcome.feed.title ?? only.title },
        }
      : failureOf(only.url, outcome)
  }

  for (const path of CONVENTIONAL_PATHS) {
    const probe = new URL(path, url.origin).href
    const outcome = await fetchFeed(
      { url: probe, etag: null, lastModified: null },
      crawler,
      now,
    )
    if (outcome.kind === 'ok') {
      return { kind: 'feed', feed: { url: probe, title: outcome.feed.title } }
    }
  }
  return { kind: 'not-found', url: url.href }
}

export function failureOf(
  url: string,
  outcome: Exclude<FetchOutcome, { kind: 'ok' }>,
): DiscoveryFailure {
  switch (outcome.kind) {
    case 'robots-disallowed':
      return { kind: 'blocked-by-robots', url }
    case 'parse-error':
      return { kind: 'not-found', url }
    case 'network-error':
      return { kind: 'fetch-error', url, message: outcome.message }
    case 'http-error':
      return { kind: 'fetch-error', url, message: `HTTP ${outcome.status}` }
    case 'not-modified':
      return { kind: 'fetch-error', url, message: 'HTTP 304' }
  }
}

const FEED_TYPES = new Set(['application/rss+xml', 'application/atom+xml'])

export function alternateLinks(html: string, pageUrl: string): Found[] {
  const base = tagAttributes(html, 'base').find(a => a.href)?.href
  const baseUrl = base ? new URL(base, pageUrl).href : pageUrl
  const found = new Map<string, Found>()
  for (const attrs of tagAttributes(html, 'link')) {
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
    const type = (attrs.type ?? '').toLowerCase().trim()
    if (!rel.includes('alternate') || !FEED_TYPES.has(type) || !attrs.href) {
      continue
    }
    let href: URL
    try {
      href = new URL(attrs.href, baseUrl)
    } catch {
      continue
    }
    if (href.protocol !== 'http:' && href.protocol !== 'https:') continue
    if (!found.has(href.href)) {
      found.set(href.href, { url: href.href, title: attrs.title || null })
    }
  }
  return [...found.values()]
}

function tagAttributes(html: string, tag: string) {
  const tags = html.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'gi'))
  return [...tags].map(([, raw = '']) => {
    const attrs: Record<string, string> = {}
    for (const m of raw.matchAll(
      /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g,
    )) {
      const name = m[1]?.toLowerCase()
      if (name) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
    }
    return attrs
  })
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  laquo: '«',
  raquo: '»',
  ndash: '–',
  mdash: '—',
  middot: '·',
  hellip: '…',
}

function decodeEntities(s: string) {
  return s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n =
        code[1] === 'x' || code[1] === 'X'
          ? Number.parseInt(code.slice(2), 16)
          : Number(code.slice(1))
      return Number.isNaN(n) ? whole : String.fromCodePoint(n)
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole
  })
}
