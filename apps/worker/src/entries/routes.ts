import {
  EntryId,
  EntryListQuery,
  type NewEntryCount,
  NewEntryCountQuery,
} from '@feed-reader/shared/entries'
import { listScope } from '@feed-reader/shared/views'
import { Hono } from 'hono'
import { idParam, parseOr400 } from '../request.ts'
import { entryDetail, entryPage, newEntryCount } from './d1.ts'

type Env = { Bindings: { DB: D1Database } }

export function entryRoutes(now: () => number) {
  const app = new Hono<Env>()

  app.get('/entries', async c => {
    const query = parseOr400(c, EntryListQuery, c.req.query())
    if (query instanceof Response) return query
    const page = await entryPage(
      c.env.DB,
      {
        scope: listScope(query.view, query.unread),
        sort: query.sort,
        cursor: query.cursor,
        limit: query.limit,
      },
      now(),
    )
    return c.json(page)
  })

  app.get('/entries/new-count', async c => {
    const query = parseOr400(c, NewEntryCountQuery, c.req.query())
    if (query instanceof Response) return query
    const count: NewEntryCount = {
      count: await newEntryCount(
        c.env.DB,
        listScope(query.view, query.unread),
        query.since,
      ),
    }
    return c.json(count)
  })

  app.get('/entries/:id', async c => {
    const id = parseOr400(c, idParam(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const entry = await entryDetail(c.env.DB, id)
    if (!entry) return c.json({ error: 'not found' }, 404)
    return c.json(entry)
  })

  return app
}
