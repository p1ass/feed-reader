import puppeteer, { type Browser } from '@cloudflare/puppeteer'

export type RenderedPage = { status: number; url: string; html: string }
export type RenderPage = (url: string) => Promise<RenderedPage>

const TIMEOUT_MS = 25_000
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
  `https://rendered-page.invalid/?url=${encodeURIComponent(url)}`

async function reusablePage(url: string): Promise<RenderedPage | null> {
  const cached = await caches.default.match(cacheKey(url))
  if (!cached) return null
  return {
    status: 200,
    url: cached.headers.get('Content-Location') ?? url,
    html: await cached.text(),
  }
}

async function keepForReuse(url: string, page: RenderedPage) {
  await caches.default.put(
    cacheKey(url),
    new Response(page.html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Location': page.url,
        'Cache-Control': `max-age=${REUSE_SEC}`,
      },
    }),
  )
}

async function renderIn(browser: Browser, url: string): Promise<RenderedPage> {
  const page = await browser.newPage()
  try {
    const response = await page.goto(url, {
      waitUntil: 'networkidle2',
      timeout: TIMEOUT_MS,
    })
    if (!response) throw new Error(`no response from ${url}`)
    return {
      status: response.status(),
      url: page.url(),
      html: await page.content(),
    }
  } finally {
    await page.close()
  }
}
