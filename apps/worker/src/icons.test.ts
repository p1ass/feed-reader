import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { iconCandidates, resolveIcon } from './icons.ts'
import { iconRoutes } from './routes/icons.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

function fakeWeb(pages: Record<string, () => Response>) {
  return (async (input: RequestInfo | URL) =>
    pages[String(input)]?.() ??
    new Response('missing', { status: 404 })) as typeof fetch
}

const html = (body: string) => () =>
  new Response(body, { headers: { 'Content-Type': 'text/html' } })
const image = (type: string, bytes: BodyInit) => () =>
  new Response(bytes, { headers: { 'Content-Type': type } })

function getIcon(
  sqlite: DatabaseSync,
  feedId: number,
  now: number,
  web: typeof fetch,
) {
  return iconRoutes(() => now, web).request(
    `/feeds/${feedId}/icon`,
    undefined,
    {
      DB: d1(sqlite),
      USER_AGENT: 'ua',
    },
  )
}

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
    const web = fakeWeb({
      'https://a.example/': html(
        '<link rel="icon" href="/broken.png"><link rel="icon" href="/ok.png">',
      ),
      'https://a.example/ok.png': image(
        'image/png',
        new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      ),
    })

    expect(await resolveIcon('https://a.example/', 'ua', web)).toEqual({
      contentType: 'image/png',
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    })
  })

  it('falls back to /favicon.ico when the page cannot be loaded', async () => {
    const web = fakeWeb({
      'https://b.example/favicon.ico': image(
        'image/x-icon',
        new Uint8Array([1, 2, 3]),
      ),
    })

    expect(await resolveIcon('https://b.example/', 'ua', web)).toEqual({
      contentType: 'image/x-icon',
      bytes: new Uint8Array([1, 2, 3]),
    })
  })

  it('rejects an icon URL that answers with a non-image', async () => {
    const web = fakeWeb({
      'https://c.example/': html('<link rel="icon" href="/page.html">'),
      'https://c.example/page.html': html('<html></html>'),
    })

    expect(await resolveIcon('https://c.example/', 'ua', web)).toBeNull()
  })

  it('rejects an icon larger than 100 KiB', async () => {
    const web = fakeWeb({
      'https://c.example/favicon.ico': image(
        'image/x-icon',
        new Uint8Array(100 * 1024 + 1),
      ),
    })

    expect(await resolveIcon('https://c.example/', 'ua', web)).toBeNull()
  })
})

describe('GET /feeds/:id/icon', () => {
  it('serves the resolved icon with a 30-day cache header', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, site_url, created_at) VALUES (1, 'https://a.example/feed', 'A', 'https://a.example/', 0)",
    )
    const web = fakeWeb({
      'https://a.example/': html('<link rel="icon" href="/i.png">'),
      'https://a.example/i.png': image(
        'image/png',
        new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      ),
    })

    const res = await getIcon(sqlite, 1, 0, web)

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=2592000')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    )
  })

  it('keeps serving the stored icon for 29 days even after the site goes away', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, site_url, created_at) VALUES (1, 'https://a.example/feed', 'A', 'https://a.example/', 0)",
    )
    await getIcon(
      sqlite,
      1,
      0,
      fakeWeb({
        'https://a.example/favicon.ico': image(
          'image/png',
          new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        ),
      }),
    )

    const res = await getIcon(sqlite, 1, 29 * 24 * 60 * 60 * 1000, fakeWeb({}))

    expect(res.status).toBe(200)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    )
  })

  it('keeps answering 404 for 6 days after a failed lookup even if an icon appears', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (2, 'https://b.example/feed', 'B', 0)",
    )
    await getIcon(sqlite, 2, 0, fakeWeb({}))

    const res = await getIcon(
      sqlite,
      2,
      6 * 24 * 60 * 60 * 1000,
      fakeWeb({
        'https://b.example/favicon.ico': image(
          'image/x-icon',
          new Uint8Array([1, 2, 3]),
        ),
      }),
    )

    expect(res.status).toBe(404)
  })

  it('looks again 8 days after a failed lookup', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (2, 'https://b.example/feed', 'B', 0)",
    )
    await getIcon(sqlite, 2, 0, fakeWeb({}))

    const res = await getIcon(
      sqlite,
      2,
      8 * 24 * 60 * 60 * 1000,
      fakeWeb({
        'https://b.example/favicon.ico': image(
          'image/x-icon',
          new Uint8Array([1, 2, 3]),
        ),
      }),
    )

    expect(res.status).toBe(200)
  })

  it('serves an SVG icon under a locked-down CSP without sniffing', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (2, 'https://b.example/feed', 'B', 0)",
    )
    const web = fakeWeb({
      'https://b.example/favicon.ico': image(
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg"/>',
      ),
    })

    const res = await getIcon(sqlite, 2, 0, web)

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Security-Policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    )
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })
})
