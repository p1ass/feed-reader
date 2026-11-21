import type { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { statusRoutes } from './status.ts'

const NOW = 1_800_000_000_000

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
})

function request(path: string, init?: RequestInit) {
  return statusRoutes(() => NOW).request(path, init, { DB: d1(sqlite) })
}

describe('死活監視 GET /health', () => {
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
