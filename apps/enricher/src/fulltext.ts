import { isAllowed, parseRobots, type Robots } from '@feed-reader/shared/robots'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import { htmlToText } from './blocks.ts'

const TIMEOUT_MS = 20_000
const MAX_BYTES = 5_000_000
const HOST_GAP_MS = 1_000

export type FullTextOutcome =
  | { kind: 'extracted'; html: string }
  | { kind: 'skipped'; reason: string }

export function createPageFetcher(userAgent: string) {
  const productToken = userAgent.split('/')[0] ?? userAgent
  const robotsCache = new Map<string, Promise<Robots | 'unreachable'>>()
  const hostQueue = new Map<string, Promise<unknown>>()

  const robots = (origin: string) => {
    let hit = robotsCache.get(origin)
    if (!hit) {
      hit = get(`${origin}/robots.txt`).then(
        async res => {
          if (res.ok) return parseRobots(await res.text())
          return res.status >= 400 && res.status < 500 ? [] : 'unreachable'
        },
        () => 'unreachable' as const,
      )
      robotsCache.set(origin, hit)
    }
    return hit
  }

  const get = (url: string) =>
    fetch(url, {
      headers: { 'User-Agent': userAgent, Accept: 'text/html,*/*;q=0.5' },
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

  const oneAtATime = <T>(host: string, task: () => Promise<T>): Promise<T> => {
    const previous = hostQueue.get(host) ?? Promise.resolve()
    const run = previous.then(task, task)
    hostQueue.set(
      host,
      run.then(
        () => sleep(HOST_GAP_MS),
        () => sleep(HOST_GAP_MS),
      ),
    )
    return run
  }

  return async function fullText(pageUrl: string): Promise<FullTextOutcome> {
    let url: URL
    try {
      url = new URL(pageUrl)
    } catch {
      return { kind: 'skipped', reason: 'invalid url' }
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { kind: 'skipped', reason: 'not http' }
    }
    return oneAtATime(url.host, async () => {
      const rules = await robots(url.origin)
      if (rules === 'unreachable') {
        return { kind: 'skipped', reason: 'robots.txt unreachable' }
      }
      if (!isAllowed(rules, productToken, url.pathname + url.search)) {
        return { kind: 'skipped', reason: 'robots.txt disallows' }
      }
      try {
        const res = await get(url.href)
        const type = res.headers.get('Content-Type') ?? ''
        if (!res.ok) return { kind: 'skipped', reason: `http ${res.status}` }
        if (!type.includes('html')) {
          return { kind: 'skipped', reason: `content-type ${type}` }
        }
        const body = await res.text()
        if (body.length > MAX_BYTES) {
          return { kind: 'skipped', reason: 'page too large' }
        }
        const html = extractArticle(body, res.url || url.href)
        return html
          ? { kind: 'extracted', html }
          : { kind: 'skipped', reason: 'readability found no article' }
      } catch (e) {
        return {
          kind: 'skipped',
          reason: e instanceof Error ? e.message : String(e),
        }
      }
    })
  }
}

export function extractArticle(html: string, pageUrl: string): string | null {
  const { document } = parseHTML(html)
  const article = new Readability(document as unknown as Document).parse()
  if (!article?.content) return null
  const { document: out } = parseHTML(
    `<!doctype html><html><body>${article.content}</body></html>`,
  )
  for (const [selector, attr] of [
    ['a[href]', 'href'],
    ['img[src]', 'src'],
    ['source[src]', 'src'],
    ['video[src]', 'src'],
  ] as const) {
    for (const el of Array.from(out.querySelectorAll(selector))) {
      try {
        el.setAttribute(
          attr,
          new URL(el.getAttribute(attr) ?? '', pageUrl).href,
        )
      } catch {}
    }
  }
  return out.body.innerHTML
}

export function pickBody(
  fulltext: FullTextOutcome,
  contentHtml: string | null,
): { fulltextHtml: string | null; bodyHtml: string } {
  const feedHtml = contentHtml ?? ''
  if (
    fulltext.kind === 'extracted' &&
    htmlToText(fulltext.html).length > htmlToText(feedHtml).length
  ) {
    return { fulltextHtml: fulltext.html, bodyHtml: fulltext.html }
  }
  return { fulltextHtml: null, bodyHtml: feedHtml }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
