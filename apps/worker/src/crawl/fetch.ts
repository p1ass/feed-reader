import { browserHeaders } from '@feed-reader/shared/browser-headers'
import { readCapped } from '../response.ts'
import {
  type Crawler,
  type FetchOutcome,
  type FetchTarget,
  parseRetryAfter,
} from './model.ts'
import { parsePage, parseRenderedPage } from './page.ts'
import { type ParsedFeed, parseFeed } from './parse.ts'

const TIMEOUT_MS = 20_000

const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1'
const PAGE_ACCEPT =
  'text/html, application/xhtml+xml, application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.1'

const FORMATS = {
  feed: { accept: FEED_ACCEPT, parse: parseFeed },
  page: { accept: PAGE_ACCEPT, parse: parsePage },
}

const MAX_BODY_BYTES = 10 * 1024 * 1024
const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const PERMANENT_REDIRECTS = new Set([301, 308])

type CrawlResult =
  | { kind: 'network-error'; message: string }
  | {
      kind: 'response'
      res: Response
      body: Uint8Array
      url: string
      movedTo: string | null
    }

async function crawl(
  url: URL,
  accept: string,
  userAgent: string,
  extraHeaders: Record<string, string> = {},
): Promise<CrawlResult> {
  const headers = new Headers({
    ...browserHeaders(userAgent, accept),
    ...extraHeaders,
  })
  let current = url
  let permanent = true
  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    try {
      const res = await fetch(current, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const location = res.headers.get('Location')
      if (
        REDIRECTS.has(res.status) &&
        location !== null &&
        URL.canParse(location, current)
      ) {
        await res.body?.cancel()
        permanent &&= PERMANENT_REDIRECTS.has(res.status)
        current = new URL(location, current)
        continue
      }
      const body = await readCapped(res, MAX_BODY_BYTES)
      if (body === null) {
        return {
          kind: 'network-error',
          message: `response exceeds ${MAX_BODY_BYTES} bytes`,
        }
      }
      return {
        kind: 'response',
        res,
        body,
        url: current.href,
        movedTo: permanent && hops > 0 ? current.href : null,
      }
    } catch (e) {
      return {
        kind: 'network-error',
        message: e instanceof Error ? e.message : String(e),
      }
    }
  }
  return {
    kind: 'network-error',
    message: `more than ${MAX_REDIRECTS} redirects from ${url.href}`,
  }
}

export async function fetchFeed(
  target: FetchTarget,
  crawler: Crawler,
  now: () => number,
): Promise<FetchOutcome> {
  switch (target.source) {
    case 'feed':
    case 'page':
      return fetchDocument(
        target,
        FORMATS[target.source],
        crawler.userAgent,
        now,
      )
    case 'rendered-page':
      return renderPage(target.url, crawler)
  }
}

export async function renderPage(
  url: string,
  crawler: Crawler,
): Promise<FetchOutcome> {
  try {
    const page = await crawler.render(url)
    if (page.status < 200 || page.status >= 300) {
      return { kind: 'http-error', status: page.status, retryAfterSec: null }
    }
    const parsed = parseRenderedPage(page, page.url)
    return parsed.ok
      ? {
          kind: 'ok',
          feed: parsed.feed,
          etag: null,
          lastModified: null,
          movedTo: null,
        }
      : { kind: 'parse-error', message: parsed.message }
  } catch (e) {
    return {
      kind: 'network-error',
      message: e instanceof Error ? e.message : String(e),
    }
  }
}

async function fetchDocument(
  target: FetchTarget,
  format: (typeof FORMATS)[keyof typeof FORMATS],
  userAgent: string,
  now: () => number,
): Promise<FetchOutcome> {
  const conditional: Record<string, string> = {}
  if (target.etag) conditional['If-None-Match'] = target.etag
  if (target.lastModified)
    conditional['If-Modified-Since'] = target.lastModified
  const result = await crawl(
    new URL(target.url),
    format.accept,
    userAgent,
    conditional,
  )
  if (result.kind !== 'response') return result
  const { res, body } = result

  const validators = {
    etag: res.headers.get('ETag'),
    lastModified: res.headers.get('Last-Modified'),
    movedTo: result.movedTo,
  }
  if (res.status === 304) return { kind: 'not-modified', ...validators }
  if (!res.ok) {
    return {
      kind: 'http-error',
      status: res.status,
      retryAfterSec: parseRetryAfter(res.headers.get('Retry-After'), now()),
    }
  }
  const parsed = format.parse(
    decodeBody(body, res.headers.get('Content-Type')),
    result.url,
  )
  if (!parsed.ok) return { kind: 'parse-error', message: parsed.message }
  const base = result.url
  const feed = {
    ...parsed.feed,
    siteUrl: absoluteUrl(parsed.feed.siteUrl, base),
    entries: parsed.feed.entries.map(entry => ({
      ...entry,
      url: absoluteUrl(entry.url, base),
    })),
  }
  return { kind: 'ok', feed, ...validators }
}

export type PageOutcome =
  | { kind: 'network-error'; message: string }
  | { kind: 'http-error'; status: number }
  | { kind: 'feed'; url: string; feed: ParsedFeed }
  | { kind: 'html'; url: string; html: string }

export async function fetchPage(
  url: URL,
  { userAgent }: Pick<Crawler, 'userAgent'>,
): Promise<PageOutcome> {
  const result = await crawl(url, PAGE_ACCEPT, userAgent)
  if (result.kind !== 'response') return result
  const { res, body } = result
  if (!res.ok) return { kind: 'http-error', status: res.status }
  const text = decodeBody(body, res.headers.get('Content-Type'))
  const parsed = parseFeed(text)
  return parsed.ok
    ? { kind: 'feed', url: result.url, feed: parsed.feed }
    : { kind: 'html', url: result.url, html: text }
}

function absoluteUrl(url: string | null, base: string) {
  if (url === null || URL.canParse(url)) return url
  return URL.canParse(url, base) ? new URL(url, base).href : null
}

export function decodeBody(
  bytes: Uint8Array,
  contentType: string | null,
): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200))
  const label =
    contentType?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<\?xml[^>]*encoding=["']([\w-]+)["']/i)?.[1] ??
    'utf-8'
  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
