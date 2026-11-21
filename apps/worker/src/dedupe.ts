import {
  CANONICAL_URL_VERSION,
  canonicalUrl,
} from '@feed-reader/shared/canonical-url'
import { EntryId } from '@feed-reader/shared/entries'
import { FeedId } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'

export const CANONICAL_BACKFILL_LIMIT = 500
const MERGE_GROUPS_PER_RUN = 25

const Candidate = z.object({
  id: EntryId,
  feed_id: FeedId,
  is_aggregator: z.number().int(),
})
type Candidate = z.infer<typeof Candidate>

const PendingRow = Candidate.extend({ url: z.string().nullable() })
type PendingRow = z.infer<typeof PendingRow>

const HolderRow = Candidate.extend({ canonical_url: z.string() })

function bySurvivorPriority(a: Candidate, b: Candidate) {
  return a.is_aggregator - b.is_aggregator || a.id - b.id
}

function settle(db: D1Database, row: PendingRow, canonical: string | null) {
  return db
    .prepare(
      `UPDATE entries SET canonical_url = ?1, canonical_version = ?2
WHERE id = ?3 AND canonical_version < ?2 AND url IS ?4
  AND NOT EXISTS (SELECT 1 FROM entries other WHERE other.canonical_url = ?1 AND other.id != ?3)
RETURNING id`,
    )
    .bind(canonical, CANONICAL_URL_VERSION, row.id, row.url)
}

function mergeStatements(db: D1Database, loser: EntryId, survivor: EntryId) {
  const survivorExists = 'EXISTS (SELECT 1 FROM entries WHERE id = ?1)'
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
    db
      .prepare(
        `INSERT INTO entry_states (entry_id, read_at, starred_at, liked_at)
SELECT ?1, read_at, starred_at, liked_at FROM entry_states WHERE entry_id = ?2 AND ${survivorExists}
ON CONFLICT (entry_id) DO UPDATE SET
  read_at = coalesce(min(read_at, excluded.read_at), read_at, excluded.read_at),
  starred_at = coalesce(min(starred_at, excluded.starred_at), starred_at, excluded.starred_at),
  liked_at = coalesce(min(liked_at, excluded.liked_at), liked_at, excluded.liked_at)`,
      )
      .bind(survivor, loser),
    db
      .prepare(
        `UPDATE read_events SET entry_id = ?1 WHERE entry_id = ?2 AND ${survivorExists}`,
      )
      .bind(survivor, loser),
    db
      .prepare(
        `UPDATE OR IGNORE entry_embeddings SET entry_id = ?1 WHERE entry_id = ?2 AND ${survivorExists}`,
      )
      .bind(survivor, loser),
    db
      .prepare(
        `DELETE FROM entries WHERE id = ?2 AND ${survivorExists} RETURNING id`,
      )
      .bind(survivor, loser),
  ]
}

function groupStatements(
  db: D1Database,
  canonical: string,
  members: Candidate[],
) {
  const [survivor, ...others] = members.toSorted(bySurvivorPriority)
  if (!survivor) return []
  return [
    ...others.flatMap(other =>
      other.feed_id === survivor.feed_id
        ? [
            db
              .prepare(
                'UPDATE entries SET canonical_url = NULL, canonical_version = ? WHERE id = ?',
              )
              .bind(CANONICAL_URL_VERSION, other.id),
          ]
        : mergeStatements(db, other.id, survivor.id),
    ),
    db
      .prepare(
        'UPDATE entries SET canonical_url = ?, canonical_version = ? WHERE id = ?',
      )
      .bind(canonical, CANONICAL_URL_VERSION, survivor.id),
  ]
}

async function holdersOf(db: D1Database, canonicals: string[]) {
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

export async function backfillCanonicalUrls(db: D1Database, limit: number) {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.feed_id, e.url, f.is_aggregator
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE e.canonical_version < ? ORDER BY e.canonical_version, e.id LIMIT ?`,
    )
    .bind(CANONICAL_URL_VERSION, limit)
    .all()
  const pending = PendingRow.array().parse(results)
  if (pending.length === 0) return { settled: 0, merged: 0, more: false }

  const groups = Map.groupBy(pending, row => canonicalUrl(row.url))
  const canonicals = [...groups.keys()].filter(c => c !== null)
  const holders = await holdersOf(db, canonicals)

  const singles: D1PreparedStatement[] = []
  const contested: { canonical: string; members: Candidate[] }[] = []
  for (const [canonical, rows] of groups) {
    const holder = canonical === null ? undefined : holders.get(canonical)
    if (canonical === null) {
      singles.push(...rows.map(row => settle(db, row, null)))
    } else if (rows.length === 1 && !holder) {
      singles.push(...rows.map(row => settle(db, row, canonical)))
    } else {
      contested.push({
        canonical,
        members: holder ? [holder, ...rows] : rows,
      })
    }
  }

  const written = singles.length === 0 ? [] : await db.batch(singles)
  let settled = written.filter(r => r.results.length === 1).length
  let merged = 0
  for (const { canonical, members } of contested.slice(
    0,
    MERGE_GROUPS_PER_RUN,
  )) {
    try {
      const results = await db.batch(groupStatements(db, canonical, members))
      merged += results.filter(r => r.results.length === 1).length
      settled += members.length
    } catch (e) {
      console.error('canonical merge failed', canonical, e)
    }
  }
  return {
    settled,
    merged,
    more: pending.length === limit || contested.length > MERGE_GROUPS_PER_RUN,
  }
}
