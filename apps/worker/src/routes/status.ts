import { cronState, type Health } from '@feed-reader/shared/status'
import { Hono } from 'hono'
import { readCronRecord } from '../cron.ts'

type Env = { Bindings: { DB: D1Database } }

export function statusRoutes(now: () => number = Date.now) {
  const app = new Hono<Env>()

  app.get('/health', async c => {
    const record = await readCronRecord(c.env.DB)
    const ok = cronState(record, now()).kind === 'ok'
    const health: Health = { ok, lastCronAt: record.lastCronAt }
    return c.json(health, ok ? 200 : 503)
  })

  return app
}
