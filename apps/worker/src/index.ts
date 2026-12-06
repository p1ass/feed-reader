import { Hono } from 'hono'
import { type AccessEnv, requireAccess } from './access.ts'
import { apiRoutes, sharedCrawler } from './api.ts'
import { runCron } from './cron.ts'

type Env = AccessEnv & {
  DB: D1Database
  USER_AGENT: string
  ENRICH_TOKEN?: string
  SARASHINA_API_KEY?: string
}

const app = new Hono<{ Bindings: Env }>()

app.use('/api/*', requireAccess())
app.route('/api', apiRoutes())

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runCron(env.DB, sharedCrawler(env.USER_AGENT), Date.now))
  },
} satisfies ExportedHandler<Env>
