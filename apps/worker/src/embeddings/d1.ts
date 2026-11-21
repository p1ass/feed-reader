import { EntryId } from '@feed-reader/shared/entries'
import type { View } from '@feed-reader/shared/views'
import { z } from 'zod'
import { ENTRY_JOINS, viewCondition } from '../entries/model.ts'
import { vectorBytes, vectorFromHex } from './model.ts'

export type EntryVector = { id: EntryId; vec: Float32Array }

// D1 は BLOB を数値の配列で返して転送が遅いので、hex 文字列で受け取る
const VectorRow = z.object({ id: EntryId, vec: z.string() })

function decode(results: unknown[]): EntryVector[] {
  return VectorRow.array()
    .parse(results)
    .map(r => ({ id: r.id, vec: vectorFromHex(r.vec) }))
}

export async function vectorOf(
  db: D1Database,
  id: EntryId,
): Promise<Float32Array | null> {
  const row = await db
    .prepare(
      'SELECT entry_id AS id, hex(vec) AS vec FROM entry_embeddings WHERE entry_id = ?',
    )
    .bind(id)
    .first()
  return row ? (decode([row])[0]?.vec ?? null) : null
}

export async function vectorsOf(
  db: D1Database,
  ids: EntryId[],
): Promise<Map<EntryId, Float32Array>> {
  const { results } = await db
    .prepare(
      `SELECT entry_id AS id, hex(vec) AS vec FROM entry_embeddings
      WHERE entry_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return new Map(decode(results).map(v => [v.id, v.vec]))
}

export async function vectorsInView(
  db: D1Database,
  view: View,
  exclude: EntryId | null,
): Promise<EntryVector[]> {
  const filter = viewCondition(view)
  const { results } = await db
    .prepare(
      `SELECT x.entry_id AS id, hex(x.vec) AS vec FROM entry_embeddings x
      JOIN entries e ON e.id = x.entry_id ${ENTRY_JOINS}
      WHERE ${filter.sql} AND x.entry_id IS NOT ?`,
    )
    .bind(...filter.params, exclude)
    .all()
  return decode(results)
}

export function saveEmbedding(
  db: D1Database,
  id: EntryId,
  embedding: number[],
) {
  return db
    .prepare(
      `INSERT INTO entry_embeddings (entry_id, dims, vec)
SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM entries WHERE id = ? AND enrich_state = 'done')
ON CONFLICT (entry_id) DO UPDATE SET dims = excluded.dims, vec = excluded.vec`,
    )
    .bind(id, embedding.length, vectorBytes(embedding), id)
}

export function moveEmbedding(
  db: D1Database,
  move: { from: EntryId; into: EntryId },
) {
  return db
    .prepare(
      'UPDATE OR IGNORE entry_embeddings SET entry_id = ?1 WHERE entry_id = ?2 AND EXISTS (SELECT 1 FROM entries WHERE id = ?1)',
    )
    .bind(move.into, move.from)
}
