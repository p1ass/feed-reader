import {
  FrontPageArrangement,
  FrontPageRequest,
} from '@feed-reader/shared/front-page'
import { Hono } from 'hono'
import { vectorsOf } from '../embeddings/service.ts'
import { summariesOf } from '../entries/service.ts'
import { jsonBody, parseOr400 } from '../request.ts'
import { signalsExcept } from './d1.ts'
import { MIN_SIGNALS, place, scoreStories } from './model.ts'

type Env = { Bindings: { DB: D1Database } }

export function frontPageRoutes() {
  const app = new Hono<Env>()

  app.post('/front-page', async c => {
    const req = parseOr400(c, FrontPageRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const ids = [...new Set(req.ids)]
    const summaries = await summariesOf(db, ids)
    const candidates = ids
      .flatMap(id => {
        const summary = summaries.get(id)
        return summary && !summary.read ? [summary] : []
      })
      .slice(0, req.size)
    const candidateIds = candidates.map(c => c.id)
    const [vectors, signals] = await Promise.all([
      vectorsOf(db, candidateIds),
      signalsExcept(db, candidateIds, Date.now()),
    ])
    const arrangement = FrontPageArrangement.parse({
      stories: place(scoreStories(candidates, vectors, signals), req.headlines),
      basis: signals.length < MIN_SIGNALS ? 'recency' : 'signals',
      signals: signals.length,
    })
    return c.json(arrangement)
  })

  return app
}
