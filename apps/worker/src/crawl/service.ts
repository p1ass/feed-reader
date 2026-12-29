import type { FeedHealth } from '@feed-reader/shared/crawl'
import type { FeedId } from '@feed-reader/shared/subscriptions'
import { entryUpsert } from '../entries/service.ts'
import { createRenderer, type RenderPage } from './browser.ts'
import {
  type DueFeed,
  dueFeeds,
  feedHealthOf,
  feedToFetch,
  moveFeedUrl,
  saveSchedule,
} from './d1.ts'
import { fetchFeed } from './fetch.ts'
import {
  type Crawler,
  deliveryOf,
  type FetchOutcome,
  type FetchTarget,
  schedule,
} from './model.ts'

export {
  fetchFeed,
  fetchPage,
  type PageOutcome,
  renderPage,
} from './fetch.ts'
export { parsePage } from './page.ts'

export type { Crawler }

export type CrawlerEnv = { USER_AGENT: string; BROWSER: Fetcher }

export function createCrawler(env: CrawlerEnv, render?: RenderPage): Crawler {
  return {
    userAgent: env.USER_AGENT,
    render: render ?? createRenderer(env.BROWSER),
  }
}

export type { RenderPage }

export const CRAWL_BATCH_LIMIT = 50

export type CrawlSummary = Partial<
  Record<FetchOutcome['kind'] | 'save-failed', number>
>

export async function saveOutcome(
  db: D1Database,
  feed: DueFeed,
  outcome: FetchOutcome,
  now: number,
) {
  const next = schedule(
    {
      source: feed.source,
      etag: feed.etag,
      lastModified: feed.last_modified,
      intervalSec: feed.interval_sec,
      errorCount: feed.error_count,
    },
    outcome,
    now,
  )
  const delivery = deliveryOf(outcome)
  await db.batch([
    ...(delivery.movedTo === null
      ? []
      : [moveFeedUrl(db, feed.id, delivery.movedTo)]),
    ...delivery.entries.map(entry => {
      const upsert = entryUpsert(feed.id, entry, delivery.siteUrl, now)
      return db.prepare(upsert.sql).bind(...upsert.params)
    }),
    saveSchedule(db, feed.id, next, {
      at: now,
      reached: delivery.reached,
      siteUrl: delivery.siteUrl,
    }),
  ])
}

export async function recordFirstFetch(
  db: D1Database,
  id: FeedId,
  outcome: FetchOutcome,
  now: number,
) {
  const feed = await feedToFetch(db, id)
  if (!feed) throw new Error(`feed ${id} disappeared before saving`)
  await saveOutcome(db, feed, outcome, now)
}

export async function refetchFeed(
  db: D1Database,
  crawler: Crawler,
  id: FeedId,
  now: () => number,
): Promise<FeedHealth | null> {
  const feed = await feedToFetch(db, id)
  if (!feed) return null
  const outcome = await fetchFeed(fetchTargetOf(feed), crawler, now)
  await saveOutcome(db, feed, outcome, now())
  return feedHealthOf(db, id)
}

function fetchTargetOf(feed: DueFeed): FetchTarget {
  return {
    url: feed.url,
    source: feed.source,
    etag: feed.etag,
    lastModified: feed.last_modified,
  }
}

function groupByHost(feeds: DueFeed[]) {
  return Map.groupBy(feeds, feed => new URL(feed.url).host)
}

export async function crawlDueFeeds(
  db: D1Database,
  crawler: Crawler,
  now: () => number,
): Promise<CrawlSummary> {
  const feeds = await dueFeeds(db, now(), CRAWL_BATCH_LIMIT)
  const summary: CrawlSummary = {}
  const count = (key: keyof CrawlSummary) => {
    summary[key] = (summary[key] ?? 0) + 1
  }
  let writes = Promise.resolve()
  const serialized = (write: () => Promise<void>) => {
    const next = writes.then(write)
    writes = next.catch(() => {})
    return next
  }
  await Promise.all(
    [...groupByHost(feeds).values()].map(async hostFeeds => {
      for (const feed of hostFeeds) {
        const outcome = await fetchFeed(fetchTargetOf(feed), crawler, now)
        try {
          await serialized(() => saveOutcome(db, feed, outcome, now()))
          count(outcome.kind)
        } catch (e) {
          console.error('save failed', feed.url, e)
          count('save-failed')
        }
      }
    }),
  )
  return summary
}
