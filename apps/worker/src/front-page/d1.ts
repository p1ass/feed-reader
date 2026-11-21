import { EntryId } from '@feed-reader/shared/entries'
import { z } from 'zod'
import { vectorFromHex } from '../embeddings/model.ts'
import { SIGNAL_LIMIT, type Signal } from './model.ts'

const SignalRow = z.object({ id: EntryId, weight: z.number(), vec: z.string() })

export async function signalsExcept(
  db: D1Database,
  exclude: EntryId[],
  asOf: number,
): Promise<Signal[]> {
  const { results } = await db
    .prepare(
      `WITH engaged AS (
        SELECT entry_id, max(at) AS at FROM read_events WHERE at < ?3 GROUP BY entry_id
        HAVING sum(kind = 'open') >= 2 OR sum(CASE WHEN kind = 'dwell_ms' THEN value ELSE 0 END) >= 3000
      ), marks AS (
        SELECT entry_id, liked_at AS at, 1.0 AS weight FROM entry_states WHERE liked_at < ?3
        UNION ALL SELECT entry_id, starred_at, 0.85 FROM entry_states WHERE starred_at < ?3
        UNION ALL SELECT entry_id, at, 0.7 FROM engaged
      )
      SELECT m.entry_id AS id, max(m.weight) AS weight, hex(x.vec) AS vec
      FROM marks m JOIN entry_embeddings x ON x.entry_id = m.entry_id
      WHERE m.entry_id NOT IN (SELECT value FROM json_each(?1))
      GROUP BY m.entry_id ORDER BY max(m.at) DESC LIMIT ?2`,
    )
    .bind(JSON.stringify(exclude), SIGNAL_LIMIT, asOf)
    .all()
  return SignalRow.array()
    .parse(results)
    .map(r => ({ id: r.id, weight: r.weight, vec: vectorFromHex(r.vec) }))
}
