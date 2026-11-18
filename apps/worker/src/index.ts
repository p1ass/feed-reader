import { Hono } from 'hono'
import { type AccessEnv, requireAccess } from './access.ts'
import { backfillCanonicalUrls, CANONICAL_BACKFILL_LIMIT } from './dedupe.ts'
import { createCrawler } from './fetch-feed.ts'
import { pollDueFeeds } from './poll.ts'
import { BACKFILL_LIMIT, backfillPreviews } from './preview.ts'
import { editionRoutes } from './routes/edition.ts'
import { enrichRoutes } from './routes/enrich.ts'
import { iconRoutes } from './routes/icons.ts'
import { readerRoutes } from './routes/reader.ts'
import { searchRoutes } from './routes/search.ts'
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

app.get('/api/health', c => c.json({ ok: true }))
app.route('/api/enrich', enrichRoutes)
app.route('/api', readerRoutes())
app.route('/api', iconRoutes())
app.route('/api', searchRoutes())
app.route('/api', editionRoutes())
app.route('/api', subscriptionRoutes(crawlerFor))

export default {
  fetch: app.fetch,
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        const polled = await pollDueFeeds(
          env.DB,
          crawlerFor(env.USER_AGENT),
          Date.now,
        )
        console.log('poll', JSON.stringify(polled))
        const deduped = await backfillCanonicalUrls(
          env.DB,
          CANONICAL_BACKFILL_LIMIT,
        )
        console.log('canonical backfill', JSON.stringify(deduped))
        const backfilled = await backfillPreviews(env.DB, BACKFILL_LIMIT)
        console.log('preview backfill', JSON.stringify(backfilled))
      })(),
    )
  },
} satisfies ExportedHandler<Env>
