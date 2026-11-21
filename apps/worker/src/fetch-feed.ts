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

export const FEED_ACCEPT =
  'application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1'

export const MAX_BODY_BYTES = 10 * 1024 * 1024

export const MAX_REDIRECTS = 5
const REDIRECTS = new Set([301, 302, 303, 307, 308])
const PERMANENT_REDIRECTS = new Set([301, 308])

export type CrawlResult =
  | { kind: 'robots-disallowed' }
  | { kind: 'network-error'; message: string }
  | {
      kind: 'response'
      res: Response
      body: Uint8Array
      url: string
      movedTo: string | null
    }

export async function crawl(
  url: URL,
  headers: Headers,
  crawler: Crawler,
): Promise<CrawlResult> {
  headers.set('User-Agent', crawler.userAgent)
  let current = url
  let permanent = true
  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    const robots = await crawler.robots(current.origin)
    if (robots === 'unreachable') {
      return {
        kind: 'network-error',
        message: `robots.txt unreachable at ${current.origin}`,
      }
    }
    if (
      !isAllowed(
        robots,
        crawler.productToken,
        current.pathname + current.search,
      )
    ) {
      return { kind: 'robots-disallowed' }
    }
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
      return {
        kind: 'response',
        res,
        body: await readCapped(res),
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

async function readCapped(res: Response): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.byteLength
    if (size > MAX_BODY_BYTES) {
      throw new Error(`response exceeds ${MAX_BODY_BYTES} bytes`)
    }
    chunks.push(chunk)
  }
  const body = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.byteLength
  }
  return body
}

export async function fetchFeed(
  target: FetchTarget,
  crawler: Crawler,
  now: () => number,
): Promise<FetchOutcome> {
  const headers = new Headers({ Accept: FEED_ACCEPT })
  if (target.etag) headers.set('If-None-Match', target.etag)
  if (target.lastModified) headers.set('If-Modified-Since', target.lastModified)
  const result = await crawl(new URL(target.url), headers, crawler)
  if (result.kind !== 'response') return result
  const { res, body } = result

  const fetched = {
    etag: res.headers.get('ETag'),
    lastModified: res.headers.get('Last-Modified'),
    movedTo: result.movedTo,
  }
  if (res.status === 304) return { kind: 'not-modified', ...fetched }
  if (!res.ok) {
    return {
      kind: 'http-error',
      status: res.status,
      retryAfterSec: parseRetryAfter(res.headers.get('Retry-After'), now()),
    }
  }
  const parsed = parseFeed(decodeBody(body, res.headers.get('Content-Type')))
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
  return { kind: 'ok', feed, ...fetched }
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
