import {
  type AppStatus,
  cronState,
  type Health,
  type RetryEnrichResult,
} from '@feed-reader/shared/monitoring'
import { Hono } from 'hono'
import { enrichCounts, retryFailed } from '../enrich/service.ts'
import { readCronRecord } from './d1.ts'

type Env = { Bindings: { DB: D1Database } }

export function monitoringRoutes(now: () => number = Date.now) {
  const app = new Hono<Env>()

  app.get('/health', async c => {
    const record = await readCronRecord(c.env.DB)
    const ok = cronState(record, now()).kind === 'ok'
    const health: Health = { ok, lastCronAt: record.lastCronAt }
    return c.json(health, ok ? 200 : 503)
  })

  app.get('/status', async c => {
    const db = c.env.DB
    const [record, enrich] = await Promise.all([
      readCronRecord(db),
      enrichCounts(db),
    ])
    const status: AppStatus = { ...record, enrich }
    return c.json(status)
  })

  app.post('/status/enrich/retry', async c => {
    const retried: RetryEnrichResult = { retried: await retryFailed(c.env.DB) }
    return c.json(retried)
  })

  return app
}
