import { Hono } from 'hono'
import { type AccessEnv, requireAccess } from './access.ts'
import { runCron } from './cron.ts'
import { createCrawler } from './fetch-feed.ts'
import { editionRoutes } from './routes/edition.ts'
import { enrichRoutes } from './routes/enrich.ts'
import { iconRoutes } from './routes/icons.ts'
import { readerRoutes } from './routes/reader.ts'
import { searchRoutes } from './routes/search.ts'
import { statusRoutes } from './routes/status.ts'
import { subscriptionRoutes } from './routes/subscriptions.ts'

type Env = AccessEnv & {
  DB: D1Database
  USER_AGENT: string
  ENRICH_TOKEN?: string
}

let crawler: ReturnType<typeof createCrawler> | undefined
const crawlerFor = (userAgent: string) => {
  crawler ??= createCrawler(userAgent)
  return crawler
}

const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', requireAccess())

app.route('/api/enrich', enrichRoutes)
app.route('/api', statusRoutes())
app.route('/api', readerRoutes())
app.route('/api', iconRoutes())
app.route('/api', searchRoutes())
app.route('/api', editionRoutes())
app.route('/api', subscriptionRoutes(crawlerFor))

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runCron(env.DB, crawlerFor(env.USER_AGENT), Date.now))
  },
} satisfies ExportedHandler<Env>
