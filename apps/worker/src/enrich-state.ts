import { z } from 'zod'

const EnrichState = z.enum(['pending', 'leased', 'done', 'failed'])

export type EnrichStatus =
  | { state: 'pending'; attempts: number }
  | { state: 'leased'; attempts: number; leaseUntil: number }
  | { state: 'done'; attempts: number; enrichedAt: number }
  | { state: 'failed'; attempts: number }

export type EnrichEvent =
  | { kind: 'lease'; now: number; leaseMs: number }
  | { kind: 'complete'; now: number }
  | { kind: 'fail'; now: number }

export const MAX_ATTEMPTS = 5

export function transition(
  status: EnrichStatus,
  event: EnrichEvent,
): EnrichStatus | null {
  switch (event.kind) {
    case 'lease':
      if (!isLeasable(status, event.now)) return null
      return {
        state: 'leased',
        attempts: status.attempts,
        leaseUntil: event.now + event.leaseMs,
      }
    case 'complete':
      return {
        state: 'done',
        attempts: status.attempts,
        enrichedAt: status.state === 'done' ? status.enrichedAt : event.now,
      }
    case 'fail': {
      if (status.state !== 'leased') return null
      const attempts = status.attempts + 1
      return attempts < MAX_ATTEMPTS
        ? { state: 'pending', attempts }
        : { state: 'failed', attempts }
    }
  }
}

export function isLeasable(status: EnrichStatus, now: number): boolean {
  return (
    status.state === 'pending' ||
    (status.state === 'leased' && status.leaseUntil <= now)
  )
}

export const LEASABLE_SQL =
  "(enrich_state = 'pending' OR (enrich_state = 'leased' AND lease_until <= ?))"

const StatusRow = z.object({
  enrich_state: EnrichState,
  enrich_attempts: z.number().int(),
  lease_until: z.number().int().nullable(),
  enriched_at: z.number().int().nullable(),
})
export type StatusRow = z.infer<typeof StatusRow>

export function statusFromRow(input: unknown): EnrichStatus {
  const row = StatusRow.parse(input)
  const attempts = row.enrich_attempts
  switch (row.enrich_state) {
    case 'pending':
      return { state: 'pending', attempts }
    case 'leased':
      return { state: 'leased', attempts, leaseUntil: row.lease_until ?? 0 }
    case 'done':
      return { state: 'done', attempts, enrichedAt: row.enriched_at ?? 0 }
    case 'failed':
      return { state: 'failed', attempts }
  }
}

export function statusToRow(status: EnrichStatus): StatusRow {
  return {
    enrich_state: status.state,
    enrich_attempts: status.attempts,
    lease_until: status.state === 'leased' ? status.leaseUntil : null,
    enriched_at: status.state === 'done' ? status.enrichedAt : null,
  }
}
