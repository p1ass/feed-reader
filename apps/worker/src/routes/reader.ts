import {
  decodeCursor,
  EntryDetail,
  EntryId,
  EntryListQuery,
  EntrySummary,
  encodeCursor,
  NewEntryCount,
  NewEntryCountQuery,
} from '@feed-reader/shared/entries'
import {
  EntryState,
  EntryStatePatch,
  MarkEntriesReadRequest,
  MarkReadRequest,
  ReadEventBatch,
} from '@feed-reader/shared/entry-states'
import {
  FeedNode,
  Folder,
  type FolderTree,
} from '@feed-reader/shared/subscriptions'
import type { View } from '@feed-reader/shared/views'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { FeedHealthRow, HEALTH_COLUMNS } from '../feed-health.ts'

type Env = { Bindings: { DB: D1Database } }

const asBool = {
  read: z.coerce.boolean(),
  starred: z.coerce.boolean(),
  liked: z.coerce.boolean(),
}
export const SummaryRow = z.object(EntrySummary.shape).extend(asBool)
const DetailRow = z.object(EntryDetail.shape).extend(asBool)
const StateRow = z.object(EntryState.shape).extend(asBool)
const FeedFields = z.object(FeedNode.shape).omit({ health: true })

export function viewFilter(view: View): { sql: string; params: unknown[] } {
  switch (view.kind) {
    case 'all':
      return { sql: '1', params: [] }
    case 'starred':
      return { sql: 's.starred_at IS NOT NULL', params: [] }
    case 'liked':
      return { sql: 's.liked_at IS NOT NULL', params: [] }
    case 'folder':
      return { sql: 'f.folder_id = ?', params: [view.id] }
    case 'feed':
      return { sql: 'e.feed_id = ?', params: [view.id] }
  }
}

export const summaryColumns = `e.id, e.feed_id, f.title AS feed_title, e.url, e.title, e.title_ja, coalesce(e.summary, e.excerpt) AS excerpt, e.thumbnail_url,
  coalesce(e.published_at, e.created_at) AS sort_at,
  s.read_at IS NOT NULL AS read, s.starred_at IS NOT NULL AS starred, s.liked_at IS NOT NULL AS liked`

export const fromEntries = `FROM entries e JOIN feeds f ON f.id = e.feed_id
  LEFT JOIN entry_states s ON s.entry_id = e.id`

export function parseOr400<T extends z.core.$ZodType>(
  c: Context,
  schema: T,
  input: unknown,
): z.infer<T> | Response {
  const result = z.safeParse(schema, input)
  return result.success
    ? result.data
    : c.json({ error: z.prettifyError(result.error) }, 400)
}

export async function jsonBody(c: Context) {
  try {
    return JSON.parse(await c.req.text())
  } catch {
    return undefined
  }
}

