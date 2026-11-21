import type { DatabaseSync } from 'node:sqlite'
import { Discovery, SubscribeResult } from '@feed-reader/shared/subscriptions'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCrawler } from '../fetch-feed.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { readerRoutes } from './reader.ts'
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

describe('URL からのフィード検索 POST /subscriptions/discover', () => {
  it('ページの相対 alternate リンクをページの URL 基準で解決し、取得できたフィードとして返す', async () => {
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

  it('alternate フィードが複数あるときはすべてを候補として返し、購読済みのものにはフィード ID を付ける', async () => {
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

  it('ページがフィードを宣言していないときは一般的なフィードのパスを試して見つかったものを返す', async () => {
    site['https://blog.example/about'] = () => html('<title>About</title>')
    site['https://blog.example/index.xml'] = () => atom('Hugo Blog')

    expect(await discover('https://blog.example/about')).toMatchObject({
      kind: 'feed',
      feed: { url: 'https://blog.example/index.xml', title: 'Hugo Blog' },
    })
  })

  it('ページも一般的なパスもフィードでないときは見つからなかったと返す', async () => {
    site['https://plain.example/'] = () => html('<title>Plain</title>')

    expect(await discover('https://plain.example/')).toEqual({
      kind: 'not-found',
      url: 'https://plain.example/',
    })
  })

  it('robots.txt で禁止されたページは取得せず、ブロックされたと返す', async () => {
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
  ])('%s は何も取得せずに不正な URL として拒否する', async url => {
    expect(await discover(url)).toMatchObject({ kind: 'invalid-url' })
    expect(requested).toEqual([])
  })
})

describe('フィードの購読 POST /feeds', () => {
  it('新しいフォルダを作成してフィードを保存し、取得した記事も保存する', async () => {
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

  it('購読済みの URL は 409 で拒否し、既存のフィードを返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'https://blog.example/feed.atom', 'Existing', 0)",
    )

    expect(await subscribe('https://blog.example/feed.atom')).toEqual({
      status: 409,
      body: { kind: 'duplicate', feed_id: 3, title: 'Existing' },
    })
    expect(count('SELECT count(*) AS n FROM feeds')).toBe(1)
  })

  it('フィードでない URL ではフィードもフォルダも保存しない', async () => {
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

describe('購読の解除 DELETE /feeds/:id', () => {
  it('フィードと一緒に削除された記事の件数を返す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://f1.example/feed', 'F1', 0);
      INSERT INTO entries (id, feed_id, guid, title, created_at) VALUES
        (10, 1, 'g10', 't', 0), (11, 1, 'g11', 't', 0), (12, 1, 'g12', 't', 0);
    `)

    const res = await request('/feeds/1', send('DELETE'))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ removed_entries: 3 })
  })

  it('解除したフィードの行を関連するすべてのテーブルから削除し、ほかのフィードの行は残す', async () => {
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

describe('フィードのフォルダ移動 PATCH /feeds/:id', () => {
  it('既存のフォルダを指定するとフィードをそのフォルダに移動する', async () => {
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

  it('新しいフォルダ名を指定すると既存のフォルダの後ろにフォルダを作成してフィードを移動する', async () => {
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

  it('フォルダなしを指定するとフィードをフォルダから外す', async () => {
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

  it('存在しないフォルダを指定すると 404 を返し、フィードは元のフォルダに残す', async () => {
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

describe('フォルダの改名 PATCH /folders/:id', () => {
  it('フォルダ名を変更する', async () => {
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

  it('ほかのフォルダが使っている名前には 409 を返し、元の名前を残す', async () => {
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

describe('フォルダの削除 DELETE /folders/:id', () => {
  it('空のフォルダを削除する', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1)",
    )

    const res = await request('/folders/2', send('DELETE'))

    expect(res.status).toBe(204)
    expect(sqlite.prepare('SELECT id FROM folders').all()).toEqual([{ id: 1 }])
  })

  it('フィードが入っているフォルダは削除せず 409 を返す', async () => {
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

describe('フォルダの並び替え PUT /folders/order', () => {
  async function treeFolderNames() {
    const res = await readerRoutes().request('/tree', undefined, {
      DB: d1(sqlite),
    })
    const tree = (await res.json()) as { folders: { name: string }[] }
    return tree.folders.map(folder => folder.name)
  }

  it('指定した順序を保存し、ツリーのフォルダがその順序で返る', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1), (3, 'Blog', 2);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [3, 1, 2] }))

    expect(res.status).toBe(204)
    expect(await treeFolderNames()).toEqual(['Blog', 'Tech', 'News'])
  })

  it('同じ順序を 2 回送っても結果は変わらない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    await request('/folders/order', send('PUT', { ids: [2, 1] }))
    const res = await request('/folders/order', send('PUT', { ids: [2, 1] }))

    expect(res.status).toBe(204)
    expect(await treeFolderNames()).toEqual(['News', 'Tech'])
  })

  it('既存のフォルダが欠けた一覧は拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1), (3, 'Blog', 2);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [3, 1] }))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'folders-changed' })
    expect(await treeFolderNames()).toEqual(['Tech', 'News', 'Blog'])
  })

  it('存在しないフォルダを含む一覧は件数が合っていても拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [2, 99] }))

    expect(res.status).toBe(409)
    expect(await treeFolderNames()).toEqual(['Tech', 'News'])
  })

  it('全フォルダを含んでいても重複のある一覧は拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [2, 1, 1] }))

    expect(res.status).toBe(409)
    expect(await treeFolderNames()).toEqual(['Tech', 'News'])
  })

  it('並び替えた後に作成したフォルダは末尾に並ぶ', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)
    await request('/folders/order', send('PUT', { ids: [2, 1] }))

    await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'new', name: 'Later' } }),
    )

    expect(await treeFolderNames()).toEqual(['News', 'Tech', 'Later'])
  })
})
