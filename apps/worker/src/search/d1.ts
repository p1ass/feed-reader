import { EntryId } from '@feed-reader/shared/entries'
import type { View } from '@feed-reader/shared/views'
import { z } from 'zod'
import { ENTRY_JOINS, viewCondition } from '../entries/model.ts'
import { RESULT_LIMIT } from './model.ts'

const TRIGRAM = 3

function ftsPhrase(term: string) {
  return `"${term.replaceAll('"', '""')}"`
}

function likePattern(term: string) {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`
}

export async function keywordRanking(
  db: D1Database,
  terms: string[],
  view: View,
): Promise<EntryId[]> {
  const long = terms.filter(t => [...t].length >= TRIGRAM)
  const short = terms.filter(t => [...t].length < TRIGRAM)
  const filter = viewCondition(view)
  const where = [filter.sql]
  const params: unknown[] = []
  if (long.length > 0) {
    where.push('entries_fts MATCH ?')
    params.push(long.map(ftsPhrase).join(' AND '))
  }
  for (const term of short) {
    where.push(
      "(entries_fts.title LIKE ? ESCAPE '\\' OR entries_fts.body LIKE ? ESCAPE '\\')",
    )
    params.push(likePattern(term), likePattern(term))
  }
  const order =
    long.length > 0
      ? 'bm25(entries_fts, 5.0, 1.0)'
      : `(entries_fts.title LIKE ? ESCAPE '\\') DESC, coalesce(e.published_at, e.created_at) DESC`
  const orderParams = long.length > 0 ? [] : [likePattern(short[0] ?? '')]
  const { results } = await db
    .prepare(
      `SELECT e.id FROM entries_fts JOIN entries e ON e.id = entries_fts.rowid
      ${ENTRY_JOINS}
      WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ?`,
    )
    .bind(...filter.params, ...params, ...orderParams, RESULT_LIMIT)
    .all()
  return z
    .object({ id: EntryId })
    .array()
    .parse(results)
    .map(r => r.id)
}
