import { EMBEDDING_DIMS } from '@feed-reader/shared/enrich'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_ATTEMPTS } from '../enrich-state.ts'
import { asD1, migratedSqlite } from '../sqlite-d1.ts'
import { enrichRoutes, LEASE_MS } from './enrich.ts'

const TOKEN = 'secret-token'
const T0 = 1_800_000_000_000

function setup() {
  const sqlite = migratedSqlite()
  sqlite.exec(
    "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'The Go Blog', 0)",
  )
  const insert = sqlite.prepare(
    "INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, created_at) VALUES (?, 1, ?, ?, ?, ?, '<p>body</p>', 0)",
  )
  for (const [id, published] of [
    [1, 100],
    [2, 300],
    [3, 200],
  ] as const) {
    insert.run(id, `g${id}`, `https://a.example/${id}`, `Post ${id}`, published)
  }
  const env = { DB: asD1(sqlite), ENRICH_TOKEN: TOKEN }
  const call = (path: string, body?: unknown, token = TOKEN) =>
    enrichRoutes.request(
      path,
      {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    )
  const states = () =>
    sqlite
      .prepare(
        'SELECT id, enrich_state, enrich_attempts FROM entries ORDER BY id',
      )
      .all()
  return { sqlite, call, states }
}

const leaseIds = async (res: Response) =>
  ((await res.json()) as { entries: { id: number }[] }).entries.map(e => e.id)

const completion = {
  fulltext_html: '<p>full</p>',
  lang: 'en',
  title_ja: '投稿',
  content_ja_html: '<p>日本語の本文</p>',
  embedding: Array.from({ length: EMBEDDING_DIMS }, (_, i) => i / 1000),
}

beforeEach(() => vi.useFakeTimers({ now: T0 }))
afterEach(() => vi.useRealTimers())

describe('enrich API', () => {
  it('rejects requests without the shared token', async () => {
    const { call } = setup()
    expect((await call('/lease', { limit: 1 }, 'wrong')).status).toBe(401)
    expect((await call('/pending-count', undefined, '')).status).toBe(401)
  })

  it('leases the newest pending entries with their feed title', async () => {
    const { call, states } = setup()
    const res = await call('/lease', { limit: 2 })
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
        expect.objectContaining({ id: 3 }),
      ],
      lease_until: T0 + LEASE_MS,
    })
    expect(states()).toEqual([
      { id: 1, enrich_state: 'pending', enrich_attempts: 0 },
      { id: 2, enrich_state: 'leased', enrich_attempts: 0 },
      { id: 3, enrich_state: 'leased', enrich_attempts: 0 },
    ])
    expect(await (await call('/pending-count')).json()).toEqual({ count: 1 })
  })

  it('hands out a leased entry again only after the lease expires', async () => {
    const { call } = setup()
    expect(await leaseIds(await call('/lease', { limit: 3 }))).toHaveLength(3)
    expect(await leaseIds(await call('/lease', { limit: 3 }))).toEqual([])
    vi.setSystemTime(T0 + LEASE_MS)
    expect(await leaseIds(await call('/lease', { limit: 3 }))).toEqual([
      2, 3, 1,
    ])
  })

  it('stores the result and embedding, and the same completion twice changes nothing', async () => {
    const { call, sqlite } = setup()
    await call('/lease', { limit: 3 })
    const select = () =>
      sqlite
        .prepare(
          'SELECT e.enrich_state, e.enriched_at, e.title_ja, e.content_ja_html, e.fulltext_html, e.lang, m.dims, m.vec FROM entries e JOIN entry_embeddings m ON m.entry_id = e.id WHERE e.id = 2',
        )
        .get()
    const first = await call('/2/complete', completion)
    expect(await first.json()).toEqual({ state: 'done' })
    const stored = select()
    expect(stored).toMatchObject({
      enrich_state: 'done',
      enriched_at: T0,
      title_ja: '投稿',
      content_ja_html: '<p>日本語の本文</p>',
      fulltext_html: '<p>full</p>',
      lang: 'en',
      dims: EMBEDDING_DIMS,
    })
    const vec = new Float32Array(
      (stored as { vec: Uint8Array }).vec.slice().buffer,
    )
    expect(vec[10]).toBeCloseTo(0.01)

    vi.setSystemTime(T0 + 5000)
    expect((await call('/2/complete', completion)).status).toBe(200)
    expect(select()).toEqual(stored)
    expect(
      sqlite
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '日本語'",
        )
        .all(),
    ).toEqual([{ rowid: 2 }])
  })

  it('rejects a completion whose embedding has the wrong size', async () => {
    const { call, states } = setup()
    await call('/lease', { limit: 1 })
    const res = await call('/2/complete', { ...completion, embedding: [1, 2] })
    expect(res.status).toBe(400)
    expect(states()[1]).toMatchObject({ enrich_state: 'leased' })
  })

  it('retries a failing entry up to the attempt limit, then gives up', async () => {
    const { call, states, sqlite } = setup()
    for (let i = 1; i <= MAX_ATTEMPTS; i++) {
      vi.setSystemTime(T0 + i * LEASE_MS)
      expect(await leaseIds(await call('/lease', { limit: 1 }))).toEqual([2])
      await call('/2/fail', { error: `boom ${i}` })
      await call('/2/fail', { error: 'duplicate' })
    }
    expect(states()[1]).toEqual({
      id: 2,
      enrich_state: 'failed',
      enrich_attempts: MAX_ATTEMPTS,
    })
    expect(
      sqlite.prepare('SELECT enrich_error FROM entries WHERE id = 2').get(),
    ).toEqual({ enrich_error: `boom ${MAX_ATTEMPTS}` })
    expect(await leaseIds(await call('/lease', { limit: 1 }))).toEqual([3])
  })

  it('answers 404 for an unknown entry', async () => {
    const { call } = setup()
    expect((await call('/99/fail', { error: 'x' })).status).toBe(404)
  })
})
