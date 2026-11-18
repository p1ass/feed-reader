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

describe('記事の保存 entryUpsert', () => {
  it('新しい記事を未処理として到着時刻付きで保存する', () => {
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
        null,
        5,
      ),
    )

    expect(
      db.prepare('SELECT title, enrich_state, created_at FROM entries').all(),
    ).toEqual([
      { title: '最初のタイトル', enrich_state: 'pending', created_at: 5 },
    ])
  })

  it('新しい記事をタイトルで検索できるようにする', () => {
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
        null,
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

  it('同じ記事がもう一度届いても何も書き込まない', () => {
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
    run(db, entryUpsert(1, entry, null, 5))

    const changes = run(db, entryUpsert(1, entry, null, 99))

    expect(changes).toBe(0)
    expect(
      db.prepare('SELECT id, title, created_at FROM entries').all(),
    ).toEqual([{ id: 1, title: '最初のタイトル', created_at: 5 }])
  })

  it('編集された記事は同じ行を更新し、加工の状態を保持する', () => {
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
        null,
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

  it('編集された記事は古いタイトルではなく新しいタイトルで検索できる', () => {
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
        null,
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
  it('新しい記事にフィードの本文から作成した抜粋とサムネイルを保存する', () => {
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
          url: null,
          title: '最初のタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<img src="/cover.png"><p>フィードの本文</p>',
        },
        'https://a.example/',
        5,
      ),
    )

    expect(
      db
        .prepare('SELECT excerpt, thumbnail_url, preview_version FROM entries')
        .all(),
    ).toEqual([
      {
        excerpt: 'フィードの本文',
        thumbnail_url: 'https://a.example/cover.png',
        preview_version: 1,
      },
    ])
  })

  it('翻訳済みの記事がフィードで編集されても翻訳から作成した抜粋を保持する', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )
    db.exec(
      "INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, content_ja_html, excerpt, preview_version, created_at) VALUES (1, 1, 'g1', 'https://a.example/1', 'Title', 1000, '<p>English</p>', '<p>日本語</p>', '日本語', 1, 5)",
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'g1',
          url: 'https://a.example/1',
          title: 'Title',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>Edited English</p>',
        },
        null,
        99,
      ),
    )

    expect(
      db.prepare('SELECT content_html, excerpt FROM entries').get(),
    ).toEqual({ content_html: '<p>Edited English</p>', excerpt: '日本語' })
  })
})
