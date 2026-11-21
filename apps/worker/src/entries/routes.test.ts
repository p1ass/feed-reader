import type { DatabaseSync } from 'node:sqlite'
import { EntryDetail, EntryPage } from '@feed-reader/shared/entries'
import { beforeEach, describe, expect, it } from 'vitest'
import { apiRoutes } from '../api.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'

type App = ReturnType<typeof apiRoutes>

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
})

function request(app: App, path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite) })
}

async function json(app: App, path: string, init?: RequestInit) {
  const res = await request(app, path, init)
  expect(res.status).toBe(200)
  return res.json()
}

async function page(app: App, query: string) {
  return EntryPage.parse(await json(app, `/entries?${query}`))
}

const send = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
})

function addEntry(
  id: number,
  feedId: number,
  publishedAt: number | null,
  createdAt: number,
) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, published_at, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(id, feedId, `g${id}`, publishedAt, createdAt)
}

describe('GET /entries で記事一覧を返す', () => {
  it('要約のない記事は本文から導出した抜粋を表示する', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, excerpt, created_at) VALUES (1, 10, 'g1', '本文の冒頭', 0);
    `)

    const result = await page(apiRoutes({ now: () => 10_000 }), 'view=all')

    expect(result.entries[0]?.excerpt).toBe('本文の冒頭')
  })

  it('公開日時の新しい順に並べ、公開日時のない記事は到着時刻で並べる', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 3000, 0)
    addEntry(3, 10, null, 2000)
    const app = apiRoutes({ now: () => 10_000 })

    const { entries } = await page(app, 'view=all')

    expect(entries).toMatchObject([
      { id: 2, sort_at: 3000 },
      { id: 3, feed_title: 'A', sort_at: 2000, read: false, starred: false },
      { id: 1, sort_at: 1000 },
    ])
  })

  it('新しい順のカーソルで次のページを取得すると、同じ時刻の記事も重複や欠落なく返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 3000, 0)
    addEntry(3, 10, 3000, 0)
    addEntry(4, 10, 4000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const first = await page(app, 'view=all&limit=2')
    const second = await page(app, `view=all&limit=2&cursor=${first.next}`)

    expect(first.entries).toMatchObject([{ id: 4 }, { id: 3 }])
    expect(second.entries).toMatchObject([{ id: 2 }, { id: 1 }])
    expect(second.next).toBeNull()
  })

  it('古い順のカーソルで次のページを取得すると、同じ時刻の記事も重複や欠落なく返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 3000, 0)
    addEntry(3, 10, 3000, 0)
    addEntry(4, 10, 4000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const first = await page(app, 'view=all&sort=oldest&limit=2')
    const second = await page(
      app,
      `view=all&sort=oldest&limit=2&cursor=${first.next}`,
    )

    expect(first.entries).toMatchObject([{ id: 1 }, { id: 2 }])
    expect(second.entries).toMatchObject([{ id: 3 }, { id: 4 }])
    expect(second.next).toBeNull()
  })

  it('もう一方の並び順で発行されたカーソルは 400 で拒否する', async () => {
    const app = apiRoutes({ now: () => 10_000 })

    const oldestWithNewestCursor = await request(
      app,
      '/entries?view=all&sort=oldest&cursor=n3000.3',
    )
    const newestWithOldestCursor = await request(
      app,
      '/entries?view=all&cursor=o3000.3',
    )

    expect(oldestWithNewestCursor.status).toBe(400)
    expect(newestWithOldestCursor.status).toBe(400)
  })

  it('フォルダを指定するとそのフォルダのフィードの記事だけを返す', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES
        (10, 1, 'https://a.example/feed', 'A', 0),
        (11, 1, 'https://b.example/feed', 'B', 0),
        (12, 2, 'https://c.example/feed', 'C', 0);
    `)
    addEntry(1, 10, 1000, 0)
    addEntry(2, 11, 2000, 0)
    addEntry(3, 12, 3000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const { entries } = await page(app, 'view=folder/1')

    expect(entries).toMatchObject([{ id: 2 }, { id: 1 }])
  })

  it('フィードを指定するとそのフィードの記事だけを返す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 0),
        (11, 'https://b.example/feed', 'B', 0);
    `)
    addEntry(1, 10, 1000, 0)
    addEntry(2, 11, 2000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const { entries } = await page(app, 'view=feed/10')

    expect(entries).toMatchObject([{ id: 1 }])
  })

  it('未読だけを指定すると既読の記事を除く', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 2000, 0)
    const app = apiRoutes({ now: () => 10_000 })
    await json(app, '/entries/2/state', send('PUT', { read: true }))

    const { entries } = await page(app, 'view=all&unread=1')

    expect(entries).toMatchObject([{ id: 1 }])
  })

  it('未知のビューを指定すると 400 で拒否する', async () => {
    const app = apiRoutes({ now: () => 10_000 })

    const res = await request(app, '/entries?view=tag/1')

    expect(res.status).toBe(400)
  })
})

describe('GET /entries/:id で記事の詳細を返す', () => {
  it('原文と翻訳のタイトルと本文を返す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, title_ja, content_html, content_ja_html, created_at)
        VALUES (1, 10, 'g1', 'Go 1.30', 'Go 1.30 の紹介', '<p>body</p>', '<p>本文</p>', 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })

    const detail = EntryDetail.parse(await json(app, '/entries/1'))

    expect(detail).toMatchObject({
      title: 'Go 1.30',
      title_ja: 'Go 1.30 の紹介',
      content_html: '<p>body</p>',
      content_ja_html: '<p>本文</p>',
      fulltext_html: null,
      read: false,
    })
  })

  it('詳細を開いただけでは既読にならない', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    await json(app, '/entries/1')
    const { entries } = await page(app, 'view=all&unread=1')

    expect(entries).toMatchObject([{ id: 1 }])
  })
})

describe('GET /entries/new-count で一覧を読み込んだあとに届いた記事を数える', () => {
  it('since より後に届いた記事だけを数え、公開日時では判定しない', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 9000, 1000)
    addEntry(2, 10, 100, 2000)
    addEntry(3, 10, 200, 3000)
    addEntry(4, 10, 300, 4000)

    const result = await json(
      apiRoutes({ now: () => 10_000 }),
      '/entries/new-count?view=all&since=2000',
    )

    expect(result).toEqual({ count: 2 })
  })

  it('ビューの範囲外のフィードに届いた記事は数えない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES
        (10, 1, 'https://a.example/feed', 'A', 0),
        (11, NULL, 'https://b.example/feed', 'B', 0);
    `)
    addEntry(1, 10, null, 3000)
    addEntry(2, 11, null, 3000)
    addEntry(3, 11, null, 3000)

    const result = await json(
      apiRoutes({ now: () => 10_000 }),
      '/entries/new-count?view=folder/1&since=2000',
    )

    expect(result).toEqual({ count: 1 })
  })

  it('未読のみでは、届いたあとに既読にした記事を数えない', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, created_at) VALUES (1, 10, 'g1', 3000), (2, 10, 'g2', 3000);
      INSERT INTO entry_states (entry_id, read_at) VALUES (1, 4000);
    `)
    const app = apiRoutes({ now: () => 10_000 })

    const unreadOnly = await json(
      app,
      '/entries/new-count?view=all&unread=1&since=2000',
    )
    const all = await json(app, '/entries/new-count?view=all&since=2000')

    expect(unreadOnly).toEqual({ count: 1 })
    expect(all).toEqual({ count: 2 })
  })
})
