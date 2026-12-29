import { describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { DueFeed } from './d1.ts'
import { saveOutcome } from './service.ts'

describe('取得結果の保存 saveOutcome', () => {
  it('変更なしの応答も取得の成功として最後に取得できた時刻を更新する', async () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, last_success_at, created_at) VALUES (1, 'https://a.example/feed', 'A', 1000, 0)",
    )

    await saveOutcome(
      d1(db),
      DueFeed.parse({
        id: 1,
        url: 'https://a.example/feed',
        source: 'feed',
        etag: '"v1"',
        last_modified: null,
        interval_sec: 3600,
        error_count: 0,
      }),
      {
        kind: 'not-modified',
        etag: '"v1"',
        lastModified: null,
        movedTo: null,
      },
      9000,
    )

    expect(
      db.prepare('SELECT last_success_at FROM feeds WHERE id = 1').get(),
    ).toEqual({ last_success_at: 9000 })
  })

  it('取得に失敗しても最後に取得できた時刻は変えない', async () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, last_success_at, created_at) VALUES (1, 'https://a.example/feed', 'A', 1000, 0)",
    )

    await saveOutcome(
      d1(db),
      DueFeed.parse({
        id: 1,
        url: 'https://a.example/feed',
        source: 'feed',
        etag: null,
        last_modified: null,
        interval_sec: 3600,
        error_count: 0,
      }),
      { kind: 'network-error', message: 'timeout' },
      9000,
    )

    expect(
      db.prepare('SELECT last_success_at FROM feeds WHERE id = 1').get(),
    ).toEqual({ last_success_at: 1000 })
  })
})
