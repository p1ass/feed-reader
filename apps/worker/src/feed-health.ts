import { FetchStatus } from '@feed-reader/shared'
import { FailingStatus, type FeedHealth } from '@feed-reader/shared/reader'
import { z } from 'zod'

export const FAILING_ERROR_COUNT = 3

export const HEALTH_COLUMNS =
  'last_fetch_status, error_count, last_error, last_success_at'

export const FeedHealthRow = z
  .object({
    last_fetch_status: z.nullable(FetchStatus),
    error_count: z.number().int(),
    last_error: z.string().nullable(),
    last_success_at: z.number().int().nullable(),
  })
  .transform((row): FeedHealth => {
    const status = FailingStatus.safeParse(row.last_fetch_status)
    if (!status.success) return { kind: 'ok' }
    if (
      status.data !== 'robots-disallowed' &&
      row.error_count < FAILING_ERROR_COUNT
    ) {
      return { kind: 'ok' }
    }
    return {
      kind: 'failing',
      status: status.data,
      errorCount: row.error_count,
      lastError: row.last_error,
      lastSuccessAt: row.last_success_at,
    }
  })
