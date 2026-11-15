import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { iconCandidates, resolveIcon } from './icons.ts'
import { iconRoutes } from './routes/icons.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

function fakeWeb(pages: Record<string, () => Response>) {
  const requested: string[] = []
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input)
    requested.push(url)
    const page = pages[url]
    return page ? page() : new Response('missing', { status: 404 })
  }) as typeof fetch
  return { fetcher, requested }
}

const html = (body: string) => () =>
  new Response(body, { headers: { 'Content-Type': 'text/html' } })
const image =
  (type: string, bytes: BodyInit = png) =>
  () =>
    new Response(bytes, { headers: { 'Content-Type': type } })

describe('iconCandidates', () => {
  it('reads icon links in any attribute order, then touch icons, then /favicon.ico', () => {
    const page = `<head>
      <link rel="apple-touch-icon" href="/touch.png">
      <LINK href='icons/a.png' REL="shortcut icon">
      <link rel=icon href=//cdn.example/b.ico>
      <link rel="stylesheet" href="/x.css">
      <link rel="icon" href="javascript:alert(1)">
    </head>`
    expect(iconCandidates(page, 'https://blog.example/posts/')).toEqual([
      'https://blog.example/posts/icons/a.png',
      'https://cdn.example/b.ico',
      'https://blog.example/touch.png',
      'https://blog.example/favicon.ico',
    ])
  })
})

describe('resolveIcon', () => {
  it('uses the first declared icon that is an image', async () => {
    const { fetcher } = fakeWeb({
      'https://a.example/': html(
        '<link rel="icon" href="/broken.png"><link rel="icon" href="/ok.png">',
      ),
      'https://a.example/ok.png': image('image/png'),
    })
    expect(await resolveIcon('https://a.example/', 'ua', fetcher)).toEqual({
      contentType: 'image/png',
      bytes: png,
    })
  })

  it('falls back to /favicon.ico when the page declares nothing or fails', async () => {
    const { fetcher } = fakeWeb({
      'https://b.example/favicon.ico': image('image/x-icon'),
    })
    expect(
      (await resolveIcon('https://b.example/', 'ua', fetcher))?.contentType,
    ).toBe('image/x-icon')
  })

  it('rejects responses that are not images or are too large', async () => {
    const { fetcher } = fakeWeb({
      'https://c.example/': html('<link rel="icon" href="/page.html">'),
      'https://c.example/page.html': html('<html></html>'),
      'https://c.example/favicon.ico': image(
        'image/x-icon',
        new Uint8Array(100 * 1024 + 1),
      ),
    })
    expect(await resolveIcon('https://c.example/', 'ua', fetcher)).toBeNull()
  })
})

describe('GET /feeds/:id/icon', () => {
  let sqlite: DatabaseSync
  let clock: number

  beforeEach(() => {
    sqlite = migratedSqlite()
    sqlite.exec(`INSERT INTO feeds (id, url, title, site_url, created_at) VALUES
      (1, 'https://a.example/feed', 'A', 'https://a.example/', 0),
      (2, 'https://b.example/feed', 'B', NULL, 0)`)
    clock = 0
  })

  const get = (web: ReturnType<typeof fakeWeb>, id: number) =>
    iconRoutes(() => clock, web.fetcher).request(
      `/feeds/${id}/icon`,
      undefined,
      {
        DB: d1(sqlite),
        USER_AGENT: 'ua',
      },
    )

  it('serves the resolved icon and caches it instead of refetching', async () => {
    const web = fakeWeb({
      'https://a.example/': html('<link rel="icon" href="/i.png">'),
      'https://a.example/i.png': image('image/png'),
    })
    const first = await get(web, 1)
    expect(first.status).toBe(200)
    expect(first.headers.get('Content-Type')).toBe('image/png')
    expect(first.headers.get('Cache-Control')).toContain('max-age=2592000')
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(png)
    const fetched = web.requested.length
    clock = 29 * 24 * 60 * 60 * 1000
    expect((await get(web, 1)).status).toBe(200)
    expect(web.requested.length).toBe(fetched)
  })

  it('remembers a failure for 7 days and serves SVG under a locked-down CSP', async () => {
    const web = fakeWeb({})
    expect((await get(web, 2)).status).toBe(404)
    const misses = web.requested.length
    clock = 6 * 24 * 60 * 60 * 1000
    expect((await get(web, 2)).status).toBe(404)
    expect(web.requested.length).toBe(misses)
    clock = 8 * 24 * 60 * 60 * 1000
    const svgWeb = fakeWeb({
      'https://b.example/favicon.ico': image(
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    })
    const res = await get(svgWeb, 2)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    )
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})
