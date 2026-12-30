import { canonicalUrl } from '@feed-reader/shared/canonical-url'
import type { EntryId } from '@feed-reader/shared/entries'
import { moveEmbedding } from '../embeddings/service.ts'
import { moveEntryStates } from '../entry-states/service.ts'
import { moveFigures } from '../figures/service.ts'
import {
  type Candidate,
  confirmSurvivor,
  deleteMerged,
  holdersOf,
  inheritEnrichment,
  keepSeparate,
  settle,
  unsettledEntries,
} from './d1.ts'

export const CANONICAL_BACKFILL_LIMIT = 500
const MERGE_GROUPS_PER_RUN = 25

function bySurvivorPriority(a: Candidate, b: Candidate) {
  return a.is_aggregator - b.is_aggregator || a.id - b.id
}

function mergeStatements(db: D1Database, loser: EntryId, survivor: EntryId) {
  const move = { from: loser, into: survivor }
  return [
    ...inheritEnrichment(db, loser, survivor),
    ...moveEntryStates(db, move),
    moveEmbedding(db, move),
    moveFigures(db, move),
    deleteMerged(db, loser, survivor),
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
        ? [keepSeparate(db, other.id)]
        : mergeStatements(db, other.id, survivor.id),
    ),
    confirmSurvivor(db, survivor.id, canonical),
  ]
}

export async function backfillCanonicalUrls(db: D1Database, limit: number) {
  const pending = await unsettledEntries(db, limit)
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
