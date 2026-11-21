import {
  type AppStatus,
  cronState,
  type Health,
  type RetryEnrichResult,
} from '@feed-reader/shared/monitoring'
import { Hono } from 'hono'
import { z } from 'zod'
import { readCronRecord } from '../cron.ts'

type Env = { Bindings: { DB: D1Database } }

const EnrichCounts = z.object({
  pending: z.number().int(),
  failed: z.number().int(),
})

export function statusRoutes(now: () => number = Date.now) {
  const app = new Hono<Env>()

  app.get('/health', async c => {
    const record = await readCronRecord(c.env.DB)
    const ok = cronState(record, now()).kind === 'ok'
    const health: Health = { ok, lastCronAt: record.lastCronAt }
    return c.json(health, ok ? 200 : 503)
  })

  app.get('/status', async c => {
    const db = c.env.DB
    const [record, counts] = await Promise.all([
      readCronRecord(db),
      db
        .prepare(
          "SELECT (SELECT count(*) FROM entries WHERE enrich_state = 'pending') AS pending, (SELECT count(*) FROM entries WHERE enrich_state = 'failed') AS failed",
        )
        .first(),
    ])
    const status: AppStatus = { ...record, enrich: EnrichCounts.parse(counts) }
    return c.json(status)
  })

  app.post('/status/enrich/retry', async c => {
    const result = await c.env.DB.prepare(
      "UPDATE entries SET enrich_state = 'pending', enrich_attempts = 0, lease_until = NULL WHERE enrich_state = 'failed'",
    ).run()
    const retried: RetryEnrichResult = { retried: result.meta.changes }
    return c.json(retried)
  })

  return app
}
