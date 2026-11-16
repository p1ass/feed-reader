import { Hono } from 'hono'
import { createCrawler } from './fetch-feed.ts'
import { pollDueFeeds } from './poll.ts'
import { enrichRoutes } from './routes/enrich.ts'
import { iconRoutes } from './routes/icons.ts'
import { readerRoutes } from './routes/reader.ts'
import { searchRoutes } from './routes/search.ts'

type Env = {
  DB: D1Database
  USER_AGENT: string
  ENRICH_TOKEN?: string
}

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', c => c.json({ ok: true }))
app.route('/api/enrich', enrichRoutes)
app.route('/api', readerRoutes())
app.route('/api', iconRoutes())
app.route('/api', searchRoutes())

let crawler: ReturnType<typeof createCrawler> | undefined

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    crawler ??= createCrawler(env.USER_AGENT)
    ctx.waitUntil(
      pollDueFeeds(env.DB, crawler, Date.now).then(summary =>
        console.log('poll', JSON.stringify(summary)),
      ),
    )
  },
} satisfies ExportedHandler<Env>
