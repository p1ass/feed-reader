import { FeedId } from '@feed-reader/shared/subscriptions'
import { Hono } from 'hono'
import { z } from 'zod'
import { resolveIcon } from '../icons.ts'

type Env = { Bindings: { DB: D1Database; USER_AGENT: string } }

const DAY_MS = 24 * 60 * 60 * 1000
const RETRY_FAILED_MS = 7 * DAY_MS
const REFRESH_MS = 30 * DAY_MS

const CachedIcon = z.object({
  content_type: z.string().nullable(),
  bytes: z.union([z.instanceof(Uint8Array), z.array(z.number())]).nullable(),
  fetched_at: z.number(),
  failed: z.number(),
})

export function iconRoutes(
  now: () => number = Date.now,
  fetcher: typeof fetch = fetch,
) {
  async function refresh(db: D1Database, feedId: FeedId, userAgent: string) {
    const feed = await db
      .prepare('SELECT url, site_url FROM feeds WHERE id = ?')
      .bind(feedId)
      .first<{ url: string; site_url: string | null }>()
    if (!feed) return null
    const resolved = await resolveIcon(
      feed.site_url ?? new URL(feed.url).origin,
      userAgent,
      fetcher,
    )
    const icon: z.infer<typeof CachedIcon> = {
      content_type: resolved?.contentType ?? null,
      bytes: resolved?.bytes ?? null,
      fetched_at: now(),
      failed: resolved ? 0 : 1,
    }
    await db
      .prepare(
        `INSERT INTO feed_icons (feed_id, content_type, bytes, fetched_at, failed) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (feed_id) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes,
          fetched_at = excluded.fetched_at, failed = excluded.failed`,
      )
      .bind(feedId, icon.content_type, icon.bytes, icon.fetched_at, icon.failed)
      .run()
    return icon
  }

  const app = new Hono<Env>()

  app.get('/feeds/:id/icon', async c => {
    const id = z.coerce.number().pipe(FeedId).safeParse(c.req.param('id'))
    if (!id.success) return c.json({ error: 'bad id' }, 400)
    const db = c.env.DB
    const cached = await db
      .prepare(
        'SELECT content_type, bytes, fetched_at, failed FROM feed_icons WHERE feed_id = ?',
      )
      .bind(id.data)
      .first()
    const stored = cached ? CachedIcon.parse(cached) : null
    const stale =
      !stored ||
      now() - stored.fetched_at > (stored.failed ? RETRY_FAILED_MS : REFRESH_MS)
    const icon = stale ? await refresh(db, id.data, c.env.USER_AGENT) : stored
    if (!icon) return c.json({ error: 'not found' }, 404)
    if (icon.failed || !icon.bytes || !icon.content_type) {
      return c.body(null, 404, { 'Cache-Control': 'public, max-age=86400' })
    }
    const headers: Record<string, string> = {
      'Content-Type': icon.content_type,
      'Cache-Control': 'public, max-age=2592000',
      'X-Content-Type-Options': 'nosniff',
    }
    if (icon.content_type === 'image/svg+xml') {
      headers['Content-Security-Policy'] =
        "default-src 'none'; style-src 'unsafe-inline'"
    }
    return c.body(new Uint8Array(icon.bytes), 200, headers)
  })

  return app
}
