import type { DatabaseSync } from 'node:sqlite'
import { Discovery, SubscribeResult } from '@feed-reader/shared/subscriptions'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCrawler } from '../fetch-feed.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { subscriptionRoutes } from './subscriptions.ts'

const UA = 'test-reader/1.0 (+https://example.test)'
const NOW = 1_800_000_000_000

let sqlite: DatabaseSync
let app: ReturnType<typeof subscriptionRoutes>
let site: Record<string, () => Response>
let requested: string[]

const html = (head: string) =>
  new Response(
    `<!doctype html><html><head>${head}</head><body></body></html>`,
    {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    },
  )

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
  app = subscriptionRoutes(
    () => crawler,
    () => NOW,
  )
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

async function discover(url: string) {
  const res = await request('/subscriptions/discover', send('POST', { url }))
  expect(res.status).toBe(200)
  return Discovery.parse(await res.json())
}

async function subscribe(url: string, folder: unknown = { kind: 'none' }) {
  const res = await request('/feeds', send('POST', { url, folder }))
  return { status: res.status, body: SubscribeResult.parse(await res.json()) }
}

const count = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n

describe('POST /subscriptions/discover', () => {
  it('resolves a relative alternate link against the page URL and validates it', async () => {
    site['https://blog.example/posts/'] = () =>
      html(
        '<link rel="alternate" type="application/atom+xml" title="Blog" href="feed.atom?lang=ja&amp;full=1">',
      )
    site['https://blog.example/posts/feed.atom?lang=ja&full=1'] = () =>
      atom('Example Blog')

    expect(await discover('https://blog.example/posts/')).toEqual({
      kind: 'feed',
      feed: {
        url: 'https://blog.example/posts/feed.atom?lang=ja&full=1',
        title: 'Example Blog',
        subscribed: null,
      },
    })
  })

  it('returns every alternate feed for the user to pick, marking ones already subscribed', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (7, 'https://blog.example/comments/feed', 'Comments', 0)",
    )
    site['https://blog.example/'] = () =>
      html(`
        <link rel="stylesheet" href="/style.css">
        <link rel="alternate" type="application/rss+xml" title="記事" href="/feed">
        <link rel="alternate" type="application/rss+xml" title="Blog &raquo; コメント" href="https://blog.example/comments/feed">
        <link rel="alternate" type="text/html" hreflang="en" href="/en/">`)

    expect(await discover('https://blog.example/')).toEqual({
      kind: 'candidates',
      candidates: [
        { url: 'https://blog.example/feed', title: '記事', subscribed: null },
        {
          url: 'https://blog.example/comments/feed',
          title: 'Blog » コメント',
          subscribed: 7,
        },
      ],
    })
  })

  it('falls back to conventional feed paths when the page declares none', async () => {
    site['https://blog.example/about'] = () => html('<title>About</title>')
    site['https://blog.example/index.xml'] = () => atom('Hugo Blog')

    expect(await discover('https://blog.example/about')).toMatchObject({
      kind: 'feed',
      feed: { url: 'https://blog.example/index.xml', title: 'Hugo Blog' },
    })
  })

  it('reports not-found when neither the page nor the conventional paths are feeds', async () => {
    site['https://plain.example/'] = () => html('<title>Plain</title>')

    expect(await discover('https://plain.example/')).toEqual({
      kind: 'not-found',
      url: 'https://plain.example/',
    })
  })

  it('honours robots.txt and does not fetch a disallowed page', async () => {
    site['https://private.example/robots.txt'] = () =>
      new Response('User-agent: *\nDisallow: /')

    expect(await discover('https://private.example/blog/')).toEqual({
      kind: 'blocked-by-robots',
      url: 'https://private.example/blog/',
    })
    expect(requested).toEqual(['https://private.example/robots.txt'])
  })

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ftp://example.com/feed',
    'not a url',
  ])('rejects %s without fetching anything', async url => {
    expect(await discover(url)).toMatchObject({ kind: 'invalid-url' })
    expect(requested).toEqual([])
  })
})

describe('POST /feeds', () => {
  it('stores the feed in a new folder and saves its entries through the poller', async () => {
    site['https://blog.example/feed.atom'] = () =>
      new Response(
        `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Example Blog</title>
<entry><id>a</id><title>a</title><updated>2027-01-01T00:00:00Z</updated></entry>
<entry><id>b</id><title>b</title><updated>2027-01-01T00:00:00Z</updated></entry>
</feed>`,
        { headers: { 'Content-Type': 'application/atom+xml' } },
      )

    const { status, body } = await subscribe('https://blog.example/feed.atom', {
      kind: 'new',
      name: 'Blogs',
    })

    expect(status).toBe(201)
    expect(body.kind).toBe('subscribed')
    const feed = sqlite
      .prepare(
        `SELECT f.title, f.last_fetch_status, f.next_fetch_at > ? AS scheduled, d.name AS folder,
          (SELECT count(*) FROM entries WHERE feed_id = f.id) AS entries
        FROM feeds f JOIN folders d ON d.id = f.folder_id WHERE f.url = ?`,
      )
      .get(NOW, 'https://blog.example/feed.atom')
    expect(feed).toEqual({
      title: 'Example Blog',
      last_fetch_status: 'ok',
      scheduled: 1,
      folder: 'Blogs',
      entries: 2,
    })
  })

  it('rejects a URL that is already subscribed and points at the existing feed', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'https://blog.example/feed.atom', 'Existing', 0)",
    )

    expect(await subscribe('https://blog.example/feed.atom')).toEqual({
      status: 409,
      body: { kind: 'duplicate', feed_id: 3, title: 'Existing' },
    })
    expect(count('SELECT count(*) AS n FROM feeds')).toBe(1)
  })

  it('does not store a URL that is not a feed', async () => {
    site['https://blog.example/'] = () => html('<title>Blog</title>')

    expect(
      await subscribe('https://blog.example/', { kind: 'new', name: 'X' }),
    ).toEqual({
      status: 422,
      body: { kind: 'not-found', url: 'https://blog.example/' },
    })
    expect(count('SELECT count(*) AS n FROM feeds')).toBe(0)
    expect(count('SELECT count(*) AS n FROM folders')).toBe(0)
  })
})

