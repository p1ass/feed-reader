import type { DatabaseSync } from 'node:sqlite'
import { EMBEDDING_DIMS } from '@feed-reader/shared/embeddings'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { signalsExcept } from './service.ts'

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
  sqlite.exec(
    "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
  )
})

function vec(x: number, y: number) {
  return [x, y, ...new Array<number>(EMBEDDING_DIMS - 2).fill(0)]
}

function addEmbeddedEntry(id: number, embedding: number[]) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, title, created_at) VALUES (?, 1, ?, ?, 0)',
    )
    .run(id, `g${id}`, `記事 ${id}`)
  sqlite
    .prepare(
      'INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (?, ?, ?)',
    )
    .run(id, EMBEDDING_DIMS, new Uint8Array(new Float32Array(embedding).buffer))
}

describe('signalsExcept で関心のシグナルを集める', () => {
  it('基準の時刻より前のいいねだけをシグナルに含め、基準の時刻以降のいいねは含めない', async () => {
    addEmbeddedEntry(1, vec(1, 0))
    addEmbeddedEntry(2, vec(0, 1))
    addEmbeddedEntry(3, vec(0, 1))
    sqlite.exec(`
      INSERT INTO entry_states (entry_id, liked_at) VALUES
        (1, 999), (2, 1000), (3, 1001);
    `)

    const signals = await signalsExcept(d1(sqlite), [], 1000)

    expect(signals).toEqual([
      { id: 1, weight: 1, vec: new Float32Array(vec(1, 0)) },
    ])
  })
})
