import { Hono } from 'hono'
import { crawlRoutes } from './crawl/routes.ts'
import {
  type CrawlerEnv,
  createCrawler,
  type RenderPage,
} from './crawl/service.ts'
import { enrichRoutes } from './enrich/routes.ts'
import { entryRoutes } from './entries/routes.ts'
import { entryStateRoutes } from './entry-states/routes.ts'
import { figureRoutes } from './figures/routes.ts'
import { frontPageRoutes } from './front-page/routes.ts'
import { iconRoutes } from './icons/routes.ts'
import { monitoringRoutes } from './monitoring/routes.ts'
import { searchRoutes } from './search/routes.ts'
import { subscriptionRoutes } from './subscriptions/routes.ts'

export type ApiDeps = {
  now: () => number
  render: RenderPage
  fetcher: typeof fetch
}

export function apiRoutes(deps: Partial<ApiDeps> = {}) {
  const now = deps.now ?? (() => Date.now())
  const crawlerFor = (env: CrawlerEnv) => createCrawler(env, deps.render)
  const app = new Hono()
  app.route('/enrich', enrichRoutes(now))
  app.route('/', monitoringRoutes(now))
  app.route('/', subscriptionRoutes(crawlerFor, now))
  app.route('/', crawlRoutes(crawlerFor, now))
  app.route('/', entryRoutes(now))
  app.route('/', entryStateRoutes(now))
  app.route('/', iconRoutes(now, deps.fetcher))
  app.route('/', figureRoutes())
  app.route('/', searchRoutes())
  app.route('/', frontPageRoutes())
  return app
}