describe('DELETE /feeds/:id', () => {
  it('reports how many entries went away with the feed', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://f1.example/feed', 'F1', 0);
      INSERT INTO entries (id, feed_id, guid, title, created_at) VALUES
        (10, 1, 'g10', 't', 0), (11, 1, 'g11', 't', 0), (12, 1, 'g12', 't', 0);
    `)

    const res = await request('/feeds/1', send('DELETE'))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ removed_entries: 3 })
  })

  it("removes the feed's rows from every dependent table and keeps other feeds' rows", async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://f1.example/feed', 'F1', 0),
        (2, 'https://f2.example/feed', 'F2', 0);
      INSERT INTO feed_icons (feed_id, fetched_at, failed) VALUES (1, 0, 1), (2, 0, 1);
      INSERT INTO entries (id, feed_id, guid, title, content_html, created_at) VALUES
        (10, 1, 'g10', 'trigram title', '<p>body</p>', 0),
        (20, 2, 'g20', 'trigram title', '<p>body</p>', 0);
      INSERT INTO entry_states (entry_id, read_at, starred_at) VALUES (10, 1, 1), (20, 1, 1);
      INSERT INTO read_events (entry_id, kind, at) VALUES (10, 'open', 1), (20, 'open', 1);
      INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (10, 1, zeroblob(4)), (20, 1, zeroblob(4));
    `)

    await request('/feeds/1', send('DELETE'))

    expect(sqlite.prepare('SELECT id FROM feeds').all()).toEqual([{ id: 2 }])
    expect(sqlite.prepare('SELECT feed_id FROM feed_icons').all()).toEqual([
      { feed_id: 2 },
    ])
    expect(sqlite.prepare('SELECT id FROM entries').all()).toEqual([{ id: 20 }])
    expect(sqlite.prepare('SELECT entry_id FROM entry_states').all()).toEqual([
      { entry_id: 20 },
    ])
    expect(sqlite.prepare('SELECT entry_id FROM read_events').all()).toEqual([
      { entry_id: 20 },
    ])
    expect(
      sqlite.prepare('SELECT entry_id FROM entry_embeddings').all(),
    ).toEqual([{ entry_id: 20 }])
    expect(sqlite.prepare('SELECT rowid FROM entries_fts').all()).toEqual([
      { rowid: 20 },
    ])
  })
})

describe('PATCH /feeds/:id', () => {
  it('moves a feed into an existing folder', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'existing', id: 2 } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: 2 })
  })

  it('moves a feed into a new folder placed after the existing ones', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'new', name: 'Later' } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite
        .prepare(
          'SELECT d.name, d.position FROM feeds f JOIN folders d ON d.id = f.folder_id WHERE f.id = 5',
        )
        .get(),
    ).toEqual({ name: 'Later', position: 2 })
  })

  it('takes a feed out of its folder', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'none' } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: null })
  })

  it('answers 404 and leaves the feed where it was when the folder does not exist', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'existing', id: 99 } }),
    )

    expect(res.status).toBe(404)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: 1 })
  })
})

describe('PATCH /folders/:id', () => {
  it('renames a folder', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0)",
    )

    const res = await request(
      '/folders/1',
      send('PATCH', { name: 'Programming' }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT name FROM folders WHERE id = 1').get(),
    ).toEqual({ name: 'Programming' })
  })

  it('refuses a name another folder already uses and keeps the old name', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1)",
    )

    const res = await request('/folders/1', send('PATCH', { name: 'News' }))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'name-taken' })
    expect(
      sqlite.prepare('SELECT name FROM folders WHERE id = 1').get(),
    ).toEqual({ name: 'Tech' })
  })
})

describe('DELETE /folders/:id', () => {
  it('deletes an empty folder', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1)",
    )

    const res = await request('/folders/2', send('DELETE'))

    expect(res.status).toBe(204)
    expect(sqlite.prepare('SELECT id FROM folders').all()).toEqual([{ id: 1 }])
  })

  it('refuses to delete a folder that still holds a feed', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request('/folders/1', send('DELETE'))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'not-empty' })
    expect(sqlite.prepare('SELECT id FROM folders').all()).toEqual([{ id: 1 }])
  })
})
