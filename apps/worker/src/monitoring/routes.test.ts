import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { monitoringRoutes } from './routes.ts'

const NOW = 1_800_000_000_000

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
})

function request(path: string, init?: RequestInit) {
  return monitoringRoutes(() => NOW).request(path, init, { DB: d1(sqlite) })
}

describe('ヘルスチェック GET /health', () => {
  it('20 分以内に巡回がエラーなく完了していれば 200 を返す', async () => {
    sqlite.exec(
      "INSERT INTO app_state (key, value) VALUES ('last_cron_at', 1799998860000), ('last_cron_error', NULL)",
    )

    const res = await request('/health')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      lastCronAt: 1_799_998_860_000,
    })
  })

  it('最後の巡回から 20 分を超えると 503 を返す', async () => {
    sqlite.exec(
      "INSERT INTO app_state (key, value) VALUES ('last_cron_at', 1799998740000), ('last_cron_error', NULL)",
    )

    const res = await request('/health')

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({
      ok: false,
      lastCronAt: 1_799_998_740_000,
    })
  })

  it('最後の巡回でエラーが記録されていれば 503 を返す', async () => {
    sqlite.exec(
      "INSERT INTO app_state (key, value) VALUES ('last_cron_at', 1799999940000), ('last_cron_error', 'poll: D1_ERROR')",
    )

    const res = await request('/health')

    expect(res.status).toBe(503)
  })

  it('巡回がまだ一度も記録されていなければ 503 を返す', async () => {
    const res = await request('/health')

    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false, lastCronAt: null })
  })
})

describe('稼働状況 GET /status', () => {
  it('最後の巡回の記録と、加工待ちと加工に失敗した記事の件数を返す', async () => {
    sqlite.exec(`
      INSERT INTO app_state (key, value) VALUES ('last_cron_at', 1799999940000), ('last_cron_error', 'preview backfill: D1_ERROR');
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, enrich_state, created_at) VALUES
        (1, 1, 'g1', 'pending', 0),
        (2, 1, 'g2', 'failed', 0),
        (3, 1, 'g3', 'failed', 0),
        (4, 1, 'g4', 'done', 0);
    `)

    const res = await request('/status')

    expect(await res.json()).toEqual({
      lastCronAt: 1_799_999_940_000,
      lastCronError: 'preview backfill: D1_ERROR',
      enrich: { pending: 1, failed: 2 },
    })
  })
})

describe('加工に失敗した記事の再試行 POST /status/enrich/retry', () => {
  it('失敗した記事だけを試行回数 0 の加工待ちに戻す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, enrich_state, enrich_attempts, enriched_at, created_at) VALUES
        (1, 1, 'g1', 'failed', 5, NULL, 0),
        (2, 1, 'g2', 'done', 2, 500, 0);
    `)

    const res = await request('/status/enrich/retry', { method: 'POST' })

    expect(await res.json()).toEqual({ retried: 1 })
    expect(
      sqlite
        .prepare(
          'SELECT id, enrich_state, enrich_attempts FROM entries ORDER BY id',
        )
        .all(),
    ).toEqual([
      { id: 1, enrich_state: 'pending', enrich_attempts: 0 },
      { id: 2, enrich_state: 'done', enrich_attempts: 2 },
    ])
  })
})
