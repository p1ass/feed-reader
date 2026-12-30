import { Hono } from 'hono'
import { type AccessEnv, requireAccess } from './access.ts'
import { apiRoutes } from './api.ts'
import { type CrawlerEnv, createCrawler } from './crawl/service.ts'
import { runCron } from './cron.ts'

type Env = AccessEnv &
  CrawlerEnv & {
    DB: D1Database
    ENRICH_TOKEN?: string
    SARASHINA_API_KEY?: string
  }

const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', requireAccess())
app.route('/api', apiRoutes())

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runCron(env.DB, createCrawler(env), Date.now))
  },
} satisfies ExportedHandler<Env>
