import { isAllowed, parseRobots, type Robots } from '@feed-reader/shared/robots'
import { parseFeed } from './feed/parse.ts'
import { type FetchOutcome, parseRetryAfter } from './schedule.ts'

export type FetchTarget = {
  url: string
  etag: string | null
  lastModified: string | null
}

export type Crawler = {
  userAgent: string
  productToken: string
  robots: (origin: string) => Promise<Robots | 'unreachable'>
}

const TIMEOUT_MS = 20_000
const ROBOTS_TTL_MS = 24 * 60 * 60 * 1000

export function createCrawler(userAgent: string): Crawler {
  const cache = new Map<
    string,
    { at: number; robots: Promise<Robots | 'unreachable'> }
  >()
  return {
    userAgent,
    productToken: userAgent.split('/')[0] ?? userAgent,
    robots(origin) {
      const hit = cache.get(origin)
      if (hit && Date.now() - hit.at < ROBOTS_TTL_MS) return hit.robots
      const robots = fetchRobots(origin, userAgent)
      cache.set(origin, { at: Date.now(), robots })
      return robots
    },
  }
}

async function fetchRobots(
  origin: string,
  userAgent: string,
): Promise<Robots | 'unreachable'> {
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { 'User-Agent': userAgent },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) return parseRobots(await res.text())
    if (res.status >= 400 && res.status < 500) return []
    return 'unreachable'
  } catch {
    return 'unreachable'
  }
}

export async function fetchFeed(
  target: FetchTarget,
  crawler: Crawler,
  now: () => number,
): Promise<FetchOutcome> {
  const url = new URL(target.url)
  const robots = await crawler.robots(url.origin)
  if (robots === 'unreachable') {
    return {
      kind: 'network-error',
      message: `robots.txt unreachable at ${url.origin}`,
    }
  }
  if (!isAllowed(robots, crawler.productToken, url.pathname + url.search)) {
    return { kind: 'robots-disallowed' }
  }

  const headers = new Headers({
    'User-Agent': crawler.userAgent,
    Accept:
      'application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1',
  })
  if (target.etag) headers.set('If-None-Match', target.etag)
  if (target.lastModified) headers.set('If-Modified-Since', target.lastModified)

  let res: Response
  let body: ArrayBuffer
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
    body = await res.arrayBuffer()
  } catch (e) {
    return {
      kind: 'network-error',
      message: e instanceof Error ? e.message : String(e),
    }
  }

  const validators = {
    etag: res.headers.get('ETag'),
    lastModified: res.headers.get('Last-Modified'),
  }
  if (res.status === 304) return { kind: 'not-modified', ...validators }
  if (!res.ok) {
    return {
      kind: 'http-error',
      status: res.status,
      retryAfterSec: parseRetryAfter(res.headers.get('Retry-After'), now()),
    }
  }
  const parsed = parseFeed(
    decodeBody(new Uint8Array(body), res.headers.get('Content-Type')),
  )
  if (!parsed.ok) return { kind: 'parse-error', message: parsed.message }
  return { kind: 'ok', feed: parsed.feed, ...validators }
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
