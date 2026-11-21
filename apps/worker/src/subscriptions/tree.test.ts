import type { DatabaseSync } from 'node:sqlite'
import { FolderTree } from '@feed-reader/shared/subscriptions'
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

describe('GET /tree でフォルダとフィードの一覧を返す', () => {
  it('フィードをフォルダごとにまとめ、未読数を添える', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES
        (10, 1, 'https://a.example/feed', 'A', 0),
        (11, 1, 'https://b.example/feed', 'B', 0),
        (12, 2, 'https://c.example/feed', 'C', 0),
        (13, NULL, 'https://d.example/feed', 'D', 0);
    `)
    addEntry(1, 10, 1000, 0)
    addEntry(2, 10, 3000, 0)
    addEntry(3, 11, 2000, 0)
    addEntry(4, 12, 2500, 0)
    addEntry(5, 13, 3000, 0)
    const app = apiRoutes({ now: () => 10_000 })
    await json(
      app,
      '/entries/2/state',
      send('PUT', { read: true, starred: true }),
    )

    const tree = FolderTree.parse(await json(app, '/tree'))

    expect(tree).toMatchObject({
      unread: 4,
      starred: 1,
      folders: [
        {
          name: 'Tech',
          unread: 2,
          feeds: [
            { title: 'A', unread: 1 },
            { title: 'B', unread: 1 },
          ],
        },
        { name: 'News', unread: 1, feeds: [{ title: 'C', unread: 1 }] },
      ],
      unfiled: [{ title: 'D', unread: 1 }],
    })
  })

  it('取得に 3 回続けて失敗したフィードを不調として、理由と最後に取得できた時刻を添える', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, last_success_at, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 'http-error', 3, 'HTTP 410', 5000, 0);
    `)

    const tree = FolderTree.parse(
      await json(apiRoutes({ now: () => 10_000 }), '/tree'),
    )

    expect(tree.unfiled).toMatchObject([
      {
        title: 'A',
        health: {
          kind: 'failing',
          status: 'http-error',
          errorCount: 3,
          lastError: 'HTTP 410',
          lastSuccessAt: 5000,
        },
      },
    ])
  })

  it('2 回までの失敗は一時的なものとして不調にしない', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 'network-error', 2, 'timeout', 0);
    `)

    const tree = FolderTree.parse(
      await json(apiRoutes({ now: () => 10_000 }), '/tree'),
    )

    expect(tree.unfiled).toMatchObject([{ title: 'A', health: { kind: 'ok' } }])
  })

  it('robots.txt で禁止されたフィードは 1 回目の失敗から不調にする', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 'robots-disallowed', 1, 'robots.txt disallows the feed URL', 0);
    `)

    const tree = FolderTree.parse(
      await json(apiRoutes({ now: () => 10_000 }), '/tree'),
    )

    expect(tree.unfiled).toMatchObject([
      { title: 'A', health: { kind: 'failing', status: 'robots-disallowed' } },
    ])
  })
})
