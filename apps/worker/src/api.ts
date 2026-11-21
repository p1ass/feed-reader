import { Hono } from 'hono'
import { crawlRoutes } from './crawl/routes.ts'
import { type Crawler, createCrawler } from './crawl/service.ts'
import { enrichRoutes } from './enrich/routes.ts'
import { entryRoutes } from './entries/routes.ts'
import { entryStateRoutes } from './entry-states/routes.ts'
import { frontPageRoutes } from './front-page/routes.ts'
import { iconRoutes } from './icons/routes.ts'
import { monitoringRoutes } from './monitoring/routes.ts'
import { searchRoutes } from './search/routes.ts'
import { subscriptionRoutes } from './subscriptions/routes.ts'

export type ApiDeps = {
  now: () => number
  crawlerFor: (userAgent: string) => Crawler
  fetcher: typeof fetch
}

let crawler: Crawler | undefined
export const sharedCrawler = (userAgent: string) => {
  crawler ??= createCrawler(userAgent)
  return crawler
}

export function apiRoutes(deps: Partial<ApiDeps> = {}) {
  const now = deps.now ?? (() => Date.now())
  const crawlerFor = deps.crawlerFor ?? sharedCrawler
  const app = new Hono()
  app.route('/enrich', enrichRoutes(now))
  app.route('/', monitoringRoutes(now))
  app.route('/', subscriptionRoutes(crawlerFor, now))
  app.route('/', crawlRoutes(crawlerFor, now))
  app.route('/', entryRoutes(now))
  app.route('/', entryStateRoutes(now))
  app.route('/', iconRoutes(now, deps.fetcher))
  app.route('/', searchRoutes())
  app.route('/', frontPageRoutes())
  return app
}
