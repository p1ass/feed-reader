import type { DatabaseSync } from 'node:sqlite'
import { EMBEDDING_DIMS } from '@feed-reader/shared/embeddings'
import { FrontPageArrangement } from '@feed-reader/shared/front-page'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { frontPageRoutes } from './routes.ts'

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
  sqlite.exec(`
    INSERT INTO feeds (id, url, title, created_at) VALUES
      (1, 'https://a.example/feed', 'A', 0),
      (2, 'https://b.example/feed', 'B', 0);
  `)
})

async function edition(body: unknown) {
  const res = await frontPageRoutes().request(
    '/front-page',
    { method: 'POST', body: JSON.stringify(body) },
    { DB: d1(sqlite) },
  )
  expect(res.status).toBe(200)
  return FrontPageArrangement.parse(await res.json())
}

function vec(x: number, y: number) {
  return [x, y, ...new Array<number>(EMBEDDING_DIMS - 2).fill(0)]
}

function addEntry(
  id: number,
  feedId: number,
  publishedAt: number,
  embedding?: number[],
) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, title, published_at, created_at) VALUES (?, ?, ?, ?, ?, 0)',
    )
    .run(id, feedId, `g${id}`, `記事 ${id}`, publishedAt)
  if (embedding) {
    sqlite
      .prepare(
        'INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (?, ?, ?)',
      )
      .run(
        id,
        EMBEDDING_DIMS,
        new Uint8Array(new Float32Array(embedding).buffer),
      )
  }
}

describe('POST /edition で今日の号を編成する', () => {
  it('関心のシグナルが 5 件未満なら新しさで並べる', async () => {
    addEntry(1, 1, 100, vec(1, 0))
    addEntry(2, 2, 200, vec(0, 1))
    addEntry(11, 1, 10, vec(1, 0))
    addEntry(12, 1, 10, vec(1, 0))
    addEntry(13, 1, 10, vec(1, 0))
    addEntry(14, 1, 10, vec(1, 0))
    sqlite.exec(`
      INSERT INTO entry_states (entry_id, read_at, liked_at) VALUES
        (11, 1, 1), (12, 1, 1), (13, 1, 1), (14, 1, 1);
    `)

    const result = await edition({ ids: [1, 2], size: 10, headlines: 1 })

    expect(result).toMatchObject({
      basis: 'recency',
      signals: 4,
      stories: [
        { id: 2, basis: 'recency', score: 1 },
        { id: 1, basis: 'recency', score: 0.4 },
      ],
    })
  })

  it('関心のシグナルが 5 件以上なら、いいねした記事に最も類似した記事を一面にする', async () => {
    addEntry(1, 1, 100, vec(1, 0))
    addEntry(2, 2, 200, vec(0, 1))
    addEntry(11, 1, 10, vec(1, 0))
    addEntry(12, 1, 10, vec(1, 0))
    addEntry(13, 1, 10, vec(1, 0))
    addEntry(14, 1, 10, vec(1, 0))
    addEntry(15, 1, 10, vec(1, 0))
    sqlite.exec(`
      INSERT INTO entry_states (entry_id, read_at, liked_at) VALUES
        (11, 1, 1), (12, 1, 1), (13, 1, 1), (14, 1, 1), (15, 1, 1);
    `)

    const result = await edition({ ids: [1, 2], size: 10, headlines: 1 })

    expect(result).toMatchObject({
      basis: 'signals',
      signals: 5,
      stories: [
        { id: 1, basis: 'similar', score: 1 },
        { id: 2, basis: 'similar', score: 0 },
      ],
    })
  })

  it('2 回以上開いた記事を関心のシグナルに計上する', async () => {
    addEntry(1, 1, 100, vec(1, 0))
    addEntry(11, 1, 10, vec(1, 0))
    addEntry(12, 1, 10, vec(1, 0))
    addEntry(13, 1, 10, vec(1, 0))
    addEntry(14, 1, 10, vec(1, 0))
    addEntry(15, 1, 10, vec(1, 0))
    sqlite.exec(`
      INSERT INTO read_events (entry_id, kind, at) VALUES
        (11, 'open', 1), (11, 'open', 2), (12, 'open', 1), (12, 'open', 2),
        (13, 'open', 1), (13, 'open', 2), (14, 'open', 1), (14, 'open', 2),
        (15, 'open', 1), (15, 'open', 2);
    `)

    const result = await edition({ ids: [1], size: 10, headlines: 1 })

    expect(result).toMatchObject({ basis: 'signals', signals: 5 })
  })

  it('見出しの枠には異なるフィードの記事を優先して配置する', async () => {
    addEntry(1, 1, 300)
    addEntry(2, 1, 200)
    addEntry(3, 2, 100)

    const result = await edition({ ids: [1, 2, 3], size: 10, headlines: 2 })

    expect(result.stories).toMatchObject([{ id: 1 }, { id: 3 }, { id: 2 }])
  })

  it('既読の記事は編成から除外する', async () => {
    addEntry(1, 1, 200)
    addEntry(2, 2, 100)
    sqlite.exec('INSERT INTO entry_states (entry_id, read_at) VALUES (1, 5)')

    const result = await edition({ ids: [1, 2], size: 10, headlines: 1 })

    expect(result.stories).toMatchObject([{ id: 2 }])
  })
})
