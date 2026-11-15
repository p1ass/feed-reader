import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import type { ParsedEntry } from './feed/parse.ts'
import { entryUpsert } from './poll.ts'

function dbWithFeed() {
  const db = new DatabaseSync(':memory:')
  db.exec(
    readFileSync(
      join(import.meta.dirname, '../migrations/0001_init.sql'),
      'utf8',
    ),
  )
  db.exec(
    "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
  )
  return db
}

function upsert(db: DatabaseSync, entry: ParsedEntry, now: number) {
  const { sql, params } = entryUpsert(1, entry, now)
  return db.prepare(sql).run(...params).changes
}

const entry: ParsedEntry = {
  guid: 'g1',
  url: 'https://a.example/1',
  title: '最初のタイトル',
  author: null,
  publishedAt: 1000,
  contentHtml: '<p>本文</p>',
}

describe('entryUpsert', () => {
  it('stores a new entry as pending enrichment and searchable', () => {
    const db = dbWithFeed()
    expect(upsert(db, entry, 5)).toBe(1)
    expect(
      db.prepare('SELECT title, enrich_state, created_at FROM entries').all(),
    ).toEqual([
      { title: '最初のタイトル', enrich_state: 'pending', created_at: 5 },
    ])
    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH 'タイトル'",
        )
        .all(),
    ).toHaveLength(1)
  })

  it('changes nothing when the same entry arrives again', () => {
    const db = dbWithFeed()
    upsert(db, entry, 5)
    const before = db.prepare('SELECT * FROM entries').all()
    expect(upsert(db, entry, 99)).toBe(0)
    expect(db.prepare('SELECT * FROM entries').all()).toEqual(before)
  })

  it('updates an edited entry in place and keeps its enrichment state', () => {
    const db = dbWithFeed()
    upsert(db, entry, 5)
    db.exec("UPDATE entries SET enrich_state = 'done'")
    expect(upsert(db, { ...entry, title: '直したタイトル' }, 99)).toBe(1)
    expect(
      db.prepare('SELECT title, enrich_state, created_at FROM entries').all(),
    ).toEqual([
      { title: '直したタイトル', enrich_state: 'done', created_at: 5 },
    ])
    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '直した'",
        )
        .all(),
    ).toHaveLength(1)
    expect(
      db
        .prepare(
          "SELECT rowid FROM entries_fts WHERE entries_fts MATCH '最初の'",
        )
        .all(),
    ).toHaveLength(0)
  })
})
