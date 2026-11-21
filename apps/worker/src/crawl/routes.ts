import { FeedId } from '@feed-reader/shared/subscriptions'
import { Hono } from 'hono'
import { idParam, parseOr400 } from '../request.ts'
import type { Crawler } from './fetch.ts'
import { refetchFeed } from './service.ts'

type Env = { Bindings: { DB: D1Database; USER_AGENT: string } }

export function crawlRoutes(
  crawlerFor: (userAgent: string) => Crawler,
  now: () => number,
) {
  const app = new Hono<Env>()

  app.post('/feeds/:id/refetch', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const health = await refetchFeed(
      c.env.DB,
      crawlerFor(c.env.USER_AGENT),
      id,
      now,
    )
    if (!health) return c.json({ error: 'not found' }, 404)
    return c.json(health)
  })

  return app
}
