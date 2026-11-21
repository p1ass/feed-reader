import {
  CANONICAL_URL_VERSION,
  canonicalUrl,
} from '@feed-reader/shared/canonical-url'
import type { FetchStatus } from '@feed-reader/shared/crawl'
import { FeedId } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'
import type { ParsedEntry } from './feed/parse.ts'
import { type Crawler, fetchFeed } from './fetch-feed.ts'
import { derivePreview, PREVIEW_VERSION } from './preview.ts'
import { type FetchOutcome, schedule } from './schedule.ts'

export const DueFeed = z.object({
  id: FeedId,
  url: z.string(),
  etag: z.string().nullable(),
  last_modified: z.string().nullable(),
  interval_sec: z.number().int(),
  error_count: z.number().int(),
})
export type DueFeed = ReturnType<typeof DueFeed.parse>

export const BATCH_LIMIT = 50

export type PollSummary = Partial<Record<FetchStatus | 'save-failed', number>>

export async function pollDueFeeds(
  db: D1Database,
  crawler: Crawler,
  now: () => number,
): Promise<PollSummary> {
  const { results } = await db
    .prepare(
      'SELECT id, url, etag, last_modified, interval_sec, error_count FROM feeds WHERE next_fetch_at <= ? ORDER BY next_fetch_at LIMIT ?',
    )
    .bind(now(), BATCH_LIMIT)
    .all()
  const feeds = DueFeed.array().parse(results)

  const summary: PollSummary = {}
  const count = (key: keyof PollSummary) => {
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
        const outcome = await fetchFeed(
          { url: feed.url, etag: feed.etag, lastModified: feed.last_modified },
          crawler,
          now,
        )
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

function groupByHost(feeds: DueFeed[]) {
  const groups = new Map<string, DueFeed[]>()
  for (const feed of feeds) {
    const host = new URL(feed.url).host
    groups.set(host, [...(groups.get(host) ?? []), feed])
  }
  return groups
}

export async function saveOutcome(
  db: D1Database,
  feed: DueFeed,
  outcome: FetchOutcome,
  now: number,
) {
  const next = schedule(
    {
      etag: feed.etag,
      lastModified: feed.last_modified,
      intervalSec: feed.interval_sec,
      errorCount: feed.error_count,
    },
    outcome,
    now,
  )
  const entries = outcome.kind === 'ok' ? outcome.feed.entries : []
  const siteUrl = outcome.kind === 'ok' ? outcome.feed.siteUrl : null
  const fetched = outcome.kind === 'ok' || outcome.kind === 'not-modified'
  const movedTo = fetched ? outcome.movedTo : null
  await db.batch([
    ...(movedTo === null
      ? []
      : [
          db
            .prepare(
              'UPDATE feeds SET url = ?1 WHERE id = ?2 AND NOT EXISTS (SELECT 1 FROM feeds WHERE url = ?1)',
            )
            .bind(movedTo, feed.id),
        ]),
    ...entries.map(entry => {
      const upsert = entryUpsert(feed.id, entry, siteUrl, now)
      return db.prepare(upsert.sql).bind(...upsert.params)
    }),
    db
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
        now,
        fetched ? now : null,
        next.nextFetchAt,
        siteUrl,
        feed.id,
      ),
  ])
}

const feedBodyShown = 'content_ja_html IS NULL AND fulltext_html IS NULL'

const applyFeedEdit = `url = excluded.url, title = excluded.title, author = excluded.author, published_at = excluded.published_at, content_html = excluded.content_html,
  excerpt = CASE WHEN ${feedBodyShown} THEN excluded.excerpt ELSE excerpt END,
  thumbnail_url = CASE WHEN ${feedBodyShown} THEN excluded.thumbnail_url ELSE thumbnail_url END,
  preview_version = CASE WHEN ${feedBodyShown} THEN excluded.preview_version ELSE preview_version END`

export function entryUpsert(
  feedId: number,
  entry: ParsedEntry,
  siteUrl: string | null,
  now: number,
) {
  const preview = derivePreview(entry.contentHtml, entry.url ?? siteUrl)
  return {
    sql: `INSERT INTO entries (feed_id, guid, url, canonical_url, canonical_version, title, author, published_at, content_html, excerpt, thumbnail_url, preview_version, created_at)
VALUES (?1, ?2, ?3, CASE WHEN EXISTS (SELECT 1 FROM entries WHERE canonical_url = ?4 AND feed_id = ?1) THEN NULL ELSE ?4 END, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
ON CONFLICT (feed_id, guid) DO UPDATE SET ${applyFeedEdit},
  canonical_url = CASE WHEN url IS excluded.url THEN canonical_url END,
  canonical_version = CASE WHEN url IS excluded.url THEN canonical_version ELSE 0 END
WHERE (url, title, author, published_at, content_html) IS NOT (excluded.url, excluded.title, excluded.author, excluded.published_at, excluded.content_html)
ON CONFLICT (canonical_url) WHERE canonical_url IS NOT NULL DO UPDATE SET feed_id = excluded.feed_id, guid = excluded.guid, ${applyFeedEdit}
WHERE (SELECT is_aggregator FROM feeds WHERE id = entries.feed_id) = 1 AND (SELECT is_aggregator FROM feeds WHERE id = excluded.feed_id) = 0`,
    params: [
      feedId,
      entry.guid,
      entry.url,
      canonicalUrl(entry.url),
      CANONICAL_URL_VERSION,
      entry.title,
      entry.author,
      entry.publishedAt,
      entry.contentHtml,
      preview.excerpt,
      preview.thumbnail_url,
      PREVIEW_VERSION,
      now,
    ],
  }
}
