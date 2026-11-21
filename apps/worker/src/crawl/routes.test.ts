import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRoutes } from '../api.ts'
import { createCrawler } from '../crawl/service.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'

const UA = 'test-reader/1.0 (+https://example.test)'
const NOW = 1_800_000_000_000

let sqlite: DatabaseSync
let app: ReturnType<typeof apiRoutes>
let site: Record<string, () => Response>
let requested: string[]

const atom = (title: string) =>
  new Response(
    `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title></feed>`,
    { headers: { 'Content-Type': 'application/atom+xml' } },
  )

beforeEach(() => {
  sqlite = migratedSqlite()
  site = {}
  requested = []
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input)
    requested.push(url)
    return site[url]?.() ?? new Response('not found', { status: 404 })
  })
  const crawler = createCrawler(UA)
  app = apiRoutes({ crawlerFor: () => crawler, now: () => NOW })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function request(path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite), USER_AGENT: UA })
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

describe('フィードの再取得 POST /feeds/:id/refetch', () => {
  it('取得できると不調が解消した状態を返し、届いた記事を保存する', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, created_at) VALUES (3, 'https://blog.example/feed.atom', 'Blog', 'http-error', 3, 'HTTP 503', 0)",
    )
    site['https://blog.example/feed.atom'] = () =>
      new Response(
        `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
<entry><id>a</id><title>復旧後の記事</title><updated>2027-01-01T00:00:00Z</updated></entry>
</feed>`,
        { headers: { 'Content-Type': 'application/atom+xml' } },
      )

    const res = await request('/feeds/3/refetch', send('POST'))

    expect(await res.json()).toEqual({ kind: 'ok' })
    expect(
      sqlite.prepare('SELECT title FROM entries WHERE feed_id = 3').all(),
    ).toEqual([{ title: '復旧後の記事' }])
  })

  it('取得できなければ失敗の回数を 1 増やした不調を返し、最後に取得できた時刻は変えない', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, last_success_at, created_at) VALUES (3, 'https://blog.example/feed.atom', 'Blog', 'http-error', 3, 'HTTP 410', 5000, 0)",
    )
    site['https://blog.example/feed.atom'] = () =>
      new Response('gone', { status: 410 })

    const res = await request('/feeds/3/refetch', send('POST'))

    expect(await res.json()).toEqual({
      kind: 'failing',
      status: 'http-error',
      errorCount: 4,
      lastError: 'HTTP 410',
      lastSuccessAt: 5000,
    })
  })
})

describe('フィードの移転', () => {
  it('恒久的なリダイレクトだけを経てフィードを取得できたら、フィードの URL を移転先に更新する', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'http://blog.example/feed', 'Blog', 0)",
    )
    site['http://blog.example/feed'] = () =>
      new Response(null, {
        status: 301,
        headers: { Location: 'https://blog.example/feed' },
      })
    site['https://blog.example/feed'] = () =>
      new Response(null, {
        status: 308,
        headers: { Location: '/feed.atom' },
      })
    site['https://blog.example/feed.atom'] = () => atom('Blog')

    await request('/feeds/3/refetch', send('POST'))

    expect(sqlite.prepare('SELECT url FROM feeds WHERE id = 3').get()).toEqual({
      url: 'https://blog.example/feed.atom',
    })
  })

  it('一時的なリダイレクトを経たときはフィードの URL を変えない', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'http://blog.example/feed', 'Blog', 0)",
    )
    site['http://blog.example/feed'] = () =>
      new Response(null, {
        status: 301,
        headers: { Location: 'https://blog.example/feed' },
      })
    site['https://blog.example/feed'] = () =>
      new Response(null, {
        status: 302,
        headers: { Location: '/feed.atom' },
      })
    site['https://blog.example/feed.atom'] = () => atom('Blog')

    await request('/feeds/3/refetch', send('POST'))

    expect(sqlite.prepare('SELECT url FROM feeds WHERE id = 3').get()).toEqual({
      url: 'http://blog.example/feed',
    })
  })

  it('移転先の URL を別のフィードとして購読していれば、URL を変えずに取得結果を保存する', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (3, 'http://blog.example/feed', 'Blog', 0),
        (4, 'https://blog.example/feed.atom', 'Blog (https)', 0);
    `)
    site['http://blog.example/feed'] = () =>
      new Response(null, {
        status: 301,
        headers: { Location: 'https://blog.example/feed.atom' },
      })
    site['https://blog.example/feed.atom'] = () => atom('Blog')

    const res = await request('/feeds/3/refetch', send('POST'))

    expect(await res.json()).toEqual({ kind: 'ok' })
    expect(
      sqlite.prepare('SELECT id, url FROM feeds ORDER BY id').all(),
    ).toEqual([
      { id: 3, url: 'http://blog.example/feed' },
      { id: 4, url: 'https://blog.example/feed.atom' },
    ])
  })
})
