import { FeedId, FolderId } from '@feed-reader/shared'
import type { FeedHealth } from '@feed-reader/shared/reader'
import {
  DiscoverRequest,
  type Discovery,
  FeedSettings,
  type FolderChoice,
  type FolderConflict,
  MoveFeedRequest,
  RenameFolderRequest,
  ReorderFoldersRequest,
  SubscribeRequest,
  type SubscribeResult,
  type UnsubscribeResult,
} from '@feed-reader/shared/subscriptions'
import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { discover, type Found, failureOf, parseHttpUrl } from '../discover.ts'
import { FeedHealthRow, HEALTH_COLUMNS } from '../feed-health.ts'
import type { Crawler } from '../fetch-feed.ts'
import { fetchFeed } from '../fetch-feed.ts'
import { DueFeed, saveOutcome } from '../poll.ts'
import { jsonBody, parseOr400 } from './reader.ts'

type Env = { Bindings: { DB: D1Database; USER_AGENT: string } }

const FeedIdParam = z.coerce.number().pipe(FeedId)
const FolderIdParam = z.coerce.number().pipe(FolderId)

type FolderTarget = { sql: string; params: unknown[]; setup: string | null }

function folderTarget(choice: FolderChoice): FolderTarget {
  switch (choice.kind) {
    case 'none':
      return { sql: 'NULL', params: [], setup: null }
    case 'existing':
      return { sql: '?', params: [choice.id], setup: null }
    case 'new':
      return {
        sql: '(SELECT id FROM folders WHERE name = ?)',
        params: [choice.name],
        setup: choice.name,
      }
  }
}

function folderStatements(db: D1Database, target: FolderTarget) {
  return target.setup === null
    ? []
    : [
        db
          .prepare(
            'INSERT INTO folders (name, position) SELECT ?, coalesce(max(position) + 1, 0) FROM folders WHERE true ON CONFLICT (name) DO NOTHING',
          )
          .bind(target.setup),
      ]
}

async function folderMissing(db: D1Database, choice: FolderChoice) {
  if (choice.kind !== 'existing') return false
  const row = await db
    .prepare('SELECT 1 FROM folders WHERE id = ?')
    .bind(choice.id)
    .first()
  return row === null
}

async function subscribedIds(db: D1Database, urls: string[]) {
  const { results } = await db
    .prepare(
      'SELECT id, url FROM feeds WHERE url IN (SELECT value FROM json_each(?))',
    )
    .bind(JSON.stringify(urls))
    .all()
  const rows = z.object({ id: FeedId, url: z.string() }).array().parse(results)
  return new Map(rows.map(r => [r.url, r.id]))
}

function param<T extends z.ZodType>(c: Context, schema: T, name: string) {
  return parseOr400(c, schema, c.req.param(name))
}

