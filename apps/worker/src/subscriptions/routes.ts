import {
  DiscoverRequest,
  type Discovery,
  FeedId,
  type FolderConflict,
  FolderId,
  type FolderTree,
  MoveFeedRequest,
  RenameFeedRequest,
  RenameFolderRequest,
  ReorderFoldersRequest,
  SubscribeRequest,
  type SubscribeResult,
  type UnsubscribeResult,
} from '@feed-reader/shared/subscriptions'
import { Hono } from 'hono'
import {
  type Crawler,
  type CrawlerEnv,
  fetchFeed,
  recordFirstFetch,
} from '../crawl/service.ts'
import { markCounts, markViewRead } from '../entry-states/service.ts'
import { idParam, jsonBody, parseOr400 } from '../request.ts'
import {
  deleteFeed,
  deleteFolder,
  feedSettings,
  feedWithUrl,
  folderMissing,
  folderTree,
  insertFeed,
  moveFeed,
  renameFeed,
  renameFolder,
  reorderFolders,
  subscribedIds,
} from './d1.ts'
import {
  discover,
  type Found,
  failureOf,
  parseHttpUrl,
  type RawDiscovery,
} from './discover.ts'

type Env = { Bindings: CrawlerEnv & { DB: D1Database } }

async function annotated(
  db: D1Database,
  raw: RawDiscovery,
): Promise<Discovery> {
  const annotate = async (found: Found) => {
    const ids = await subscribedIds(db, [found.url])
    return { ...found, subscribed: ids.get(found.url) ?? null }
  }
  switch (raw.kind) {
    case 'feed':
      return { kind: 'feed', feed: await annotate(raw.feed) }
    case 'candidates':
      return {
        kind: 'candidates',
        candidates: await Promise.all(raw.candidates.map(annotate)),
      }
    case 'page':
      return { ...raw, page: await annotate(raw.page) }
    case 'invalid-url':
    case 'fetch-error':
    case 'not-found':
      return raw
  }
}

export function subscriptionRoutes(
  crawlerFor: (env: CrawlerEnv) => Crawler,
  now: () => number,
) {
  const app = new Hono<Env>()

  app.get('/tree', async c => {
    const db = c.env.DB
    const [tree, marks] = await Promise.all([folderTree(db), markCounts(db)])
    const result: FolderTree = { ...tree, ...marks }
    return c.json(result)
  })

  app.post('/subscriptions/discover', async c => {
    const req = parseOr400(c, DiscoverRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const raw = await discover(req.url, crawlerFor(c.env), now)
    return c.json(await annotated(c.env.DB, raw))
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
      const existing = await feedWithUrl(db, url.href)
      return existing
        ? reply(
            { kind: 'duplicate', feed_id: existing.id, title: existing.title },
            409,
          )
        : null
    }
    const existing = await duplicate()
    if (existing) return existing
    if (await folderMissing(db, req.folder)) {
      return c.json({ error: 'folder not found' }, 404)
    }

    const outcome = await fetchFeed(
      { url: url.href, source: req.source, etag: null, lastModified: null },
      crawlerFor(c.env),
      now,
    )
    if (outcome.kind !== 'ok') return reply(failureOf(url.href, outcome), 422)

    const id = await insertFeed(
      db,
      {
        url: url.href,
        source: req.source,
        title: outcome.feed.title?.trim() || url.hostname,
        siteUrl: outcome.feed.siteUrl,
        folder: req.folder,
      },
      now(),
    )
    if (id === null) {
      const raced = await duplicate()
      if (!raced) throw new Error(`feed insert returned nothing: ${url.href}`)
      return raced
    }
    await recordFirstFetch(db, id, outcome, now())
    if (req.source !== 'feed') {
      await markViewRead(db, { kind: 'feed', id }, now(), now())
    }
    return reply({ kind: 'subscribed', feed_id: id }, 201)
  })

  app.get('/feeds/:id', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const settings = await feedSettings(c.env.DB, id)
    if (!settings) return c.json({ error: 'not found' }, 404)
    return c.json(settings)
  })

  app.patch('/feeds/:id', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const req = parseOr400(c, MoveFeedRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    if (await folderMissing(db, req.folder)) {
      return c.json({ error: 'folder not found' }, 404)
    }
    const moved = await moveFeed(db, id, req.folder)
    if (!moved) return c.json({ error: 'not found' }, 404)
    return c.json(moved)
  })

  app.put('/feeds/:id/title', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const req = parseOr400(c, RenameFeedRequest, await jsonBody(c))
    if (req instanceof Response) return req
    return (await renameFeed(c.env.DB, id, req.title))
      ? c.body(null, 204)
      : c.json({ error: 'not found' }, 404)
  })

  app.delete('/feeds/:id', async c => {
    const id = parseOr400(c, idParam(FeedId), c.req.param('id'))
    if (id instanceof Response) return id
    const removed = await deleteFeed(c.env.DB, id)
    if (removed === null) return c.json({ error: 'not found' }, 404)
    const result: UnsubscribeResult = { removed_entries: removed }
    return c.json(result)
  })

  app.put('/folders/order', async c => {
    const req = parseOr400(c, ReorderFoldersRequest, await jsonBody(c))
    if (req instanceof Response) return req
    if (await reorderFolders(c.env.DB, req.ids)) return c.body(null, 204)
    const conflict: FolderConflict = { kind: 'folders-changed' }
    return c.json(conflict, 409)
  })

  app.patch('/folders/:id', async c => {
    const id = parseOr400(c, idParam(FolderId), c.req.param('id'))
    if (id instanceof Response) return id
    const req = parseOr400(c, RenameFolderRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const result = await renameFolder(c.env.DB, id, req.name)
    switch (result.kind) {
      case 'renamed':
        return c.json(result.folder)
      case 'name-taken': {
        const conflict: FolderConflict = { kind: 'name-taken' }
        return c.json(conflict, 409)
      }
      case 'not-found':
        return c.json({ error: 'not found' }, 404)
    }
  })

  app.delete('/folders/:id', async c => {
    const id = parseOr400(c, idParam(FolderId), c.req.param('id'))
    if (id instanceof Response) return id
    const result = await deleteFolder(c.env.DB, id)
    switch (result) {
      case 'deleted':
        return c.body(null, 204)
      case 'not-empty': {
        const conflict: FolderConflict = { kind: 'not-empty' }
        return c.json(conflict, 409)
      }
      case 'not-found':
        return c.json({ error: 'not found' }, 404)
    }
  })

  return app
}
