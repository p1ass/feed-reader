import type { FeedHealth } from '@feed-reader/shared/crawl'
import { FeedId, FeedSource } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'
import { FeedHealthRow, HEALTH_COLUMNS, type ScheduledFetch } from './model.ts'

export const DueFeed = z.object({
  id: FeedId,
  url: z.string(),
  source: FeedSource,
  etag: z.string().nullable(),
  last_modified: z.string().nullable(),
  interval_sec: z.number().int(),
  error_count: z.number().int(),
})
export type DueFeed = z.infer<typeof DueFeed>

const DUE_FEED_COLUMNS =
  'id, url, source, etag, last_modified, interval_sec, error_count'

export async function dueFeeds(
  db: D1Database,
  now: number,
  limit: number,
): Promise<DueFeed[]> {
  const { results } = await db
    .prepare(
      `SELECT ${DUE_FEED_COLUMNS} FROM feeds WHERE next_fetch_at <= ? ORDER BY next_fetch_at LIMIT ?`,
    )
    .bind(now, limit)
    .all()
  return DueFeed.array().parse(results)
}

export async function feedToFetch(
  db: D1Database,
  id: FeedId,
): Promise<DueFeed | null> {
  const row = await db
    .prepare(`SELECT ${DUE_FEED_COLUMNS} FROM feeds WHERE id = ?`)
    .bind(id)
    .first()
  return row ? DueFeed.parse(row) : null
}

export async function feedHealthOf(
  db: D1Database,
  id: FeedId,
): Promise<FeedHealth> {
  const row = await db
    .prepare(`SELECT ${HEALTH_COLUMNS} FROM feeds WHERE id = ?`)
    .bind(id)
    .first()
  return FeedHealthRow.parse(row)
}

export function moveFeedUrl(db: D1Database, id: FeedId, url: string) {
  return db
    .prepare(
      'UPDATE feeds SET url = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM feeds WHERE url = ?1)',
    )
    .bind(url, id)
}

export function saveSchedule(
  db: D1Database,
  id: FeedId,
  next: ScheduledFetch,
  fetched: { at: number; reached: boolean; siteUrl: string | null },
) {
  return db
    .prepare(
      'UPDATE feeds SET etag = ?, last_modified = ?, interval_sec = ?, error_count = ?, last_error = ?, last_fetch_status = ?, last_fetched_at = ?, last_success_at = coalesce(?, last_success_at), next_fetch_at = ?, site_url = coalesce(site_url, ?) WHERE id = ?',
    )
    .bind(
      next.etag,
      next.lastModified,
      next.intervalSec,
      next.errorCount,
      next.lastError,
      next.status,
      fetched.at,
      fetched.reached ? fetched.at : null,
      next.nextFetchAt,
      fetched.siteUrl,
      id,
    )
}