export function readerRoutes(now: () => number = Date.now) {
  const app = new Hono<Env>()

  app.get('/tree', async c => {
    const db = c.env.DB
    const [folders, feeds, marks] = await db.batch([
      db.prepare(
        'SELECT id, name, position FROM folders ORDER BY position, name',
      ),
      db.prepare(
        `SELECT f.id, f.folder_id, f.title, f.site_url, ${HEALTH_COLUMNS},
          (SELECT count(*) FROM entries e LEFT JOIN entry_states s ON s.entry_id = e.id
            WHERE e.feed_id = f.id AND s.read_at IS NULL) AS unread
        FROM feeds f ORDER BY f.title COLLATE NOCASE`,
      ),
      db.prepare(
        'SELECT count(starred_at) AS starred, count(liked_at) AS liked FROM entry_states',
      ),
    ])
    const feedNodes: FeedNode[] = (feeds?.results ?? []).map(row => ({
      ...FeedFields.parse(row),
      health: FeedHealthRow.parse(row),
    }))
    const tree: FolderTree = {
      folders: z
        .array(Folder)
        .parse(folders?.results)
        .map(folder => {
          const children = feedNodes.filter(f => f.folder_id === folder.id)
          return {
            id: folder.id,
            name: folder.name,
            unread: children.reduce((n, f) => n + f.unread, 0),
            feeds: children,
          }
        }),
      unfiled: feedNodes.filter(f => f.folder_id === null),
      unread: feedNodes.reduce((n, f) => n + f.unread, 0),
      ...z
        .object({ starred: z.number(), liked: z.number() })
        .parse(marks?.results[0]),
    }
    return c.json(tree)
  })

  app.get('/entries', async c => {
    const query = parseOr400(c, EntryListQuery, c.req.query())
    if (query instanceof Response) return query
    const filter = viewFilter(query.view)
    const where = [filter.sql]
    const params = [...filter.params]
    if (query.unread) where.push('s.read_at IS NULL')
    const [after, direction] =
      query.sort === 'oldest' ? ['>', 'ASC'] : ['<', 'DESC']
    if (query.cursor) {
      const { sortAt, id } = decodeCursor(query.cursor)
      where.push(
        `(coalesce(e.published_at, e.created_at), e.id) ${after} (?, ?)`,
      )
      params.push(sortAt, id)
    }
    const asOf = now()
    const { results } = await c.env.DB.prepare(
      `SELECT ${summaryColumns} ${fromEntries} WHERE ${where.join(' AND ')}
      ORDER BY sort_at ${direction}, e.id ${direction} LIMIT ?`,
    )
      .bind(...params, query.limit + 1)
      .all()
    const rows = SummaryRow.array().parse(results)
    const entries = rows.slice(0, query.limit)
    const last = entries.at(-1)
    return c.json({
      entries,
      next:
        rows.length > query.limit && last
          ? encodeCursor(query.sort, last.sort_at, last.id)
          : null,
      as_of: asOf,
    })
  })

  app.get('/entries/new-count', async c => {
    const query = parseOr400(c, NewEntryCountQuery, c.req.query())
    if (query instanceof Response) return query
    const filter = viewFilter(query.view)
    const where = [filter.sql, 'e.created_at > ?']
    if (query.unread) where.push('s.read_at IS NULL')
    const row = await c.env.DB.prepare(
      `SELECT count(*) AS count ${fromEntries} WHERE ${where.join(' AND ')}`,
    )
      .bind(...filter.params, query.since)
      .first()
    return c.json(NewEntryCount.parse(row))
  })

  app.get('/entries/:id', async c => {
    const id = parseOr400(c, z.coerce.number().pipe(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const row = await c.env.DB.prepare(
      `SELECT ${summaryColumns}, e.author, f.site_url, e.content_html, e.fulltext_html, e.content_ja_html
      ${fromEntries} WHERE e.id = ?`,
    )
      .bind(id)
      .first()
    if (!row) return c.json({ error: 'not found' }, 404)
    return c.json(DetailRow.parse(row))
  })

  app.put('/entries/:id/state', async c => {
    const id = parseOr400(c, z.coerce.number().pipe(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const patch = parseOr400(c, EntryStatePatch, await jsonBody(c))
    if (patch instanceof Response) return patch
    const flag = (value: boolean | undefined) =>
      value === undefined ? -1 : Number(value)
    const db = c.env.DB
    const params = [
      id,
      flag(patch.read),
      flag(patch.starred),
      flag(patch.liked),
      now(),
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
    if (!row) return c.json({ error: 'not found' }, 404)
    return c.json(StateRow.parse(row))
  })

  app.post('/mark-read', async c => {
    const req = parseOr400(c, MarkReadRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const filter = viewFilter(req.view)
    const result = await c.env.DB.prepare(
      `INSERT INTO entry_states (entry_id, read_at)
      SELECT e.id, ? ${fromEntries}
      WHERE ${filter.sql} AND s.read_at IS NULL AND e.created_at <= ?
      ON CONFLICT (entry_id) DO UPDATE SET read_at = excluded.read_at`,
    )
      .bind(now(), ...filter.params, req.older_than)
      .run()
    return c.json({ marked: result.meta.changes })
  })

  app.post('/entries/read', async c => {
    const req = parseOr400(c, MarkEntriesReadRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const result = await c.env.DB.prepare(
      `INSERT INTO entry_states (entry_id, read_at)
      SELECT id, ? FROM entries WHERE id IN (SELECT value FROM json_each(?))
      ON CONFLICT (entry_id) DO UPDATE SET read_at = excluded.read_at
        WHERE entry_states.read_at IS NULL`,
    )
      .bind(now(), JSON.stringify(req.ids))
      .run()
    return c.json({ marked: result.meta.changes })
  })

  app.post('/events', async c => {
    const events = parseOr400(c, ReadEventBatch, await jsonBody(c))
    if (events instanceof Response) return events
    const db = c.env.DB
    const at = now()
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
    return c.body(null, 204)
  })

  return app
}
