import puppeteer, {
  type Browser,
  type HTTPRequest,
  type Page,
} from '@cloudflare/puppeteer'
import { z } from 'zod'
import { datesOf, parseRenderedPage, type RenderedHtml } from './page.ts'

export type RenderedPage = { status: number; url: string } & RenderedHtml
export type RenderPage = (url: string) => Promise<RenderedPage>

const CachedPage = z.object({
  status: z.number(),
  url: z.string(),
  html: z.string(),
  fragments: z.array(z.string()),
})

const TIMEOUT_MS = 25_000
const ARTICLES_TIMEOUT_MS = 10_000
const ELEMENT_COUNT = 'document.getElementsByTagName("*").length'
const REUSE_SEC = 10 * 60

export function createRenderer(binding: Fetcher): RenderPage {
  let browser: Promise<Browser> | null = null
  let rendering = 0
  return async url => {
    const reusable = await reusablePage(url)
    if (reusable) return reusable
    browser ??= puppeteer.launch(binding)
    const current = browser
    rendering++
    try {
      const page = await renderIn(await current, url)
      if (page.status === 200) await keepForReuse(url, page)
      return page
    } finally {
      rendering--
      if (rendering === 0) {
        browser = null
        await current.then(
          b => b.close(),
          () => {},
        )
      }
    }
  }
}

// 検索の直後に購読すると同じページを続けて開くことになり、短時間の連続アクセスを 403 で拒否するサイトがある。
const cacheKey = (url: string) =>
  `https://rendered-page.invalid/json?url=${encodeURIComponent(url)}`

async function reusablePage(url: string): Promise<RenderedPage | null> {
  const cached = await caches.default.match(cacheKey(url))
  return cached ? CachedPage.parse(await cached.json()) : null
}

async function keepForReuse(url: string, page: RenderedPage) {
  await caches.default.put(
    cacheKey(url),
    Response.json(page, {
      headers: { 'Cache-Control': `max-age=${REUSE_SEC}` },
    }),
  )
}

async function renderIn(browser: Browser, url: string): Promise<RenderedPage> {
  const page = await browser.newPage()
  try {
    const data = trackData(page, new URL(url).host)
    const response = await page.goto(url, {
      waitUntil: 'load',
      timeout: TIMEOUT_MS,
    })
    if (!response) throw new Error(`no response from ${url}`)
    return {
      status: response.status(),
      url: page.url(),
      ...(response.ok()
        ? await htmlWithArticles(page, data)
        : { html: await page.content(), fragments: [] }),
    }
  } finally {
    await page.close()
  }
}

type DataRequests = {
  loading: Map<HTTPRequest, PromiseWithResolvers<void>>
  fragments: string[]
}

function trackData(page: Page, host: string): DataRequests {
  const data: DataRequests = { loading: new Map(), fragments: [] }
  const finish = (request: HTTPRequest) => {
    data.loading.get(request)?.resolve()
    data.loading.delete(request)
  }
  page.on('request', request => {
    const isData = ['xhr', 'fetch'].includes(request.resourceType())
    if (isData && new URL(request.url()).host === host) {
      data.loading.set(request, Promise.withResolvers())
    }
  })
  page.on('requestfailed', finish)
  page.on('requestfinished', async request => {
    if (!data.loading.has(request)) return
    try {
      const response = request.response()
      if (response?.headers()['content-type']?.includes('html')) {
        data.fragments.push(await response.text())
      }
    } catch {
      // 受信後に破棄された本文は読めないので、表示された内容だけを解析する
    } finally {
      finish(request)
    }
  })
  return data
}

// 日付のある記事が揃うまで、データの受信とページの変化を契機に判定し直す。日付のないページは条件が成立しないので、上限で打ち切る
async function htmlWithArticles(
  page: Page,
  data: DataRequests,
): Promise<RenderedHtml> {
  const deadline = Date.now() + ARTICLES_TIMEOUT_MS
  const remaining = () => Math.max(1, deadline - Date.now())
  for (;;) {
    await within(remaining(), allLoaded(data))
    const elements = Number(await page.evaluate(ELEMENT_COUNT))
    const rendered = await htmlOf(page, data)
    if (data.loading.size === 0 && hasDates(rendered, page.url())) {
      return rendered
    }
    const changed = await page
      .waitForFunction(`${ELEMENT_COUNT} !== ${elements}`, {
        polling: 'mutation',
        timeout: remaining(),
      })
      .catch(() => null)
    if (!changed) return htmlOf(page, data)
  }
}

async function allLoaded({ loading }: DataRequests) {
  while (loading.size > 0) {
    await Promise.all([...loading.values()].map(({ promise }) => promise))
  }
}

async function within(ms: number, done: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<void>(resolve => {
    timer = setTimeout(resolve, ms)
  })
  await Promise.race([done, limit])
  clearTimeout(timer)
}

// 受信した一覧を効果の後に表示するサイトでも抽出できるよう、受信した HTML を表示の前から解析の対象にする
async function htmlOf(
  page: Page,
  { fragments }: DataRequests,
): Promise<RenderedHtml> {
  return { html: await page.content(), fragments: [...fragments] }
}

function hasDates(rendered: RenderedHtml, url: string): boolean {
  const parsed = parseRenderedPage(rendered, url)
  return parsed.ok && datesOf(parsed.feed).length > 0
}
