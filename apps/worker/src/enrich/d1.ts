import { LeasedEntry } from '@feed-reader/shared/enrich'
import type { EntryId } from '@feed-reader/shared/entries'
import { z } from 'zod'
import {
  type EnrichColumns,
  type EnrichStatus,
  LEASABLE_SQL,
  type StoredEnrichment,
} from './model.ts'

const EnrichState = z.enum(['pending', 'leased', 'done', 'failed'])

const StatusRow = z.object({
  enrich_state: EnrichState,
  enrich_attempts: z.number().int(),
  lease_until: z.number().int().nullable(),
  enriched_at: z.number().int().nullable(),
})
type StatusRow = z.infer<typeof StatusRow>

const StoredRow = z.object({
  published_at: z.number().int().nullable(),
  content_html: z.string().nullable(),
  fulltext_html: z.string().nullable(),
  title_ja: z.string().nullable(),
  content_ja_html: z.string().nullable(),
  summary: z.string().nullable(),
  base: z.string().nullable(),
})

function statusFromRow(input: unknown): EnrichStatus {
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

function statusToRow(status: EnrichStatus): StatusRow {
  return {
    enrich_state: status.state,
    enrich_attempts: status.attempts,
    lease_until: status.state === 'leased' ? status.leaseUntil : null,
    enriched_at: status.state === 'done' ? status.enrichedAt : null,
  }
}

export async function leasableCount(db: D1Database, now: number) {
  const row = await db
    .prepare(`SELECT count(*) AS count FROM entries WHERE ${LEASABLE_SQL}`)
    .bind(now)
    .first()
  return z.object({ count: z.number().int() }).parse(row).count
}

export async function leasableEntries(
  db: D1Database,
  now: number,
  limit: number,
) {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.url, e.title, f.title AS feed_title, f.source AS feed_source, e.published_at, e.content_html,
  e.enrich_state, e.enrich_attempts, e.lease_until, e.enriched_at
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE ${LEASABLE_SQL}
ORDER BY coalesce(e.published_at, e.created_at) DESC
LIMIT ?`,
    )
    .bind(now, limit)
    .all()
  return results.map(row => ({
    entry: LeasedEntry.parse(row),
    status: statusFromRow(row),
  }))
}

export async function storedEnrichment(
  db: D1Database,
  id: EntryId,
): Promise<{ status: EnrichStatus; stored: StoredEnrichment } | null> {
  const row = await db
    .prepare(
      `SELECT e.enrich_state, e.enrich_attempts, e.lease_until, e.enriched_at, e.published_at, e.content_html, e.fulltext_html, e.title_ja, e.content_ja_html, e.summary, coalesce(e.url, f.site_url) AS base
FROM entries e JOIN feeds f ON f.id = e.feed_id WHERE e.id = ?`,
    )
    .bind(id)
    .first()
  if (!row) return null
  return { status: statusFromRow(row), stored: StoredRow.parse(row) }
}

export function applyTransition(
  db: D1Database,
  id: EntryId,
  from: EnrichStatus,
  to: EnrichStatus,
  extra: EnrichColumns = {},
) {
  const set = { ...statusToRow(to), ...extra }
  const before = statusToRow(from)
  return db
    .prepare(
      `UPDATE entries SET ${Object.keys(set)
        .map(k => `${k} = ?`)
        .join(', ')}
WHERE id = ? AND enrich_state = ? AND enrich_attempts = ? AND lease_until IS ? AND enriched_at IS ?
RETURNING id`,
    )
    .bind(
      ...Object.values(set),
      id,
      before.enrich_state,
      before.enrich_attempts,
      before.lease_until,
      before.enriched_at,
    )
}

export async function enrichCounts(db: D1Database) {
  const row = await db
    .prepare(
      "SELECT (SELECT count(*) FROM entries WHERE enrich_state = 'pending') AS pending, (SELECT count(*) FROM entries WHERE enrich_state = 'failed') AS failed",
    )
    .first()
  return z
    .object({ pending: z.number().int(), failed: z.number().int() })
    .parse(row)
}

export async function retryFailed(db: D1Database): Promise<number> {
  const result = await db
    .prepare(
      "UPDATE entries SET enrich_state = 'pending', enrich_attempts = 0, lease_until = NULL WHERE enrich_state = 'failed'",
    )
    .run()
  return result.meta.changes
}
