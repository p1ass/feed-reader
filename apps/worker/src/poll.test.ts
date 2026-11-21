import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { DueFeed, entryUpsert, saveOutcome } from './poll.ts'
import { d1, migratedSqlite } from './testing/d1.ts'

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

describe('複数のフィードから届く同じ記事の重複排除 entryUpsert', () => {
  it('まとめフィードが先に届けた記事を自社フィードが届けると、ID と既読と加工結果を保持したまま自社フィードへ移す', () => {
    const db = migratedSqlite()
    db.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, title, content_html, content_ja_html, enrich_state, created_at) VALUES
        (7, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc?utm_source=trend', 'https://zenn.dev/ubie_dev/articles/abc', 1, 'トレンドのタイトル', '<p>要約</p>', '<p>訳文</p>', 'done', 5);
      INSERT INTO entry_states (entry_id, read_at) VALUES (7, 100);
      INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (7, 1, x'00');
    `)

    run(
      db,
      entryUpsert(
        2,
        {
          guid: 'own-guid',
          url: 'https://zenn.dev/ubie_dev/articles/abc',
          title: '自社フィードのタイトル',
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
          `SELECT e.id, e.feed_id, e.guid, e.url, e.title, e.content_ja_html, e.enrich_state, e.created_at, s.read_at, v.dims
          FROM entries e JOIN entry_states s ON s.entry_id = e.id JOIN entry_embeddings v ON v.entry_id = e.id`,
        )
        .all(),
    ).toEqual([
      {
        id: 7,
        feed_id: 2,
        guid: 'own-guid',
        url: 'https://zenn.dev/ubie_dev/articles/abc',
        title: '自社フィードのタイトル',
        content_ja_html: '<p>訳文</p>',
        enrich_state: 'done',
        created_at: 5,
        read_at: 100,
        dims: 1,
      },
    ])
  })

  it('自社フィードが持つ記事をまとめフィードが届けても追加も更新もしない', () => {
    const db = migratedSqlite()
    db.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, title, enrich_state, created_at) VALUES
        (7, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'https://zenn.dev/ubie_dev/articles/abc', 1, '自社フィードのタイトル', 'done', 5);
    `)

    const changes = run(
      db,
      entryUpsert(
        1,
        {
          guid: 'trend-guid',
          url: 'http://zenn.dev/ubie_dev/articles/abc/?utm_source=trend',
          title: 'トレンドのタイトル',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>要約</p>',
        },
        null,
        99,
      ),
    )

    expect(changes).toBe(0)
    expect(
      db.prepare('SELECT id, feed_id, title, enrich_state FROM entries').all(),
    ).toEqual([
      {
        id: 7,
        feed_id: 2,
        title: '自社フィードのタイトル',
        enrich_state: 'done',
      },
    ])
  })

  it('まとめフィードではないフィード同士では最初に届けたフィードが記事を持ち続ける', () => {
    const db = migratedSqlite()
    db.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, title, created_at) VALUES
        (7, 1, 'a-guid', 'https://a.example/1', 'https://a.example/1', 1, '最初のフィード', 5);
    `)

    const changes = run(
      db,
      entryUpsert(
        2,
        {
          guid: 'b-guid',
          url: 'https://a.example/1',
          title: '後のフィード',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        null,
        99,
      ),
    )

    expect(changes).toBe(0)
    expect(db.prepare('SELECT id, feed_id, title FROM entries').all()).toEqual([
      { id: 7, feed_id: 1, title: '最初のフィード' },
    ])
  })

  it('まとめフィード同士では最初に届けたフィードが記事を持ち続ける', () => {
    const db = migratedSqlite()
    db.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://b.hatena.ne.jp/hotentry/it.rss', 'はてなブックマーク', 1, 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, title, created_at) VALUES
        (7, 1, 'trend-guid', 'https://a.example/1', 'https://a.example/1', 1, '最初のまとめ', 5);
    `)

    const changes = run(
      db,
      entryUpsert(
        2,
        {
          guid: 'hotentry-guid',
          url: 'https://a.example/1',
          title: '後のまとめ',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>本文</p>',
        },
        null,
        99,
      ),
    )

    expect(changes).toBe(0)
    expect(db.prepare('SELECT id, feed_id, title FROM entries').all()).toEqual([
      { id: 7, feed_id: 1, title: '最初のまとめ' },
    ])
  })

  it('同じフィードの guid が異なる記事は URL が同じでも別の記事として保存する', () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )
    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'release-1',
          url: 'https://a.example/changelog',
          title: 'v1',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>一件目</p>',
        },
        null,
        5,
      ),
    )

    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'release-2',
          url: 'https://a.example/changelog',
          title: 'v2',
          author: null,
          publishedAt: 2000,
          contentHtml: '<p>二件目</p>',
        },
        null,
        6,
      ),
    )

    expect(
      db.prepare('SELECT guid, title FROM entries ORDER BY guid').all(),
    ).toEqual([
      { guid: 'release-1', title: 'v1' },
      { guid: 'release-2', title: 'v2' },
    ])
  })

  it('URL を正規化できない記事は別のフィードの記事と統合しない', () => {
    const db = migratedSqlite()
    db.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
    `)
    run(
      db,
      entryUpsert(
        1,
        {
          guid: 'a-guid',
          url: '/about/',
          title: 'A の記事',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>A</p>',
        },
        null,
        5,
      ),
    )

    run(
      db,
      entryUpsert(
        2,
        {
          guid: 'b-guid',
          url: '/about/',
          title: 'B の記事',
          author: null,
          publishedAt: 1000,
          contentHtml: '<p>B</p>',
        },
        null,
        6,
      ),
    )

    expect(
      db.prepare('SELECT feed_id, title FROM entries ORDER BY feed_id').all(),
    ).toEqual([
      { feed_id: 1, title: 'A の記事' },
      { feed_id: 2, title: 'B の記事' },
    ])
  })
})

describe('取得結果の保存 saveOutcome', () => {
  it('変更なしの応答も取得の成功として最後に取得できた時刻を更新する', async () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, last_success_at, created_at) VALUES (1, 'https://a.example/feed', 'A', 1000, 0)",
    )

    await saveOutcome(
      d1(db),
      DueFeed.parse({
        id: 1,
        url: 'https://a.example/feed',
        etag: '"v1"',
        last_modified: null,
        interval_sec: 3600,
        error_count: 0,
      }),
      {
        kind: 'not-modified',
        etag: '"v1"',
        lastModified: null,
        movedTo: null,
      },
      9000,
    )

    expect(
      db.prepare('SELECT last_success_at FROM feeds WHERE id = 1').get(),
    ).toEqual({ last_success_at: 9000 })
  })

  it('取得に失敗しても最後に取得できた時刻は変えない', async () => {
    const db = migratedSqlite()
    db.exec(
      "INSERT INTO feeds (id, url, title, last_success_at, created_at) VALUES (1, 'https://a.example/feed', 'A', 1000, 0)",
    )

    await saveOutcome(
      d1(db),
      DueFeed.parse({
        id: 1,
        url: 'https://a.example/feed',
        etag: null,
        last_modified: null,
        interval_sec: 3600,
        error_count: 0,
      }),
      { kind: 'network-error', message: 'timeout' },
      9000,
    )

    expect(
      db.prepare('SELECT last_success_at FROM feeds WHERE id = 1').get(),
    ).toEqual({ last_success_at: 1000 })
  })
})
