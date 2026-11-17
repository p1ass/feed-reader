import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { enrichRoutes } from './enrich.ts'

function call(sqlite: DatabaseSync, path: string, body?: unknown) {
  return enrichRoutes.request(
    path,
    {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Authorization: 'Bearer secret-token',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    { DB: d1(sqlite), ENRICH_TOKEN: 'secret-token' },
  )
}

afterEach(() => vi.useRealTimers())

describe('enrich API', () => {
  it.each([
    ['a wrong token', 'Bearer wrong'],
    ['no token', ''],
  ])('rejects a request with %s', async (_, authorization) => {
    const res = await enrichRoutes.request(
      '/pending-count',
      { headers: { Authorization: authorization } },
      { DB: d1(migratedSqlite()), ENRICH_TOKEN: 'secret-token' },
    )

    expect(res.status).toBe(401)
  })

  it('leases the newest pending entries with their feed title', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'The Go Blog', 0);
      INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, created_at) VALUES
        (1, 1, 'g1', 'https://a.example/1', 'Post 1', 100, '<p>body</p>', 0),
        (2, 1, 'g2', 'https://a.example/2', 'Post 2', 300, '<p>body</p>', 0),
        (3, 1, 'g3', 'https://a.example/3', 'Post 3', 200, '<p>body</p>', 0);
    `)

    const res = await call(sqlite, '/lease', { limit: 2 })

    expect(await res.json()).toEqual({
      entries: [
        {
          id: 2,
          url: 'https://a.example/2',
          title: 'Post 2',
          feed_title: 'The Go Blog',
          published_at: 300,
          content_html: '<p>body</p>',
        },
        {
          id: 3,
          url: 'https://a.example/3',
          title: 'Post 3',
          feed_title: 'The Go Blog',
          published_at: 200,
          content_html: '<p>body</p>',
        },
      ],
      lease_until: 1_800_001_800_000,
    })
  })

  it('marks leased entries so that only the rest stay pending', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES
        (1, 1, 'g1', 'Post 1', 100, 0),
        (2, 1, 'g2', 'Post 2', 300, 0);
    `)

    await call(sqlite, '/lease', { limit: 1 })

    expect(
      sqlite
        .prepare(
          'SELECT id, enrich_state, lease_until FROM entries ORDER BY id',
        )
        .all(),
    ).toEqual([
      { id: 1, enrich_state: 'pending', lease_until: null },
      { id: 2, enrich_state: 'leased', lease_until: 1_800_001_800_000 },
    ])
    expect(await (await call(sqlite, '/pending-count')).json()).toEqual({
      count: 1,
    })
  })

  it('does not hand out a leased entry again before its lease expires', async () => {
    vi.useFakeTimers({ now: 1_800_001_799_999 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (1, 1, 'g1', 'Post 1', 100, 0, 'leased', 1800001800000);
    `)

    const res = await call(sqlite, '/lease', { limit: 1 })

    expect(await res.json()).toMatchObject({ entries: [] })
  })

  it('hands out a leased entry again once its lease has expired', async () => {
    vi.useFakeTimers({ now: 1_800_001_800_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (1, 1, 'g1', 'Post 1', 100, 0, 'leased', 1800001800000);
    `)

    const res = await call(sqlite, '/lease', { limit: 1 })

    expect(await res.json()).toMatchObject({ entries: [{ id: 1 }] })
  })

  it('stores the completion result and its embedding', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 1800001800000);
    `)

    const res = await call(sqlite, '/2/complete', {
      fulltext_html: '<p>full</p>',
      lang: 'en',
      title_ja: '投稿',
      content_ja_html: '<p>日本語の本文</p>',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(await res.json()).toEqual({ state: 'done' })
    const stored = sqlite
      .prepare(
        'SELECT e.enrich_state, e.enriched_at, e.title_ja, e.content_ja_html, e.fulltext_html, e.lang, m.dims, m.vec FROM entries e JOIN entry_embeddings m ON m.entry_id = e.id WHERE e.id = 2',
      )
      .get() as { vec: Uint8Array }
    expect(stored).toMatchObject({
      enrich_state: 'done',
      enriched_at: 1_800_000_000_000,
      title_ja: '投稿',
      content_ja_html: '<p>日本語の本文</p>',
      fulltext_html: '<p>full</p>',
      lang: 'en',
      dims: 256,
    })
    expect([...new Float32Array(stored.vec.slice().buffer)]).toEqual([
      0.25,
      ...new Array(255).fill(0),
    ])
  })

  it('keeps the first completion time when the same completion arrives twice', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 1800001800000);
    `)
    const completion = {
      lang: 'en',
      title_ja: '投稿',
      embedding: [0.25, ...new Array(255).fill(0)],
    }
    await call(sqlite, '/2/complete', completion)
    vi.setSystemTime(1_800_000_005_000)

    const res = await call(sqlite, '/2/complete', completion)

    expect(res.status).toBe(200)
    expect(
      sqlite
        .prepare(
          'SELECT enrich_state, enriched_at, title_ja FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({
      enrich_state: 'done',
      enriched_at: 1_800_000_000_000,
      title_ja: '投稿',
    })
  })

  it('makes the translated body searchable', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, content_html, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, '<p>English body</p>', 0, 'leased', 1800001800000);
    `)

    await call(sqlite, '/2/complete', {
      lang: 'en',
      content_ja_html: '<p>日本語の本文</p>',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(
      sqlite
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '日本語'",
        )
        .all(),
    ).toEqual([{ rowid: 2 }])
  })

  it('returns a failed entry to the queue with one more attempt and the error', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, enrich_attempts, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 0, 1800001800000);
    `)

    await call(sqlite, '/2/fail', { error: 'boom' })

    expect(
      sqlite
        .prepare(
          'SELECT enrich_state, enrich_attempts, enrich_error FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({
      enrich_state: 'pending',
      enrich_attempts: 1,
      enrich_error: 'boom',
    })
  })

  it('ignores a second fail report for the same lease', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, enrich_attempts, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 0, 1800001800000);
    `)
    await call(sqlite, '/2/fail', { error: 'boom' })

    await call(sqlite, '/2/fail', { error: 'duplicate' })

    expect(
      sqlite
        .prepare(
          'SELECT enrich_attempts, enrich_error FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({ enrich_attempts: 1, enrich_error: 'boom' })
  })

  it('gives up on an entry whose fifth attempt fails', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, enrich_attempts, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 4, 1800001800000);
    `)

    await call(sqlite, '/2/fail', { error: 'boom 5' })

    expect(
      sqlite
        .prepare(
          'SELECT enrich_state, enrich_attempts, enrich_error FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({
      enrich_state: 'failed',
      enrich_attempts: 5,
      enrich_error: 'boom 5',
    })
  })

  it('never leases an entry it gave up on', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, enrich_attempts) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'failed', 5),
        (3, 1, 'g3', 'Post 3', 200, 0, 'pending', 0);
    `)

    const res = await call(sqlite, '/lease', { limit: 1 })

    expect(await res.json()).toMatchObject({ entries: [{ id: 3 }] })
  })

  it('answers 404 for an unknown entry', async () => {
    const res = await call(migratedSqlite(), '/99/fail', { error: 'x' })

    expect(res.status).toBe(404)
  })
})
