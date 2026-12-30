import {
  CANONICAL_URL_VERSION,
  canonicalUrl,
} from '@feed-reader/shared/canonical-url'
import {
  type Cursor,
  decodeCursor,
  EntryDetail,
  type EntryId,
  type EntryPage,
  EntrySummary,
  encodeCursor,
  type SortOrder,
} from '@feed-reader/shared/entries'
import type { ListScope } from '@feed-reader/shared/views'
import { z } from 'zod'
import type { ParsedEntry } from '../crawl/model.ts'
import { derivePreview, PREVIEW_VERSION } from '../previews/model.ts'
import {
  allOf,
  DISPLAYED_BODY_SQL,
  ENTRY_JOINS,
  FEED_BODY_DISPLAYED_SQL,
  SORT_AT_SQL,
  scopeConditions,
} from './model.ts'

const asBool = {
  read: z.coerce.boolean(),
  starred: z.coerce.boolean(),
  liked: z.coerce.boolean(),
}
const SummaryRow = z.object(EntrySummary.shape).extend(asBool)
const DetailRow = z.object(EntryDetail.shape).extend(asBool)
const BodyRow = z.object({ id: z.number(), body: z.string().nullable() })

const SUMMARY_COLUMNS = `e.id, e.feed_id, f.title AS feed_title, e.url, e.title, e.title_ja, coalesce(e.summary, e.excerpt) AS excerpt, e.thumbnail_url,
  ${SORT_AT_SQL} AS sort_at,
  s.read_at IS NOT NULL AS read, s.starred_at IS NOT NULL AS starred, s.liked_at IS NOT NULL AS liked`

export type PageRequest = {
  scope: ListScope
  sort: SortOrder
  cursor: Cursor | undefined
  limit: number
}

export async function entryPage(
  db: D1Database,
  req: PageRequest,
  asOf: number,
): Promise<EntryPage> {
  const conditions = scopeConditions(req.scope)
  const [after, direction] =
    req.sort === 'oldest' ? ['>', 'ASC'] : ['<', 'DESC']
  if (req.cursor) {
    const { sortAt, id } = decodeCursor(req.cursor)
    conditions.push({
      sql: `(${SORT_AT_SQL}, e.id) ${after} (?, ?)`,
      params: [sortAt, id],
    })
  }
  const where = allOf(conditions)
  const { results } = await db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e ${ENTRY_JOINS} WHERE ${where.sql}
      ORDER BY sort_at ${direction}, e.id ${direction} LIMIT ?`,
    )
    .bind(...where.params, req.limit + 1)
    .all()
  const rows = SummaryRow.array().parse(results)
  const entries = rows.slice(0, req.limit)
  const last = entries.at(-1)
  return {
    entries,
    next:
      rows.length > req.limit && last
        ? encodeCursor(req.sort, last.sort_at, last.id)
        : null,
    as_of: asOf,
  }
}

export async function newEntryCount(
  db: D1Database,
  scope: ListScope,
  since: number,
): Promise<number> {
  const where = allOf([
    ...scopeConditions(scope),
    { sql: 'e.created_at > ?', params: [since] },
  ])
  const row = await db
    .prepare(
      `SELECT count(*) AS count FROM entries e ${ENTRY_JOINS} WHERE ${where.sql}`,
    )
    .bind(...where.params)
    .first()
  return z.object({ count: z.number().int() }).parse(row).count
}

export async function entryDetail(
  db: D1Database,
  id: EntryId,
): Promise<EntryDetail | null> {
  const row = await db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS}, e.author, f.site_url, e.content_html, e.fulltext_html, e.content_ja_html
      FROM entries e ${ENTRY_JOINS} WHERE e.id = ?`,
    )
    .bind(id)
    .first()
  return row ? DetailRow.parse(row) : null
}

export async function summariesOf(
  db: D1Database,
  ids: EntryId[],
): Promise<Map<EntryId, EntrySummary>> {
  if (ids.length === 0) return new Map()
  const { results } = await db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM entries e ${ENTRY_JOINS}
      WHERE e.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return new Map(
    SummaryRow.array()
      .parse(results)
      .map(r => [r.id, r]),
  )
}

export async function displayedBodiesOf(
  db: D1Database,
  ids: EntryId[],
): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map()
  const { results } = await db
    .prepare(
      `SELECT e.id, ${DISPLAYED_BODY_SQL} AS body FROM entries e
      WHERE e.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return new Map(
    BodyRow.array()
      .parse(results)
      .map(r => [r.id, r.body ?? '']),
  )
}

const applyFeedEdit = `url = excluded.url, title = excluded.title, author = excluded.author, published_at = coalesce(excluded.published_at, published_at), content_html = excluded.content_html,
  excerpt = CASE WHEN ${FEED_BODY_DISPLAYED_SQL} THEN excluded.excerpt ELSE excerpt END,
  thumbnail_url = CASE WHEN ${FEED_BODY_DISPLAYED_SQL} THEN excluded.thumbnail_url ELSE thumbnail_url END,
  preview_version = CASE WHEN ${FEED_BODY_DISPLAYED_SQL} THEN excluded.preview_version ELSE preview_version END`

export function entryUpsert(
  feedId: number,
  entry: ParsedEntry,
  siteUrl: string | null,
  now: number,
) {
  const preview = derivePreview(entry.contentHtml, entry.url ?? siteUrl)
  return {
    sql: `INSERT INTO entries (feed_id, guid, url, canonical_url, canonical_version, title, author, published_at, content_html, excerpt, thumbnail_url, preview_version, created_at)
VALUES (?1, ?2, ?3, CASE WHEN EXISTS (SELECT 1 FROM entries WHERE canonical_url = ?4 AND feed_id = ?1) THEN NULL ELSE ?4 END, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
ON CONFLICT (feed_id, guid) DO UPDATE SET ${applyFeedEdit},
  canonical_url = CASE WHEN url IS excluded.url THEN canonical_url END,
  canonical_version = CASE WHEN url IS excluded.url THEN canonical_version ELSE 0 END
WHERE (url, title, author, published_at, content_html) IS NOT (excluded.url, excluded.title, excluded.author, coalesce(excluded.published_at, published_at), excluded.content_html)
ON CONFLICT (canonical_url) WHERE canonical_url IS NOT NULL DO UPDATE SET feed_id = excluded.feed_id, guid = excluded.guid, ${applyFeedEdit}
WHERE (SELECT is_aggregator FROM feeds WHERE id = entries.feed_id) = 1 AND (SELECT is_aggregator FROM feeds WHERE id = excluded.feed_id) = 0`,
    params: [
      feedId,
      entry.guid,
      entry.url,
      canonicalUrl(entry.url),
      CANONICAL_URL_VERSION,
      entry.title,
      entry.author,
      entry.publishedAt,
      entry.contentHtml,
      preview.excerpt,
      preview.thumbnail_url,
      PREVIEW_VERSION,
      now,
    ],
  }
}
