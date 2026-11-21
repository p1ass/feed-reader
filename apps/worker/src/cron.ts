import { CronRecord } from '@feed-reader/shared/monitoring'
import { z } from 'zod'
import { backfillCanonicalUrls, CANONICAL_BACKFILL_LIMIT } from './dedupe.ts'
import type { Crawler } from './fetch-feed.ts'
import { pollDueFeeds } from './poll.ts'
import { BACKFILL_LIMIT, backfillPreviews } from './preview.ts'

export async function runCron(
  db: D1Database,
  crawler: Crawler,
  now: () => number,
) {
  const stages: [string, () => Promise<unknown>][] = [
    ['poll', () => pollDueFeeds(db, crawler, now)],
    [
      'canonical backfill',
      () => backfillCanonicalUrls(db, CANONICAL_BACKFILL_LIMIT),
    ],
    ['preview backfill', () => backfillPreviews(db, BACKFILL_LIMIT)],
  ]
  const errors: string[] = []
  for (const [name, run] of stages) {
    try {
      console.log(name, JSON.stringify(await run()))
    } catch (e) {
      console.error(name, e)
      errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  await db
    .prepare(
      `INSERT INTO app_state (key, value) VALUES ('last_cron_at', ?1), ('last_cron_error', ?2)
ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    )
    .bind(now(), errors.length > 0 ? errors.join('\n') : null)
    .run()
}

const StateRow = z.object({ key: z.string(), value: z.unknown() })

export async function readCronRecord(db: D1Database): Promise<CronRecord> {
  const { results } = await db
    .prepare(
      "SELECT key, value FROM app_state WHERE key IN ('last_cron_at', 'last_cron_error')",
    )
    .all()
  const values = new Map(
    StateRow.array()
      .parse(results)
      .map(row => [row.key, row.value]),
  )
  return CronRecord.parse({
    lastCronAt: values.get('last_cron_at') ?? null,
    lastCronError: values.get('last_cron_error') ?? null,
  })
}
