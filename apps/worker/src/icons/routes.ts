import { FeedId } from '@feed-reader/shared/subscriptions'
import { Hono } from 'hono'
import { idParam, parseOr400 } from '../request.ts'
import { iconSiteOf, type StoredIcon, storedIcon, storeIcon } from './d1.ts'
import { isStale } from './model.ts'
import { resolveIcon } from './resolve.ts'

type Env = { Bindings: { DB: D1Database; USER_AGENT: string } }

export function iconRoutes(
  now: () => number = Date.now,
  fetcher: typeof fetch = fetch,
) {
  async function refresh(db: D1Database, feedId: FeedId, userAgent: string) {
    const site = await iconSiteOf(db, feedId)
    if (site === null) return null
    const resolved = await resolveIcon(site, userAgent, fetcher)
    const icon: StoredIcon = {
      content_type: resolved?.contentType ?? null,
      bytes: resolved?.bytes ?? null,
      fetched_at: now(),
      failed: resolved ? 0 : 1,
    }
    await storeIcon(db, feedId, icon)
    return icon
  }

  const app = new Hono<Env>()

  app.get('/feeds/:id/icon', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const db = c.env.DB
    const stored = await storedIcon(db, id)
    const icon =
      !stored || isStale(stored, now())
        ? await refresh(db, id, c.env.USER_AGENT)
        : stored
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
