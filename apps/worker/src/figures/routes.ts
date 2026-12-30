import { FigureId } from '@feed-reader/shared/figures'
import { Hono } from 'hono'
import { parseOr400 } from '../request.ts'
import { figureImage } from './d1.ts'

type Env = { Bindings: { DB: D1Database } }

export function figureRoutes() {
  const app = new Hono<Env>()

  app.get('/figures/:id', async c => {
    const id = parseOr400(c, FigureId, c.req.param('id'))
    if (id instanceof Response) return id
    const image = await figureImage(c.env.DB, id)
    if (!image) return c.json({ error: 'not found' }, 404)
    return c.body(image, 200, {
      'Content-Type': 'image/webp',
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    })
  })

  return app
}
