import { z } from 'zod'

export const CRON_STALE_MS = 20 * 60 * 1000

export const CronRecord = z.object({
  lastCronAt: z.number().int().nullable(),
  lastCronError: z.string().nullable(),
})
export type CronRecord = z.infer<typeof CronRecord>

export type CronState =
  | { kind: 'ok' }
  | { kind: 'stale'; lastCronAt: number | null }
  | { kind: 'failed'; error: string }

export function cronState(record: CronRecord, now: number): CronState {
  if (record.lastCronAt === null || now - record.lastCronAt > CRON_STALE_MS) {
    return { kind: 'stale', lastCronAt: record.lastCronAt }
  }
  if (record.lastCronError !== null) {
    return { kind: 'failed', error: record.lastCronError }
  }
  return { kind: 'ok' }
}

export const AppStatus = CronRecord.extend({
  enrich: z.object({
    pending: z.number().int(),
    failed: z.number().int(),
  }),
})
export type AppStatus = z.infer<typeof AppStatus>

export const RetryEnrichResult = z.object({ retried: z.number().int() })
export type RetryEnrichResult = z.infer<typeof RetryEnrichResult>

export const Health = z.object({
  ok: z.boolean(),
  lastCronAt: z.number().int().nullable(),
})
export type Health = z.infer<typeof Health>
