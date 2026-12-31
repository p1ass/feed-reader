import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { enrichRoutes } from './enrich/routes.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

function migration(file: string) {
  return readFileSync(join(import.meta.dirname, '../migrations', file), 'utf8')
}

describe('migration 0007 の要約の導入', () => {
  it('公開から 7 日以内の加工済みの記事だけを再びリースできるようにし、断念した記事と古い記事は戻さない', async () => {
    const sqlite = new DatabaseSync(':memory:')
    sqlite.exec(migration('0001_init.sql'))
    sqlite.exec(migration('0002_enrich.sql'))
    sqlite.exec(migration('0003_feed_icons.sql'))
    sqlite.exec(migration('0004_liked.sql'))
    sqlite.exec(migration('0005_entry_preview.sql'))
    sqlite.exec(migration('0006_canonical_url.sql'))
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, published_at, created_at, enrich_state, enrich_attempts, enriched_at) VALUES
        (1, 1, 'recent', (unixepoch() - 6 * 86400) * 1000, 0, 'done', 2, 500),
        (2, 1, 'old', (unixepoch() - 8 * 86400) * 1000, 0, 'done', 2, 500),
        (3, 1, 'gave-up', (unixepoch() - 6 * 86400) * 1000, 0, 'failed', 5, NULL);
    `)

    sqlite.exec(migration('0007_entry_summary.sql'))

    sqlite.exec(migration('0010_feed_source.sql'))
    const res = await enrichRoutes().request(
      '/lease',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer secret-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ limit: 10 }),
      },
      { DB: d1(sqlite), ENRICH_TOKEN: 'secret-token' },
    )
    expect(await res.json()).toMatchObject({ entries: [{ id: 1 }] })
    expect(
      sqlite
        .prepare(
          'SELECT enrich_state, enrich_attempts, enriched_at FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({ enrich_state: 'done', enrich_attempts: 2, enriched_at: 500 })
  })
})

describe('migration 0008 のフィードの取得状況の記録', () => {
  it('最後の取得が成功か変更なしだったフィードだけ、その時刻を最後に取得できた時刻とする', () => {
    const sqlite = new DatabaseSync(':memory:')
    sqlite.exec(migration('0001_init.sql'))
    sqlite.exec(migration('0002_enrich.sql'))
    sqlite.exec(migration('0003_feed_icons.sql'))
    sqlite.exec(migration('0004_liked.sql'))
    sqlite.exec(migration('0005_entry_preview.sql'))
    sqlite.exec(migration('0006_canonical_url.sql'))
    sqlite.exec(migration('0007_entry_summary.sql'))
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, last_fetch_status, last_fetched_at, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 'ok', 100, 0),
        (2, 'https://b.example/feed', 'B', 'not-modified', 200, 0),
        (3, 'https://c.example/feed', 'C', 'http-error', 300, 0),
        (4, 'https://d.example/feed', 'D', NULL, NULL, 0);
    `)

    sqlite.exec(migration('0008_feed_health.sql'))

    expect(
      sqlite.prepare('SELECT id, last_success_at FROM feeds ORDER BY id').all(),
    ).toEqual([
      { id: 1, last_success_at: 100 },
      { id: 2, last_success_at: 200 },
      { id: 3, last_success_at: null },
      { id: 4, last_success_at: null },
    ])
  })
})

describe('migration 0009 の robots.txt による失敗の記録の消去', () => {
  it('robots.txt で拒否されたフィードだけ、失敗の記録を消して未取得の状態に戻す', () => {
    const sqlite = new DatabaseSync(':memory:')
    sqlite.exec(migration('0001_init.sql'))
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, last_fetch_status, error_count, last_error, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 'robots-disallowed', 4, 'robots.txt disallows the feed URL', 0),
        (2, 'https://b.example/feed', 'B', 'http-error', 3, 'HTTP 410', 0);
    `)

    sqlite.exec(migration('0009_drop_robots_status.sql'))

    expect(
      sqlite
        .prepare(
          'SELECT id, last_fetch_status, error_count, last_error FROM feeds ORDER BY id',
        )
        .all(),
    ).toEqual([
      { id: 1, last_fetch_status: null, error_count: 0, last_error: null },
      {
        id: 2,
        last_fetch_status: 'http-error',
        error_count: 3,
        last_error: 'HTTP 410',
      },
    ])
  })
})

describe('migration 0012 の公開日の再抽出', () => {
  it('ページから登録したフィードの、公開日のない加工済みの記事だけを未処理に戻す', () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, source, title, created_at) VALUES
        (1, 'https://a.example/library', 'page', 'Library', 0),
        (2, 'https://b.example/feed', 'feed', 'Blog', 0);
      INSERT INTO entries (id, feed_id, guid, published_at, created_at, enrich_state, enriched_at) VALUES
        (1, 1, 'undated', NULL, 0, 'done', 500),
        (2, 1, 'dated', 100, 0, 'done', 500),
        (3, 2, 'blog', NULL, 0, 'done', 500);
    `)

    sqlite.exec(migration('0012_redate_page_entries.sql'))

    expect(
      sqlite.prepare('SELECT id, enrich_state FROM entries ORDER BY id').all(),
    ).toEqual([
      { id: 1, enrich_state: 'pending' },
      { id: 2, enrich_state: 'done' },
      { id: 3, enrich_state: 'done' },
    ])
  })
})

describe('migration 0013 の要約の対象の拡大', () => {
  it('最近 7 日に届いた要約のない加工済みの記事だけを未処理に戻す', () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, summary, created_at, enrich_state, enriched_at) VALUES
        (1, 1, 'recent', NULL, (unixepoch() - 6 * 86400) * 1000, 'done', 500),
        (2, 1, 'summarized', '要約', (unixepoch() - 6 * 86400) * 1000, 'done', 500),
        (3, 1, 'old', NULL, (unixepoch() - 8 * 86400) * 1000, 'done', 500);
    `)

    sqlite.exec(migration('0013_summarize_recent_arrivals.sql'))

    expect(
      sqlite.prepare('SELECT id, enrich_state FROM entries ORDER BY id').all(),
    ).toEqual([
      { id: 1, enrich_state: 'pending' },
      { id: 2, enrich_state: 'done' },
      { id: 3, enrich_state: 'done' },
    ])
  })
})
