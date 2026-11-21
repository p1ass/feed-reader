import { EntryId } from '@feed-reader/shared/entries'
import {
  type SearchHit,
  SearchQuery,
  SemanticSearchRequest,
  type SimilarEntries,
} from '@feed-reader/shared/search'
import type { View } from '@feed-reader/shared/views'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  DUPLICATE_MIN,
  fuseRankings,
  rankByCosine,
  vectorFromHex,
} from '../search/rank.ts'
import { htmlToText, searchTerms, snippetHtml } from '../search/text.ts'
import {
  fromEntries,
  jsonBody,
  parseOr400,
  SummaryRow,
  summaryColumns,
  viewFilter,
} from './reader.ts'

type Env = { Bindings: { DB: D1Database } }

const RESULT_LIMIT = 50
const SIMILAR_LIMIT = 5
const TRIGRAM = 3

const HitRow = SummaryRow.extend({ body: z.string() })
const VectorRow = z.object({ id: EntryId, vec: z.string() })

function ftsPhrase(term: string) {
  return `"${term.replaceAll('"', '""')}"`
}

function likePattern(term: string) {
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`
}

async function keywordRanking(db: D1Database, terms: string[], view: View) {
  const long = terms.filter(t => [...t].length >= TRIGRAM)
  const short = terms.filter(t => [...t].length < TRIGRAM)
  const filter = viewFilter(view)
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
      JOIN feeds f ON f.id = e.feed_id LEFT JOIN entry_states s ON s.entry_id = e.id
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

async function loadVectors(db: D1Database, view: View, exclude?: EntryId) {
  const filter = viewFilter(view)
  // D1 は BLOB を数値の配列で返して転送が遅いので、hex 文字列で受け取る
  const { results } = await db
    .prepare(
      `SELECT x.entry_id AS id, hex(x.vec) AS vec FROM entry_embeddings x
      JOIN entries e ON e.id = x.entry_id JOIN feeds f ON f.id = e.feed_id
      LEFT JOIN entry_states s ON s.entry_id = e.id
      WHERE ${filter.sql} AND x.entry_id IS NOT ?`,
    )
    .bind(...filter.params, exclude ?? null)
    .all()
  return VectorRow.array()
    .parse(results)
    .map(r => ({ id: r.id, vec: vectorFromHex(r.vec) }))
}

async function loadRows(db: D1Database, ids: EntryId[]) {
  if (ids.length === 0) return new Map<EntryId, z.infer<typeof HitRow>>()
  const { results } = await db
    .prepare(
      `SELECT ${summaryColumns}, coalesce(e.content_ja_html, e.fulltext_html, e.content_html, '') AS body
      ${fromEntries} WHERE e.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return new Map(
    HitRow.array()
      .parse(results)
      .map(r => [r.id, r]),
  )
}

async function toHits(
  db: D1Database,
  ids: EntryId[],
  terms: string[],
): Promise<SearchHit[]> {
  const rows = await loadRows(db, ids)
  return ids.flatMap(id => {
    const row = rows.get(id)
    if (!row) return []
    const { body, ...summary } = row
    return [{ ...summary, snippet_html: snippetHtml(htmlToText(body), terms) }]
  })
}

export function searchRoutes() {
  const app = new Hono<Env>()

  app.get('/search', async c => {
    const query = parseOr400(c, SearchQuery, c.req.query())
    if (query instanceof Response) return query
    const terms = searchTerms(query.q)
    const ids = await keywordRanking(c.env.DB, terms, query.view)
    return c.json({ hits: await toHits(c.env.DB, ids, terms) })
  })

  app.post('/search/semantic', async c => {
    const req = parseOr400(c, SemanticSearchRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const terms = searchTerms(req.q)
    const [keyword, vectors] = await Promise.all([
      keywordRanking(db, terms, req.view),
      loadVectors(db, req.view),
    ])
    const semantic = rankByCosine(req.vec, vectors)
      .slice(0, RESULT_LIMIT)
      .map(s => s.id)
    const ids = fuseRankings([keyword, semantic]).slice(0, RESULT_LIMIT)
    return c.json({ hits: await toHits(db, ids, terms) })
  })

  app.get('/entries/:id/similar', async c => {
    const id = parseOr400(c, z.coerce.number().pipe(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const db = c.env.DB
    const own = await db
      .prepare(
        'SELECT hex(vec) AS vec FROM entry_embeddings WHERE entry_id = ?',
      )
      .bind(id)
      .first()
    const empty: SimilarEntries = { related: [], duplicates: [] }
    if (!own) return c.json(empty)
    const vec = vectorFromHex(VectorRow.shape.vec.parse(own.vec))
    const ranked = rankByCosine(vec, await loadVectors(db, { kind: 'all' }, id))
    const duplicates = ranked
      .filter(s => s.score >= DUPLICATE_MIN)
      .slice(0, SIMILAR_LIMIT)
    const related = ranked
      .filter(s => s.score < DUPLICATE_MIN)
      .slice(0, SIMILAR_LIMIT)
    const rows = await loadRows(
      db,
      [...duplicates, ...related].map(s => s.id),
    )
    const withSummary = (scored: typeof ranked) =>
      scored.flatMap(s => {
        const row = rows.get(s.id)
        if (!row) return []
        const { body: _, ...summary } = row
        return [{ ...summary, score: s.score }]
      })
    const result: SimilarEntries = {
      related: withSummary(related),
      duplicates: withSummary(duplicates),
    }
    return c.json(result)
  })

  return app
}
