import type { FeedId } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'

const StoredIcon = z.object({
  content_type: z.string().nullable(),
  bytes: z.union([z.instanceof(Uint8Array), z.array(z.number())]).nullable(),
  fetched_at: z.number(),
  failed: z.number(),
})
export type StoredIcon = z.infer<typeof StoredIcon>

const IconSource = z.object({
  url: z.string(),
  site_url: z.string().nullable(),
})

export async function storedIcon(
  db: D1Database,
  feedId: FeedId,
): Promise<StoredIcon | null> {
  const row = await db
    .prepare(
      'SELECT content_type, bytes, fetched_at, failed FROM feed_icons WHERE feed_id = ?',
    )
    .bind(feedId)
    .first()
  return row ? StoredIcon.parse(row) : null
}

export async function iconSiteOf(
  db: D1Database,
  feedId: FeedId,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT url, site_url FROM feeds WHERE id = ?')
    .bind(feedId)
    .first()
  if (!row) return null
  const feed = IconSource.parse(row)
  return feed.site_url ?? new URL(feed.url).origin
}

export async function storeIcon(
  db: D1Database,
  feedId: FeedId,
  icon: StoredIcon,
) {
  await db
    .prepare(
      `INSERT INTO feed_icons (feed_id, content_type, bytes, fetched_at, failed) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (feed_id) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes,
        fetched_at = excluded.fetched_at, failed = excluded.failed`,
    )
    .bind(feedId, icon.content_type, icon.bytes, icon.fetched_at, icon.failed)
    .run()
}
