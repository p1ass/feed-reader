import type { DatabaseSync } from 'node:sqlite'
import { EntryPage, FolderTree } from '@feed-reader/shared/reader'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { readerRoutes } from './reader.ts'

let sqlite: DatabaseSync
let clock: number
let app: ReturnType<typeof readerRoutes>

function request(path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite) })
}

function put(path: string, body: unknown) {
  return request(path, { method: 'PUT', body: JSON.stringify(body) })
}

beforeEach(() => {
  sqlite = migratedSqlite()
  sqlite.exec(`
    INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
    INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES
      (1, 10, 'g1', 'one', 1000, 0),
      (2, 10, 'g2', 'two', 2000, 0),
      (3, 10, 'g3', 'three', 3000, 0);
  `)
  clock = 10_000
  app = readerRoutes(() => clock)
})

describe('記事へのいいね', () => {
  it('いいねすると記事を開き直しても付いたままで、取り消すと外れる', async () => {
    const liked = await put('/entries/2/state', { liked: true })
    expect(await liked.json()).toEqual({
      read: false,
      starred: false,
      liked: true,
    })
    expect(await (await request('/entries/2')).json()).toMatchObject({
      liked: true,
    })

    await put('/entries/2/state', { liked: false })

    expect(await (await request('/entries/2')).json()).toMatchObject({
      liked: false,
    })
  })

  it('いいねと保存は互いに影響しない', async () => {
    await put('/entries/2/state', { starred: true })
    await put('/entries/2/state', { liked: true })

    const res = await put('/entries/2/state', { starred: false })

    expect(await res.json()).toEqual({
      read: false,
      starred: false,
      liked: true,
    })
  })

  it('いいねのビューには、保存しただけの記事を含めずいいねした記事だけが並ぶ', async () => {
    await put('/entries/1/state', { liked: true })
    await put('/entries/3/state', { liked: true })
    await put('/entries/2/state', { starred: true })

    const res = await request('/entries?view=liked')

    const { entries } = EntryPage.parse(await res.json())
    expect(entries.map(e => e.id)).toEqual([3, 1])
  })

  it('サイドバーの件数にいいねした記事の数が出る', async () => {
    await put('/entries/1/state', { liked: true })
    await put('/entries/3/state', { liked: true })
    await put('/entries/2/state', { starred: true })

    const tree = FolderTree.parse(await (await request('/tree')).json())

    expect({ starred: tree.starred, liked: tree.liked }).toEqual({
      starred: 1,
      liked: 2,
    })
  })

  it('いいねと取り消しを推薦用の履歴に時刻付きで残し、状態が変わらない送り直しは残さない', async () => {
    await put('/entries/2/state', { liked: true })
    clock = 20_000
    await put('/entries/2/state', { liked: true })
    clock = 30_000
    await put('/entries/2/state', { liked: false })
    await put('/entries/2/state', { read: true })

    expect(
      sqlite
        .prepare(
          'SELECT entry_id, kind, value, at FROM read_events ORDER BY id',
        )
        .all(),
    ).toEqual([
      { entry_id: 2, kind: 'like', value: 1, at: 10_000 },
      { entry_id: 2, kind: 'like', value: 0, at: 30_000 },
    ])
  })

  it('存在しない記事へのいいねは 404 を返し履歴も残さない', async () => {
    const res = await put('/entries/99/state', { liked: true })

    expect(res.status).toBe(404)
    expect(sqlite.prepare('SELECT * FROM read_events').all()).toEqual([])
  })
})
