import type { DiscoveryFailure } from '@feed-reader/shared/subscriptions'
import type { FetchOutcome } from '../crawl/model.ts'
import {
  type Crawler,
  fetchFeed,
  fetchPage,
  type PageOutcome,
} from '../crawl/service.ts'
import { resolveHref, tagAttributes } from '../html.ts'

export type Found = { url: string; title: string | null }

export type RawDiscovery =
  | { kind: 'feed'; feed: Found }
  | { kind: 'candidates'; candidates: Found[] }
  | DiscoveryFailure

const CONVENTIONAL_PATHS = [
  '/feed',
  '/rss',
  '/atom.xml',
  '/index.xml',
  '/feed.xml',
]

const FEED_TYPES = new Set(['application/rss+xml', 'application/atom+xml'])

export function parseHttpUrl(input: string): URL | DiscoveryFailure {
  if (!URL.canParse(input.trim())) {
    return { kind: 'invalid-url', message: 'URL として解釈できません' }
  }
  const url = resolveHref(input.trim())
  if (!url) {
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
  const page = await fetchPage(url, crawler)
  switch (page.kind) {
    case 'robots-disallowed':
    case 'network-error':
    case 'http-error':
      return pageFailure(url.href, page)
    case 'feed':
      return { kind: 'feed', feed: { url: page.url, title: page.feed.title } }
    case 'html':
      return discoverFromHtml(url, page.html, page.url, crawler, now)
  }
}

async function discoverFromHtml(
  url: URL,
  html: string,
  pageUrl: string,
  crawler: Crawler,
  now: () => number,
): Promise<RawDiscovery> {
  const links = alternateLinks(html, pageUrl)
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

function pageFailure(
  url: string,
  page: Extract<
    PageOutcome,
    { kind: 'robots-disallowed' | 'network-error' | 'http-error' }
  >,
): DiscoveryFailure {
  switch (page.kind) {
    case 'robots-disallowed':
      return { kind: 'blocked-by-robots', url }
    case 'network-error':
      return { kind: 'fetch-error', url, message: page.message }
    case 'http-error':
      return { kind: 'fetch-error', url, message: `HTTP ${page.status}` }
  }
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

function alternateLinks(html: string, pageUrl: string): Found[] {
  const base = tagAttributes(html, 'base')
    .map(a => a.get('href'))
    .find(Boolean)
  const baseUrl = (base && resolveHref(base, pageUrl)?.href) || pageUrl
  const found = new Map<string, Found>()
  for (const attrs of tagAttributes(html, 'link')) {
    const rel = (attrs.get('rel') ?? '').toLowerCase().split(/\s+/)
    const type = (attrs.get('type') ?? '').toLowerCase().trim()
    const href = attrs.get('href')
    if (!rel.includes('alternate') || !FEED_TYPES.has(type) || !href) continue
    const url = resolveHref(href, baseUrl)
    if (url && !found.has(url.href)) {
      found.set(url.href, { url: url.href, title: attrs.get('title') || null })
    }
  }
  return [...found.values()]
}
