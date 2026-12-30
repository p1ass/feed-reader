import type {
  Discovery,
  DiscoveryFailure,
  FeedSource,
} from '@feed-reader/shared/subscriptions'
import type { Crawler, FetchOutcome, ParsedFeed } from '../crawl/model.ts'
import {
  fetchFeed,
  fetchPage,
  type PageOutcome,
  parsePage,
  renderPage,
} from '../crawl/service.ts'
import { decodeEntities, resolveHref, tagAttributes } from '../html.ts'

export type Found = { url: string; title: string | null }

type PageEntry = Extract<Discovery, { kind: 'page' }>['entries'][number]

export type RawDiscovery =
  | { kind: 'feed'; feed: Found }
  | { kind: 'candidates'; candidates: Found[] }
  | { kind: 'page'; page: Found; source: FeedSource; entries: PageEntry[] }
  | DiscoveryFailure

const CONVENTIONAL_PATHS = [
  '/feed',
  '/rss',
  '/atom.xml',
  '/index.xml',
  '/feed.xml',
]

const MAX_JSON_PROBES = 5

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
      { url: only.url, source: 'feed', etag: null, lastModified: null },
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
  let emptyFeed: Found | null = null
  for (const path of CONVENTIONAL_PATHS) {
    const probe = new URL(path, url.origin).href
    const outcome = await fetchFeed(
      { url: probe, source: 'feed', etag: null, lastModified: null },
      crawler,
      now,
    )
    if (outcome.kind !== 'ok') continue
    const feed = { url: probe, title: outcome.feed.title }
    if (outcome.feed.entries.length > 0) return { kind: 'feed', feed }
    emptyFeed ??= feed
  }
  const page = await pageOf(html, pageUrl, crawler, now)
  if (!page) {
    return emptyFeed
      ? { kind: 'feed', feed: emptyFeed }
      : { kind: 'not-found', url: url.href }
  }
  return {
    kind: 'page',
    page: { url: page.url, title: page.feed.title },
    source: page.source,
    entries: page.feed.entries.map(entry => ({
      title: entry.title ?? entry.guid,
      published_at: entry.publishedAt,
    })),
  }
}

type ArticlePage = { url: string; source: FeedSource; feed: ParsedFeed }

async function pageOf(
  html: string,
  pageUrl: string,
  crawler: Crawler,
  now: () => number,
): Promise<ArticlePage | null> {
  const parsed = parsePage(html, pageUrl)
  const listed: ArticlePage | null = parsed.ok
    ? { url: pageUrl, source: 'page', feed: parsed.feed }
    : null
  if (listed && hasDates(listed.feed)) return listed
  const json = await jsonPageOf(html, pageUrl, crawler, now)
  if (json) return json
  // 日付のない一覧はサイトのメニューかもしれないので、描画して日付のある一覧が現れるか確認する
  const rendered = await renderPage(pageUrl, crawler)
  return rendered.kind === 'ok' && (!listed || hasDates(rendered.feed))
    ? { url: pageUrl, source: 'rendered-page', feed: rendered.feed }
    : listed
}

async function jsonPageOf(
  html: string,
  pageUrl: string,
  crawler: Crawler,
  now: () => number,
): Promise<ArticlePage | null> {
  for (const url of jsonLinks(html, pageUrl).slice(0, MAX_JSON_PROBES)) {
    const outcome = await fetchFeed(
      { url, source: 'page', etag: null, lastModified: null },
      crawler,
      now,
    )
    if (outcome.kind === 'ok' && hasDates(outcome.feed)) {
      return { url, source: 'page', feed: outcome.feed }
    }
  }
  return null
}

function hasDates(feed: ParsedFeed): boolean {
  return feed.entries.some(entry => entry.publishedAt !== null)
}

function jsonLinks(html: string, pageUrl: string): string[] {
  const { host } = new URL(pageUrl)
  const urls = html
    .matchAll(/="([^"\s]+\.json(?:\?[^"\s]*)?)"/g)
    .flatMap(([, value = '']) => {
      const url = resolveHref(decodeEntities(value), pageUrl)
      if (url?.host !== host) return []
      // v はキャッシュの更新用の値で、残すと同じ一覧を二重に購読できてしまう
      url.searchParams.delete('v')
      return [url.href]
    })
  return [...new Set(urls)]
}

function pageFailure(
  url: string,
  page: Extract<PageOutcome, { kind: 'network-error' | 'http-error' }>,
): DiscoveryFailure {
  switch (page.kind) {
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
