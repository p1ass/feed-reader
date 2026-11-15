import { Hono } from 'hono'
import { createCrawler } from './fetch-feed.ts'
import { pollDueFeeds } from './poll.ts'

type Env = {
  DB: D1Database
  USER_AGENT: string
}

const app = new Hono<{ Bindings: Env }>()

app.get('/api/health', c => c.json({ ok: true }))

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
