import { describe, expect, it } from 'vitest'
import { entryUpsert } from '../entries/service.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { backfillCanonicalUrls } from './service.ts'

describe('重複した記事の統合 backfillCanonicalUrls', () => {
  it('まとめフィードと自社フィードの重複を自社フィードの記事へ統合し、既読と保存といいねと閲覧イベントと埋め込みを引き継ぐ', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc?utm_source=trend', 10),
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', 20);
      INSERT INTO entry_states (entry_id, read_at, starred_at, liked_at) VALUES
        (1, 200, 300, NULL),
        (2, 100, NULL, 400);
      INSERT INTO read_events (id, entry_id, kind, value, at) VALUES
        (1, 1, 'open', NULL, 150),
        (2, 2, 'dwell_ms', 5000, 160);
      INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (1, 1, x'00');
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite.prepare('SELECT id, feed_id, created_at FROM entries').all(),
    ).toEqual([{ id: 2, feed_id: 2, created_at: 10 }])
    expect(sqlite.prepare('SELECT * FROM entry_states').all()).toEqual([
      { entry_id: 2, read_at: 100, starred_at: 300, liked_at: 400 },
    ])
    expect(
      sqlite.prepare('SELECT id, entry_id FROM read_events ORDER BY id').all(),
    ).toEqual([
      { id: 1, entry_id: 2 },
      { id: 2, entry_id: 2 },
    ])
    expect(
      sqlite.prepare('SELECT entry_id FROM entry_embeddings').all(),
    ).toEqual([{ entry_id: 2 }])
    expect(sqlite.prepare('SELECT rowid FROM entries_fts').all()).toEqual([
      { rowid: 2 },
    ])
  })

  it('残す記事が未加工なら、加工済みの重複から翻訳と全文と加工の状態を引き継ぐ', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, lang, title_ja, fulltext_html, content_ja_html, enrich_state, enriched_at, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'en', '日本語のタイトル', '<p>Full text</p>', '<p>日本語の本文</p>', 'done', 500, 10);
      INSERT INTO entries (id, feed_id, guid, url, enrich_state, created_at) VALUES
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'pending', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite
        .prepare(
          'SELECT id, lang, title_ja, fulltext_html, content_ja_html, enrich_state, enriched_at FROM entries',
        )
        .all(),
    ).toEqual([
      {
        id: 2,
        lang: 'en',
        title_ja: '日本語のタイトル',
        fulltext_html: '<p>Full text</p>',
        content_ja_html: '<p>日本語の本文</p>',
        enrich_state: 'done',
        enriched_at: 500,
      },
    ])
  })

  it('重複の記事の図は、全文と一緒に残す記事へ引き継ぐ', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, fulltext_html, enrich_state, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', '<p>Full text</p>', 'done', 10);
      INSERT INTO entries (id, feed_id, guid, url, enrich_state, created_at) VALUES
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'pending', 20);
      INSERT INTO entry_figures (id, entry_id, webp) VALUES
        ('00000000000000000000000000000001', 1, x'01');
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite.prepare('SELECT id, entry_id FROM entry_figures').all(),
    ).toEqual([{ id: '00000000000000000000000000000001', entry_id: 2 }])
  })

  it('残す記事が未加工なら、古い要約より加工済みの重複の要約を優先する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, summary, enrich_state, enriched_at, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'まとめ側の要約', 'done', 500, 10);
      INSERT INTO entries (id, feed_id, guid, url, summary, enrich_state, created_at) VALUES
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', '自社側の古い要約', 'pending', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(sqlite.prepare('SELECT id, summary FROM entries').all()).toEqual([
      { id: 2, summary: 'まとめ側の要約' },
    ])
  })

  it('両方が加工済みなら、残す記事に欠けている要約だけを重複から補う', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, summary, enrich_state, enriched_at, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'まとめ側の要約', 'done', 500, 10),
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', NULL, 'done', 600, 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(sqlite.prepare('SELECT id, summary FROM entries').all()).toEqual([
      { id: 2, summary: 'まとめ側の要約' },
    ])
  })

  it('両方が加工済みなら、残す記事の要約を重複の要約で上書きしない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, summary, enrich_state, enriched_at, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'まとめ側の要約', 'done', 500, 10),
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', '自社側の要約', 'done', 600, 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(sqlite.prepare('SELECT id, summary FROM entries').all()).toEqual([
      { id: 2, summary: '自社側の要約' },
    ])
  })

  it('残す記事が加工済みなら、重複の翻訳で上書きしない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, content_ja_html, enrich_state, enriched_at, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', '<p>まとめ側の訳文</p>', 'done', 500, 10),
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', '<p>自社側の訳文</p>', 'done', 600, 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite
        .prepare('SELECT id, content_ja_html, enriched_at FROM entries')
        .all(),
    ).toEqual([
      { id: 2, content_ja_html: '<p>自社側の訳文</p>', enriched_at: 600 },
    ])
  })

  it('統合した記事の抜粋を引き継いだ本文から作り直す対象にする', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
      INSERT INTO entries (id, feed_id, guid, url, preview_version, created_at) VALUES
        (1, 1, 'a-guid', 'https://a.example/1', 1, 10),
        (2, 2, 'b-guid', 'https://a.example/1', 1, 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite.prepare('SELECT id, preview_version FROM entries').all(),
    ).toEqual([{ id: 1, preview_version: 0 }])
  })

  it('まとめフィードではないフィード同士の重複は先に保存した記事へ統合する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://developer.hatenastaff.com/feed', 'はてな', 0),
        (2, 'http://d.hatena.ne.jp/hatenatech/rss', 'Hatena Developer Blog', 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 2, 'g1', 'https://developer.hatenastaff.com/entry/2026/04/03/200000', 10),
        (2, 1, 'g1', 'https://developer.hatenastaff.com/entry/2026/04/03/200000', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(sqlite.prepare('SELECT id, feed_id FROM entries').all()).toEqual([
      { id: 1, feed_id: 2 },
    ])
  })

  it('以前の実行で URL を確定した記事と同じ URL の記事も統合する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 'https://zenn.dev/ubie_dev/articles/abc', 1, 10);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc/', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite
        .prepare(
          'SELECT id, feed_id, canonical_url, canonical_version FROM entries',
        )
        .all(),
    ).toEqual([
      {
        id: 2,
        feed_id: 2,
        canonical_url: 'https://zenn.dev/ubie_dev/articles/abc',
        canonical_version: 1,
      },
    ])
  })

  it('同じフィードの guid が異なる記事は URL が同じでも統合しない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 1, 'release-1', 'https://a.example/changelog', 10),
        (2, 1, 'release-2', 'https://a.example/changelog', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite
        .prepare(
          'SELECT id, canonical_url, canonical_version FROM entries ORDER BY id',
        )
        .all(),
    ).toEqual([
      {
        id: 1,
        canonical_url: 'https://a.example/changelog',
        canonical_version: 1,
      },
      { id: 2, canonical_url: null, canonical_version: 1 },
    ])
  })

  it('URL を正規化できない記事は統合せず処理済みにする', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 1, 'a-guid', '/about/', 10),
        (2, 2, 'b-guid', '/about/', 20);
    `)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(
      sqlite
        .prepare(
          'SELECT id, canonical_url, canonical_version FROM entries ORDER BY id',
        )
        .all(),
    ).toEqual([
      { id: 1, canonical_url: null, canonical_version: 1 },
      { id: 2, canonical_url: null, canonical_version: 1 },
    ])
  })

  it('巡回で URL が編集されて別の記事と同じになった記事は次の実行で統合する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
      INSERT INTO entries (id, feed_id, guid, url, canonical_url, canonical_version, title, created_at) VALUES
        (1, 1, 'a-guid', 'https://a.example/1', 'https://a.example/1', 1, 'A の記事', 10),
        (2, 2, 'b-guid', 'https://b.example/draft', 'https://b.example/draft', 1, 'B の記事', 20);
    `)
    const edited = entryUpsert(
      2,
      {
        guid: 'b-guid',
        url: 'https://a.example/1',
        title: 'B の記事',
        author: null,
        publishedAt: null,
        contentHtml: null,
      },
      null,
      99,
    )
    sqlite.prepare(edited.sql).run(...edited.params)

    await backfillCanonicalUrls(d1(sqlite), 10)

    expect(sqlite.prepare('SELECT id, title FROM entries').all()).toEqual([
      { id: 1, title: 'A の記事' },
    ])
  })

  it('上限の件数ずつ繰り返し実行すると重複がなくなり、完了後の実行では何も更新しない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, is_aggregator, created_at) VALUES
        (1, 'https://zenn.dev/feed', 'Zennのトレンド', 1, 0),
        (2, 'https://zenn.dev/p/ubie_dev/feed', 'Ubie', 0, 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 1, 'trend-guid', 'https://zenn.dev/ubie_dev/articles/abc', 10),
        (2, 2, 'own-guid', 'https://zenn.dev/ubie_dev/articles/abc', 20),
        (3, 2, 'other-guid', 'https://zenn.dev/ubie_dev/articles/def', 30);
    `)

    const first = await backfillCanonicalUrls(d1(sqlite), 1)
    const second = await backfillCanonicalUrls(d1(sqlite), 1)
    const third = await backfillCanonicalUrls(d1(sqlite), 1)
    const fourth = await backfillCanonicalUrls(d1(sqlite), 1)

    expect([first, second, third, fourth]).toEqual([
      { settled: 1, merged: 0, more: true },
      { settled: 2, merged: 1, more: true },
      { settled: 1, merged: 0, more: true },
      { settled: 0, merged: 0, more: false },
    ])
    expect(
      sqlite
        .prepare('SELECT id, feed_id, canonical_url FROM entries ORDER BY id')
        .all(),
    ).toEqual([
      {
        id: 2,
        feed_id: 2,
        canonical_url: 'https://zenn.dev/ubie_dev/articles/abc',
      },
      {
        id: 3,
        feed_id: 2,
        canonical_url: 'https://zenn.dev/ubie_dev/articles/def',
      },
    ])
  })

  it('統合に失敗した記事があっても他の記事の統合を続け、次の実行で残りを統合する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://a.example/feed', 'A', 0),
        (2, 'https://b.example/feed', 'B', 0);
      INSERT INTO entries (id, feed_id, guid, url, created_at) VALUES
        (1, 1, 'a-1', 'https://a.example/1', 10),
        (2, 2, 'b-1', 'https://a.example/1', 20),
        (3, 1, 'a-2', 'https://a.example/2', 30),
        (4, 2, 'b-2', 'https://a.example/2', 40);
    `)
    const db = d1(sqlite)
    let batches = 0
    const failingOnce = {
      prepare: db.prepare,
      batch: (statements: D1PreparedStatement[]) => {
        batches += 1
        return batches === 1
          ? Promise.reject(new Error('D1 が一時的に失敗した'))
          : db.batch(statements)
      },
    } as D1Database

    await backfillCanonicalUrls(failingOnce, 10)
    const afterFailure = sqlite
      .prepare('SELECT id FROM entries ORDER BY id')
      .all()
    await backfillCanonicalUrls(db, 10)

    expect(afterFailure).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }])
    expect(sqlite.prepare('SELECT id FROM entries ORDER BY id').all()).toEqual([
      { id: 1 },
      { id: 3 },
    ])
  })
})
