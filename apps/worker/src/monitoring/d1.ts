import { CronRecord } from '@feed-reader/shared/monitoring'
import { z } from 'zod'

const StateRow = z.object({ key: z.string(), value: z.unknown() })

export async function recordCronRun(
  db: D1Database,
  at: number,
  errors: string[],
) {
  await db
    .prepare(
      `INSERT INTO app_state (key, value) VALUES ('last_cron_at', ?1), ('last_cron_error', ?2)
ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    )
    .bind(at, errors.length > 0 ? errors.join('\n') : null)
    .run()
}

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
