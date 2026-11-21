import { type Crawler, crawlDueFeeds } from './crawl/service.ts'
import {
  backfillCanonicalUrls,
  CANONICAL_BACKFILL_LIMIT,
} from './dedupe/service.ts'
import { recordCronRun } from './monitoring/service.ts'
import { backfillPreviews, PREVIEW_BACKFILL_LIMIT } from './previews/service.ts'

export async function runCron(
  db: D1Database,
  crawler: Crawler,
  now: () => number,
) {
  const stages: [string, () => Promise<unknown>][] = [
    ['poll', () => crawlDueFeeds(db, crawler, now)],
    [
      'canonical backfill',
      () => backfillCanonicalUrls(db, CANONICAL_BACKFILL_LIMIT),
    ],
    ['preview backfill', () => backfillPreviews(db, PREVIEW_BACKFILL_LIMIT)],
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
  await recordCronRun(db, now(), errors)
}
