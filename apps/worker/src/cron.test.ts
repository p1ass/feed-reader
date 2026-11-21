import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runCron } from './cron.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cron の実行 runCron', () => {
  it('巡回が例外で止まっても抜粋の導出は実行し、巡回のエラーを記録する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, next_fetch_at, created_at) VALUES (1, 'https://a.example/feed', 'A', 0, 0);
      INSERT INTO entries (id, feed_id, guid, content_html, preview_version, created_at) VALUES (1, 1, 'g1', '<p>本文の冒頭</p>', 0, 0);
    `)

    await runCron(
      d1(sqlite),
      {
        userAgent: 'test/1.0',
        productToken: 'test',
        robots: async () => {
          throw new Error('robots cache broken')
        },
      },
      () => 5000,
    )

    expect(
      sqlite.prepare('SELECT excerpt FROM entries WHERE id = 1').get(),
    ).toEqual({ excerpt: '本文の冒頭' })
    expect(
      sqlite.prepare('SELECT key, value FROM app_state ORDER BY key').all(),
    ).toEqual([
      { key: 'last_cron_at', value: 5000 },
      { key: 'last_cron_error', value: 'poll: robots cache broken' },
    ])
  })

  it('すべての段階が成功すると完了時刻を記録し、前回のエラーを消す', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(
      "INSERT INTO app_state (key, value) VALUES ('last_cron_at', 1000), ('last_cron_error', 'poll: robots cache broken')",
    )

    await runCron(
      d1(sqlite),
      { userAgent: 'test/1.0', productToken: 'test', robots: async () => [] },
      () => 5000,
    )

    expect(
      sqlite.prepare('SELECT key, value FROM app_state ORDER BY key').all(),
    ).toEqual([
      { key: 'last_cron_at', value: 5000 },
      { key: 'last_cron_error', value: null },
    ])
  })
})