export function subscriptionRoutes(
  crawlerFor: (userAgent: string) => Crawler,
  now: () => number = Date.now,
) {
  const app = new Hono<Env>()

  app.post('/subscriptions/discover', async c => {
    const req = parseOr400(c, DiscoverRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const raw = await discover(req.url, crawlerFor(c.env.USER_AGENT), now)
    const found: Found[] =
      raw.kind === 'feed'
        ? [raw.feed]
        : raw.kind === 'candidates'
          ? raw.candidates
          : []
    const ids = await subscribedIds(
      c.env.DB,
      found.map(f => f.url),
    )
    const annotate = (f: Found) => ({
      ...f,
      subscribed: ids.get(f.url) ?? null,
    })
    const discovery: Discovery =
      raw.kind === 'feed'
        ? { kind: 'feed', feed: annotate(raw.feed) }
        : raw.kind === 'candidates'
          ? { kind: 'candidates', candidates: raw.candidates.map(annotate) }
          : raw
    return c.json(discovery)
  })

  app.post('/feeds', async c => {
    const req = parseOr400(c, SubscribeRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const reply = (result: SubscribeResult, status: 201 | 409 | 422) =>
      c.json(result, status)
    const url = parseHttpUrl(req.url)
    if (!(url instanceof URL)) return reply(url, 422)
    const duplicate = async () => {
      const row = await db
        .prepare('SELECT id, title FROM feeds WHERE url = ?')
        .bind(url.href)
        .first()
      return row ? z.object({ id: FeedId, title: z.string() }).parse(row) : null
    }
    const existing = await duplicate()
    if (existing) {
      return reply(
        { kind: 'duplicate', feed_id: existing.id, title: existing.title },
        409,
      )
    }
    if (await folderMissing(db, req.folder)) {
      return c.json({ error: 'folder not found' }, 404)
    }

    const outcome = await fetchFeed(
      { url: url.href, etag: null, lastModified: null },
      crawlerFor(c.env.USER_AGENT),
      now,
    )
    if (outcome.kind !== 'ok') return reply(failureOf(url.href, outcome), 422)

    const target = folderTarget(req.folder)
    const results = await db.batch([
      ...folderStatements(db, target),
      db
        .prepare(
          `INSERT INTO feeds (folder_id, url, title, site_url, created_at) VALUES (${target.sql}, ?, ?, ?, ?)
          ON CONFLICT (url) DO NOTHING
          RETURNING id, url, etag, last_modified, interval_sec, error_count`,
        )
        .bind(
          ...target.params,
          url.href,
          outcome.feed.title?.trim() || url.hostname,
          outcome.feed.siteUrl,
          now(),
        ),
    ])
    const inserted = results.at(-1)?.results[0]
    if (!inserted) {
      const raced = await duplicate()
      if (!raced) throw new Error(`feed insert returned nothing: ${url.href}`)
      return reply(
        { kind: 'duplicate', feed_id: raced.id, title: raced.title },
        409,
      )
    }
    const feed = DueFeed.parse(inserted)
    await saveOutcome(db, feed, outcome, now())
    return reply({ kind: 'subscribed', feed_id: feed.id }, 201)
  })

  app.get('/feeds/:id', async c => {
    const id = param(c, FeedIdParam, 'id')
    if (id instanceof Response) return id
    const row = await c.env.DB.prepare(
      `SELECT id, title, url, folder_id,
        (SELECT count(*) FROM entries WHERE feed_id = feeds.id) AS entry_count
      FROM feeds WHERE id = ?`,
    )
      .bind(id)
      .first()
    if (!row) return c.json({ error: 'not found' }, 404)
    return c.json(FeedSettings.parse(row))
  })

  app.patch('/feeds/:id', async c => {
    const id = param(c, FeedIdParam, 'id')
    if (id instanceof Response) return id
    const req = parseOr400(c, MoveFeedRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    if (await folderMissing(db, req.folder)) {
      return c.json({ error: 'folder not found' }, 404)
    }
    const target = folderTarget(req.folder)
    const results = await db.batch([
      ...folderStatements(db, target),
      db
        .prepare(
          `UPDATE feeds SET folder_id = ${target.sql} WHERE id = ? RETURNING folder_id`,
        )
        .bind(...target.params, id),
    ])
    const row = results.at(-1)?.results[0]
    if (!row) return c.json({ error: 'not found' }, 404)
    return c.json(z.object({ folder_id: z.nullable(FolderId) }).parse(row))
  })

  app.post('/feeds/:id/refetch', async c => {
    const id = param(c, FeedIdParam, 'id')
    if (id instanceof Response) return id
    const db = c.env.DB
    const row = await db
      .prepare(
        'SELECT id, url, etag, last_modified, interval_sec, error_count FROM feeds WHERE id = ?',
      )
      .bind(id)
      .first()
    if (!row) return c.json({ error: 'not found' }, 404)
    const feed = DueFeed.parse(row)
    const outcome = await fetchFeed(
      { url: feed.url, etag: feed.etag, lastModified: feed.last_modified },
      crawlerFor(c.env.USER_AGENT),
      now,
    )
    await saveOutcome(db, feed, outcome, now())
    const saved = await db
      .prepare(`SELECT ${HEALTH_COLUMNS} FROM feeds WHERE id = ?`)
      .bind(id)
      .first()
    const health: FeedHealth = FeedHealthRow.parse(saved)
    return c.json(health)
  })

  app.delete('/feeds/:id', async c => {
    const id = param(c, FeedIdParam, 'id')
    if (id instanceof Response) return id
    const db = c.env.DB
    const [count, deleted] = await db.batch([
      db
        .prepare('SELECT count(*) AS n FROM entries WHERE feed_id = ?')
        .bind(id),
      db.prepare('DELETE FROM feeds WHERE id = ? RETURNING id').bind(id),
    ])
    if (!deleted?.results.length) return c.json({ error: 'not found' }, 404)
    const result: UnsubscribeResult = {
      removed_entries: z.object({ n: z.number() }).parse(count?.results[0]).n,
    }
    return c.json(result)
  })

  app.put('/folders/order', async c => {
    const req = parseOr400(c, ReorderFoldersRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const { results } = await c.env.DB.prepare(
      `UPDATE folders
      SET position = (SELECT key FROM json_each(?1) WHERE value = folders.id)
      WHERE json_array_length(?1) = (SELECT count(*) FROM folders)
        AND NOT EXISTS (
          SELECT 1 FROM folders WHERE id NOT IN (SELECT value FROM json_each(?1))
        )
      RETURNING id`,
    )
      .bind(JSON.stringify(req.ids))
      .all()
    if (results.length === req.ids.length) return c.body(null, 204)
    const conflict: FolderConflict = { kind: 'folders-changed' }
    return c.json(conflict, 409)
  })

  app.patch('/folders/:id', async c => {
    const id = param(c, FolderIdParam, 'id')
    if (id instanceof Response) return id
    const req = parseOr400(c, RenameFolderRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const taken = await db
      .prepare('SELECT 1 FROM folders WHERE name = ? AND id != ?')
      .bind(req.name, id)
      .first()
    if (taken) {
      const conflict: FolderConflict = { kind: 'name-taken' }
      return c.json(conflict, 409)
    }
    const row = await db
      .prepare(
        'UPDATE folders SET name = ? WHERE id = ? RETURNING id, name, position',
      )
      .bind(req.name, id)
      .first()
    if (!row) return c.json({ error: 'not found' }, 404)
    return c.json(row)
  })

  app.delete('/folders/:id', async c => {
    const id = param(c, FolderIdParam, 'id')
    if (id instanceof Response) return id
    const db = c.env.DB
    const deleted = await db
      .prepare(
        'DELETE FROM folders WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM feeds WHERE folder_id = ?1) RETURNING id',
      )
      .bind(id)
      .first()
    if (deleted) return c.body(null, 204)
    const exists = await db
      .prepare('SELECT 1 FROM folders WHERE id = ?')
      .bind(id)
      .first()
    if (!exists) return c.json({ error: 'not found' }, 404)
    const conflict: FolderConflict = { kind: 'not-empty' }
    return c.json(conflict, 409)
  })

  return app
}
