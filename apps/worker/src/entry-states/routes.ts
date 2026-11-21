import { EntryId } from '@feed-reader/shared/entries'
import {
  EntryStatePatch,
  MarkEntriesReadRequest,
  MarkReadRequest,
  ReadEventBatch,
} from '@feed-reader/shared/entry-states'
import { Hono } from 'hono'
import { idParam, jsonBody, parseOr400 } from '../request.ts'
import {
  applyPatch,
  markEntriesRead,
  markViewRead,
  recordEvents,
} from './d1.ts'

type Env = { Bindings: { DB: D1Database } }

export function entryStateRoutes(now: () => number) {
  const app = new Hono<Env>()

  app.put('/entries/:id/state', async c => {
    const id = parseOr400(c, idParam(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const patch = parseOr400(c, EntryStatePatch, await jsonBody(c))
    if (patch instanceof Response) return patch
    const state = await applyPatch(c.env.DB, id, patch, now())
    if (!state) return c.json({ error: 'not found' }, 404)
    return c.json(state)
  })

  app.post('/mark-read', async c => {
    const req = parseOr400(c, MarkReadRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const marked = await markViewRead(c.env.DB, req.view, req.older_than, now())
    return c.json({ marked })
  })

  app.post('/entries/read', async c => {
    const req = parseOr400(c, MarkEntriesReadRequest, await jsonBody(c))
    if (req instanceof Response) return req
    return c.json({ marked: await markEntriesRead(c.env.DB, req.ids, now()) })
  })

  app.post('/events', async c => {
    const events = parseOr400(c, ReadEventBatch, await jsonBody(c))
    if (events instanceof Response) return events
    await recordEvents(c.env.DB, events, now())
    return c.body(null, 204)
  })

  return app
}
