import { EntryPage } from '@feed-reader/shared/entries'
import { FolderTree } from '@feed-reader/shared/subscriptions'
import { describe, expect, it } from 'vitest'
import { apiRoutes } from '../api.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'

function put(
  app: ReturnType<typeof apiRoutes>,
  env: { DB: D1Database },
  path: string,
  body: unknown,
) {
  return app.request(path, { method: 'PUT', body: JSON.stringify(body) }, env)
}

describe('記事へのいいね', () => {
  it('いいねすると記事を再度開いてもいいねが付いている', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES (2, 10, 'g2', 'two', 2000, 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })
    const env = { DB: d1(sqlite) }

    const liked = await put(app, env, '/entries/2/state', { liked: true })

    expect(await liked.json()).toEqual({
      read: false,
      starred: false,
      liked: true,
    })
    expect(
      await (await app.request('/entries/2', undefined, env)).json(),
    ).toMatchObject({ liked: true })
  })

  it('いいねを取り消すと記事からいいねが外れる', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES (2, 10, 'g2', 'two', 2000, 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })
    const env = { DB: d1(sqlite) }
    await put(app, env, '/entries/2/state', { liked: true })

    await put(app, env, '/entries/2/state', { liked: false })

    expect(
      await (await app.request('/entries/2', undefined, env)).json(),
    ).toMatchObject({ liked: false })
  })

  it('いいねと保存は互いに影響しない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES (2, 10, 'g2', 'two', 2000, 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })
    const env = { DB: d1(sqlite) }
    await put(app, env, '/entries/2/state', { starred: true })
    await put(app, env, '/entries/2/state', { liked: true })

    const res = await put(app, env, '/entries/2/state', { starred: false })

    expect(await res.json()).toEqual({
      read: false,
      starred: false,
      liked: true,
    })
  })

  it('いいねのビューには、保存しただけの記事を含めずいいねした記事だけが新しい順に並ぶ', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES
        (1, 10, 'g1', 'one', 1000, 0),
        (2, 10, 'g2', 'two', 2000, 0),
        (3, 10, 'g3', 'three', 3000, 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })
    const env = { DB: d1(sqlite) }
    await put(app, env, '/entries/1/state', { liked: true })
    await put(app, env, '/entries/3/state', { liked: true })
    await put(app, env, '/entries/2/state', { starred: true })

    const res = await app.request('/entries?view=liked', undefined, env)

    expect(EntryPage.parse(await res.json()).entries).toMatchObject([
      { id: 3 },
      { id: 1 },
    ])
  })

  it('サイドバーの件数にいいねした記事の数が表示される', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES
        (1, 10, 'g1', 'one', 1000, 0),
        (2, 10, 'g2', 'two', 2000, 0),
        (3, 10, 'g3', 'three', 3000, 0);
    `)
    const app = apiRoutes({ now: () => 10_000 })
    const env = { DB: d1(sqlite) }
    await put(app, env, '/entries/1/state', { liked: true })
    await put(app, env, '/entries/3/state', { liked: true })
    await put(app, env, '/entries/2/state', { starred: true })

    const res = await app.request('/tree', undefined, env)

    expect(FolderTree.parse(await res.json())).toMatchObject({
      starred: 1,
      liked: 2,
    })
  })

  it('いいねと取り消しを推薦用の履歴に時刻付きで記録し、状態が変わらない再送は記録しない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES (2, 10, 'g2', 'two', 2000, 0);
    `)
    let clock = 10_000
    const app = apiRoutes({ now: () => clock })
    const env = { DB: d1(sqlite) }

    await put(app, env, '/entries/2/state', { liked: true })
    clock = 20_000
    await put(app, env, '/entries/2/state', { liked: true })
    clock = 30_000
    await put(app, env, '/entries/2/state', { liked: false })
    await put(app, env, '/entries/2/state', { read: true })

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

  it('存在しない記事へのいいねは 404 を返し履歴も記録しない', async () => {
    const sqlite = migratedSqlite()
    const app = apiRoutes({ now: () => 10_000 })

    const res = await put(app, { DB: d1(sqlite) }, '/entries/99/state', {
      liked: true,
    })

    expect(res.status).toBe(404)
    expect(sqlite.prepare('SELECT * FROM read_events').all()).toEqual([])
  })
})
