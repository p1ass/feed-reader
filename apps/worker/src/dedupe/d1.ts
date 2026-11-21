import { CANONICAL_URL_VERSION } from '@feed-reader/shared/canonical-url'
import { EntryId } from '@feed-reader/shared/entries'
import { FeedId } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'

export const Candidate = z.object({
  id: EntryId,
  feed_id: FeedId,
  is_aggregator: z.number().int(),
})
export type Candidate = z.infer<typeof Candidate>

const PendingRow = Candidate.extend({ url: z.string().nullable() })
export type PendingRow = z.infer<typeof PendingRow>

const HolderRow = Candidate.extend({ canonical_url: z.string() })

export async function unsettledEntries(
  db: D1Database,
  limit: number,
): Promise<PendingRow[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.feed_id, e.url, f.is_aggregator
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE e.canonical_version < ? ORDER BY e.canonical_version, e.id LIMIT ?`,
    )
    .bind(CANONICAL_URL_VERSION, limit)
    .all()
  return PendingRow.array().parse(results)
}

export async function holdersOf(db: D1Database, canonicals: string[]) {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.feed_id, f.is_aggregator, e.canonical_url
FROM entries e INDEXED BY entries_canonical_url JOIN feeds f ON f.id = e.feed_id
WHERE e.canonical_url IN (SELECT value FROM json_each(?)) AND e.canonical_version = ?`,
    )
    .bind(JSON.stringify(canonicals), CANONICAL_URL_VERSION)
    .all()
  return new Map(
    HolderRow.array()
      .parse(results)
      .map(row => [row.canonical_url, row]),
  )
}

export function settle(
  db: D1Database,
  row: PendingRow,
  canonical: string | null,
) {
  return db
    .prepare(
      `UPDATE entries SET canonical_url = ?1, canonical_version = ?2
WHERE id = ?3 AND canonical_version < ?2 AND url IS ?4
  AND NOT EXISTS (SELECT 1 FROM entries other WHERE other.canonical_url = ?1 AND other.id != ?3)
RETURNING id`,
    )
    .bind(canonical, CANONICAL_URL_VERSION, row.id, row.url)
}

export function confirmSurvivor(
  db: D1Database,
  id: EntryId,
  canonical: string,
) {
  return db
    .prepare(
      'UPDATE entries SET canonical_url = ?, canonical_version = ? WHERE id = ?',
    )
    .bind(canonical, CANONICAL_URL_VERSION, id)
}

export function keepSeparate(db: D1Database, id: EntryId) {
  return db
    .prepare(
      'UPDATE entries SET canonical_url = NULL, canonical_version = ? WHERE id = ?',
    )
    .bind(CANONICAL_URL_VERSION, id)
}

export function inheritEnrichment(
  db: D1Database,
  loser: EntryId,
  survivor: EntryId,
) {
  return [
    db
      .prepare(
        `UPDATE entries AS s SET
  fulltext_html = coalesce(l.fulltext_html, s.fulltext_html),
  lang = coalesce(l.lang, s.lang),
  title_ja = coalesce(l.title_ja, s.title_ja),
  content_ja_html = coalesce(l.content_ja_html, s.content_ja_html),
  summary = coalesce(l.summary, s.summary),
  enrich_state = l.enrich_state,
  enrich_attempts = l.enrich_attempts,
  lease_until = l.lease_until,
  enriched_at = l.enriched_at,
  enrich_error = l.enrich_error
FROM entries AS l
WHERE s.id = ?1 AND l.id = ?2 AND l.enrich_state = 'done' AND s.enrich_state != 'done'`,
      )
      .bind(survivor, loser),
    db
      .prepare(
        `UPDATE entries AS s SET
  fulltext_html = coalesce(s.fulltext_html, l.fulltext_html),
  lang = coalesce(s.lang, l.lang),
  title_ja = coalesce(s.title_ja, l.title_ja),
  content_ja_html = coalesce(s.content_ja_html, l.content_ja_html),
  summary = coalesce(s.summary, l.summary),
  created_at = min(s.created_at, l.created_at),
  preview_version = 0
FROM entries AS l
WHERE s.id = ?1 AND l.id = ?2`,
      )
      .bind(survivor, loser),
  ]
}

export function deleteMerged(
  db: D1Database,
  loser: EntryId,
  survivor: EntryId,
) {
  return db
    .prepare(
      'DELETE FROM entries WHERE id = ?2 AND EXISTS (SELECT 1 FROM entries WHERE id = ?1) RETURNING id',
    )
    .bind(survivor, loser)
}
