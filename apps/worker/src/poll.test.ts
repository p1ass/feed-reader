import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { entryUpsert } from './poll.ts'
import { migratedSqlite } from './testing/d1.ts'

function run(
  db: DatabaseSync,
  { sql, params }: ReturnType<typeof entryUpsert>,
) {
  return db.prepare(sql).run(...params).changes
}

describe('entryUpsert', () => {
  it('stores a new entry as pending enrichment stamped with its arrival time', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'g1',
          url: 'https://a.example/1',
          title: '最初のタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        5,
      ),
    )

    expect(
      db.prepare('SELECT title, enrich_state, created_at FROM entries').all(),
    ).toEqual([
      { title: '最初のタイトル', enrich_state: 'pending', created_at: 5 },
    ])
  })

  it('makes a new entry searchable by its title', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'g1',
          url: 'https://a.example/1',
          title: '最初のタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        5,
      ),
    )

    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'タイトル'",
        )
        .all(),
    ).toEqual([{ rowid: 1 }])
  })

  it('writes nothing when the same entry arrives again', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )
    const entry = {
      guid: 'g1',
      url: 'https://a.example/1',
      title: '最初のタイトル',
      author: null,
      publishedAt: 1000,
      contentHtml: '<p>本文</p>',
    }
    run(db, entryUpsert(1, entry, 5))

    const changes = run(db, entryUpsert(1, entry, 99))

    expect(changes).toBe(0)
    expect(
      db.prepare('SELECT id, title, created_at FROM entries').all(),
    ).toEqual([{ id: 1, title: '最初のタイトル', created_at: 5 }])
  })

  it('updates an edited entry in place and keeps its enrichment state', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )
    db.exec(
      "INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, enrich_state, created_at) VALUES (1, 1, 'g1', 'https://a.example/1', '最初のタイトル', 1000, '<p>本文</p>', 'done', 5)",
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'g1',
          url: 'https://a.example/1',
          title: '直したタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        99,
      ),
    )

    expect(
      db
        .prepare('SELECT id, title, enrich_state, created_at FROM entries')
        .all(),
    ).toEqual([
      { id: 1, title: '直したタイトル', enrich_state: 'done', created_at: 5 },
    ])
  })

  it('makes an edited entry searchable by its new title instead of the old one', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )
    db.exec(
      "INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, created_at) VALUES (1, 1, 'g1', 'https://a.example/1', '最初のタイトル', 1000, '<p>本文</p>', 5)",
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'g1',
          url: 'https://a.example/1',
          title: '直したタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        99,
      ),
    )

    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '直した'",
        )
        .all(),
    ).toEqual([{ rowid: 1 }])
    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '最初の'",
        )
        .all(),
    ).toEqual([])
  })
})
