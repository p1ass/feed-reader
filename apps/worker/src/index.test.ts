import { describe, expect, it } from 'vitest'
import worker from './index.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

describe('Worker の認証の境界', () => {
  it('トークンのない加工の再試行は 401 で拒否し、失敗した記事を戻さない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, enrich_state, enrich_attempts, created_at) VALUES (1, 1, 'g1', 'failed', 5, 0);
    `)

    const res = await worker.fetch(
      new Request('https://reader.example/api/status/enrich/retry', {
        method: 'POST',
      }),
      {
        DB: d1(sqlite),
        USER_AGENT: 'test/1.0',
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
      {} as ExecutionContext,
    )

    expect(res.status).toBe(401)
    expect(
      sqlite.prepare('SELECT enrich_state, enrich_attempts FROM entries').get(),
    ).toEqual({ enrich_state: 'failed', enrich_attempts: 5 })
  })

  it('ヘルスチェックは Access のトークンがなくても巡回の状態を返す', async () => {
    const res = await worker.fetch(
      new Request('https://reader.example/api/health'),
      {
        DB: d1(migratedSqlite()),
        USER_AGENT: 'test/1.0',
        ACCESS_TEAM_DOMAIN: 'https://example.cloudflareaccess.com',
        ACCESS_AUD: 'aud-123',
      },
      {} as ExecutionContext,
    )

    expect(res.status).toBe(503)
  })
})
