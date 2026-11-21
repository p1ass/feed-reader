import type { EntryId } from '@feed-reader/shared/entries'
import {
  EntryState,
  type EntryStatePatch,
  type ReadEvent,
} from '@feed-reader/shared/entry-states'
import type { View } from '@feed-reader/shared/views'
import { z } from 'zod'
import { ENTRY_JOINS, viewCondition } from '../entries/model.ts'

const StateRow = z.object(EntryState.shape).extend({
  read: z.coerce.boolean(),
  starred: z.coerce.boolean(),
  liked: z.coerce.boolean(),
})

const UNCHANGED = -1

function flag(value: boolean | undefined) {
  return value === undefined ? UNCHANGED : Number(value)
}

export async function applyPatch(
  db: D1Database,
  id: EntryId,
  patch: EntryStatePatch,
  now: number,
): Promise<EntryState | null> {
  const params = [
    id,
    flag(patch.read),
    flag(patch.starred),
    flag(patch.liked),
    now,
  ]
  const [, upserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO read_events (entry_id, kind, value, at)
        SELECT e.id, 'like', ?4, ?5 FROM entries e LEFT JOIN entry_states s ON s.entry_id = e.id
        WHERE e.id = ?1 AND ?4 <> -1 AND (s.liked_at IS NOT NULL) <> ?4`,
      )
      .bind(...params),
    db
      .prepare(
        `INSERT INTO entry_states (entry_id, read_at, starred_at, liked_at)
        SELECT id, CASE ?2 WHEN 1 THEN ?5 END, CASE ?3 WHEN 1 THEN ?5 END, CASE ?4 WHEN 1 THEN ?5 END FROM entries WHERE id = ?1
        ON CONFLICT (entry_id) DO UPDATE SET
          read_at = CASE ?2 WHEN 1 THEN coalesce(read_at, ?5) WHEN 0 THEN NULL ELSE read_at END,
          starred_at = CASE ?3 WHEN 1 THEN coalesce(starred_at, ?5) WHEN 0 THEN NULL ELSE starred_at END,
          liked_at = CASE ?4 WHEN 1 THEN coalesce(liked_at, ?5) WHEN 0 THEN NULL ELSE liked_at END
        RETURNING read_at IS NOT NULL AS read, starred_at IS NOT NULL AS starred, liked_at IS NOT NULL AS liked`,
      )
      .bind(...params),
  ])
  const row = upserted?.results[0]
  return row ? StateRow.parse(row) : null
}

export async function markViewRead(
  db: D1Database,
  view: View,
  olderThan: number,
  now: number,
): Promise<number> {
  const filter = viewCondition(view)
  const result = await db
    .prepare(
      `INSERT INTO entry_states (entry_id, read_at)
      SELECT e.id, ? FROM entries e ${ENTRY_JOINS}
      WHERE ${filter.sql} AND s.read_at IS NULL AND e.created_at <= ?
      ON CONFLICT (entry_id) DO UPDATE SET read_at = excluded.read_at`,
    )
    .bind(now, ...filter.params, olderThan)
    .run()
  return result.meta.changes
}

export async function markEntriesRead(
  db: D1Database,
  ids: EntryId[],
  now: number,
): Promise<number> {
  const result = await db
    .prepare(
      `INSERT INTO entry_states (entry_id, read_at)
      SELECT id, ? FROM entries WHERE id IN (SELECT value FROM json_each(?))
      ON CONFLICT (entry_id) DO UPDATE SET read_at = excluded.read_at
        WHERE entry_states.read_at IS NULL`,
    )
    .bind(now, JSON.stringify(ids))
    .run()
  return result.meta.changes
}

export async function recordEvents(
  db: D1Database,
  events: ReadEvent[],
  at: number,
) {
  await db.batch(
    events.map(event =>
      db
        .prepare(
          'INSERT INTO read_events (entry_id, kind, value, at) SELECT id, ?, ?, ? FROM entries WHERE id = ?',
        )
        .bind(
          event.kind,
          event.kind === 'dwell_ms' ? event.value : null,
          at,
          event.entry_id,
        ),
    ),
  )
}

export type EntryMove = { from: EntryId; into: EntryId }

const INTO_EXISTS = 'EXISTS (SELECT 1 FROM entries WHERE id = ?1)'

export function moveEntryStates(db: D1Database, move: EntryMove) {
  return [
    db
      .prepare(
        `INSERT INTO entry_states (entry_id, read_at, starred_at, liked_at)
SELECT ?1, read_at, starred_at, liked_at FROM entry_states WHERE entry_id = ?2 AND ${INTO_EXISTS}
ON CONFLICT (entry_id) DO UPDATE SET
  read_at = coalesce(min(read_at, excluded.read_at), read_at, excluded.read_at),
  starred_at = coalesce(min(starred_at, excluded.starred_at), starred_at, excluded.starred_at),
  liked_at = coalesce(min(liked_at, excluded.liked_at), liked_at, excluded.liked_at)`,
      )
      .bind(move.into, move.from),
    db
      .prepare(
        `UPDATE read_events SET entry_id = ?1 WHERE entry_id = ?2 AND ${INTO_EXISTS}`,
      )
      .bind(move.into, move.from),
  ]
}

export async function markCounts(db: D1Database) {
  const row = await db
    .prepare(
      'SELECT count(starred_at) AS starred, count(liked_at) AS liked FROM entry_states',
    )
    .first()
  return z.object({ starred: z.number(), liked: z.number() }).parse(row)
}
