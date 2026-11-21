import type { DatabaseSync } from 'node:sqlite'
import { EntryPage } from '@feed-reader/shared/entries'
import { EntryState } from '@feed-reader/shared/entry-states'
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

describe('PUT /entries/:id/state で既読と保存を切り替える', () => {
  it('既読と保存は互いに影響せず個別に切り替わる', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const starred = await json(
      app,
      '/entries/1/state',
      send('PUT', { starred: true }),
    )
    const read = await json(
      app,
      '/entries/1/state',
      send('PUT', { read: true }),
    )

    expect(EntryState.parse(starred)).toEqual({
      read: false,
      starred: true,
      liked: false,
    })
    expect(EntryState.parse(read)).toEqual({
      read: true,
      starred: true,
      liked: false,
    })
  })

  it('保存を解除するまで保存済みのビューに記事が表示される', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 2000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    await json(app, '/entries/1/state', send('PUT', { starred: true }))
    const whileStarred = await page(app, 'view=starred')
    await json(app, '/entries/1/state', send('PUT', { starred: false }))
    const afterUnstar = await page(app, 'view=starred')

    expect(whileStarred.entries).toMatchObject([{ id: 1, starred: true }])
    expect(afterUnstar.entries).toEqual([])
  })

  it('二度既読にしても最初に読んだ時刻を保持する', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    let clock = 10_000
    const app = apiRoutes({ now: () => clock })

    await json(app, '/entries/1/state', send('PUT', { read: true }))
    clock = 20_000
    await json(app, '/entries/1/state', send('PUT', { read: true }))

    expect(sqlite.prepare('SELECT read_at FROM entry_states').all()).toEqual([
      { read_at: 10_000 },
    ])
  })

  it('存在しない記事には 404 を返す', async () => {
    const app = apiRoutes({ now: () => 10_000 })

    const res = await request(
      app,
      '/entries/99/state',
      send('PUT', { read: true }),
    )

    expect(res.status).toBe(404)
  })
})

describe('POST /mark-read でビューの記事を一括で既読にする', () => {
  it('一覧を読み込んだ時点より前に届いたビュー内の記事だけを既読にする', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES
        (10, 1, 'https://a.example/feed', 'A', 0),
        (11, NULL, 'https://b.example/feed', 'B', 0);
    `)
    addEntry(1, 10, 100, 500)
    addEntry(2, 10, 200, 5000)
    addEntry(3, 11, 300, 500)
    const app = apiRoutes({ now: () => 10_000 })

    const res = await json(
      app,
      '/mark-read',
      send('POST', { view: 'folder/1', older_than: 1000 }),
    )
    const { entries } = await page(app, 'view=all&unread=1')

    expect(res).toEqual({ marked: 1 })
    expect(entries).toMatchObject([{ id: 3 }, { id: 2 }])
  })

  it('同じビューをもう一度既読にすると 0 件と返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    await json(
      app,
      '/mark-read',
      send('POST', { view: 'all', older_than: 10_000 }),
    )
    const second = await json(
      app,
      '/mark-read',
      send('POST', { view: 'all', older_than: 10_000 }),
    )

    expect(second).toEqual({ marked: 0 })
  })
})

describe('POST /entries/read で指定した記事を既読にする', () => {
  it('指定した記事を既読にし、既読だった記事は読んだ時刻を保持して件数に数えない', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 2000, 0)
    addEntry(3, 10, 3000, 0)
    let clock = 10_000
    const app = apiRoutes({ now: () => clock })
    await json(
      app,
      '/entries/2/state',
      send('PUT', { read: true, starred: true }),
    )
    clock = 20_000

    const res = await json(
      app,
      '/entries/read',
      send('POST', { ids: [1, 2, 3, 99] }),
    )

    expect(res).toEqual({ marked: 2 })
    expect(
      sqlite
        .prepare(
          'SELECT entry_id, read_at, starred_at FROM entry_states ORDER BY entry_id',
        )
        .all(),
    ).toEqual([
      { entry_id: 1, read_at: 20_000, starred_at: null },
      { entry_id: 2, read_at: 10_000, starred_at: 10_000 },
      { entry_id: 3, read_at: 20_000, starred_at: null },
    ])
  })

  it('同じ記事をもう一度既読にすると 0 件と返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    addEntry(3, 10, 3000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    await json(app, '/entries/read', send('POST', { ids: [1, 3] }))
    const second = await json(
      app,
      '/entries/read',
      send('POST', { ids: [1, 3] }),
    )

    expect(second).toEqual({ marked: 0 })
  })
})

describe('POST /events で読書イベントを記録する', () => {
  it('開いた・滞在した・クリックしたイベントをサーバーの時刻で記録する', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 1000, 0)
    const app = apiRoutes({ now: () => 10_000 })

    const res = await request(
      app,
      '/events',
      send('POST', [
        { kind: 'open', entry_id: 1 },
        { kind: 'dwell_ms', entry_id: 1, value: 4200 },
        { kind: 'click', entry_id: 1 },
      ]),
    )

    expect(res.status).toBe(204)
    expect(
      sqlite
        .prepare(
          'SELECT entry_id, kind, value, at FROM read_events ORDER BY id',
        )
        .all(),
    ).toEqual([
      { entry_id: 1, kind: 'open', value: null, at: 10_000 },
      { entry_id: 1, kind: 'dwell_ms', value: 4200, at: 10_000 },
      { entry_id: 1, kind: 'click', value: null, at: 10_000 },
    ])
  })
})
