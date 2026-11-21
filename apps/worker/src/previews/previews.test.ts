import { describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { derivePreview } from './model.ts'
import { backfillPreviews } from './service.ts'

describe('記事の抜粋とサムネイル derivePreview', () => {
  it('本文のタグを除去して空白を詰めたテキストを抜粋にする', () => {
    const preview = derivePreview(
      '<h1>見出し</h1>\n<p>本文&amp;<b>強調</b></p><script>track()</script>',
      null,
    )

    expect(preview.excerpt).toBe('見出し 本文& 強調')
  })

  it('160 文字を超える本文は 160 文字で切断して末尾に省略記号を付与する', () => {
    const preview = derivePreview(`<p>${'あ'.repeat(159)}🍣🍣</p>`, null)

    expect(preview.excerpt).toBe(`${'あ'.repeat(159)}🍣…`)
  })

  it('トラッキング用の画像を無視して次の画像をサムネイルにする', () => {
    const preview = derivePreview(
      '<img src="https://feeds.feedburner.com/~r/a/~4/x"><p>本文</p><img alt=photo src="https://a.example/photo.jpg?w=640&amp;h=480">',
      'https://a.example/posts/1',
    )

    expect(preview.thumbnail_url).toBe(
      'https://a.example/photo.jpg?w=640&h=480',
    )
  })

  it('幅か高さの属性が 100 未満の画像を無視して次の画像をサムネイルにする', () => {
    const preview = derivePreview(
      '<img src="https://a.example/icon.png" width="30" height="300"><img src="https://a.example/badge.png" width="300" height="99"><img src="https://a.example/photo.jpg" width="100" height="100">',
      'https://a.example/posts/1',
    )

    expect(preview.thumbnail_url).toBe('https://a.example/photo.jpg')
  })

  it('幅が割合で指定された画像はサムネイルに採用する', () => {
    const preview = derivePreview(
      '<img src="https://a.example/wide.jpg" width="50%">',
      'https://a.example/posts/1',
    )

    expect(preview.thumbnail_url).toBe('https://a.example/wide.jpg')
  })

  it('サイズの属性がなくてもアバターの配信元の画像はサムネイルにしない', () => {
    const preview = derivePreview(
      '<img src="https://secure.gravatar.com/avatar/abc?s=30"><img src="https://cdn.profile-image.st-hatena.com/users/a/profile.png"><img src="https://avatars.githubusercontent.com/u/1"><img src="https://a.example/photo.jpg">',
      'https://a.example/posts/1',
    )

    expect(preview.thumbnail_url).toBe('https://a.example/photo.jpg')
  })

  it('相対パスの画像は記事の URL を基準に絶対 URL へ変換する', () => {
    const preview = derivePreview(
      "<p>本文</p><img src='../images/cover.png'>",
      'https://a.example/posts/1',
    )

    expect(preview.thumbnail_url).toBe('https://a.example/images/cover.png')
  })
})

describe('抜粋とサムネイルのバックフィル backfillPreviews', () => {
  it('古いバージョンの記事に表示する本文から作成した抜粋とサムネイルを保存する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, site_url, created_at) VALUES (1, 'https://a.example/feed', 'A', 'https://a.example/', 0);
      INSERT INTO entries (id, feed_id, guid, content_html, content_ja_html, preview_version, created_at) VALUES
        (1, 1, 'g1', '<p>English</p>', '<p>日本語の本文</p><img src="/cover.png">', 0, 0);
    `)

    await backfillPreviews(d1(sqlite), 10)

    expect(
      sqlite
        .prepare('SELECT excerpt, thumbnail_url, preview_version FROM entries')
        .all(),
    ).toEqual([
      {
        excerpt: '日本語の本文',
        thumbnail_url: 'https://a.example/cover.png',
        preview_version: 1,
      },
    ])
  })

  it('上限の件数ずつ繰り返し実行するとすべての記事を処理し、以降の実行では何も更新しない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, content_html, preview_version, created_at) VALUES
        (1, 1, 'g1', '<p>一件目</p>', 0, 0),
        (2, 1, 'g2', '<p>二件目</p>', 0, 0);
    `)

    const first = await backfillPreviews(d1(sqlite), 1)
    const second = await backfillPreviews(d1(sqlite), 1)
    const third = await backfillPreviews(d1(sqlite), 1)

    expect([first, second, third]).toEqual([
      { updated: 1, more: true },
      { updated: 1, more: true },
      { updated: 0, more: false },
    ])
    expect(
      sqlite.prepare('SELECT id, excerpt FROM entries ORDER BY id').all(),
    ).toEqual([
      { id: 1, excerpt: '一件目' },
      { id: 2, excerpt: '二件目' },
    ])
  })

  it('一度の実行では上限の件数まで新しい記事から処理する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, content_html, preview_version, created_at) VALUES
        (1, 1, 'g1', '<p>古い記事</p>', 0, 0),
        (2, 1, 'g2', '<p>新しい記事</p>', 0, 0);
    `)

    const result = await backfillPreviews(d1(sqlite), 1)

    expect(result).toEqual({ updated: 1, more: true })
    expect(
      sqlite.prepare('SELECT id, excerpt FROM entries ORDER BY id').all(),
    ).toEqual([
      { id: 1, excerpt: null },
      { id: 2, excerpt: '新しい記事' },
    ])
  })

  it('読み込みの後に加工の完了が現行バージョンで保存した抜粋は上書きしない', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, content_html, preview_version, created_at) VALUES
        (1, 1, 'g1', '<p>原文</p>', 0, 0);
    `)
    const db = d1(sqlite)
    const concurrent = {
      prepare: db.prepare,
      batch: (statements: D1PreparedStatement[]) => {
        sqlite.exec(
          "UPDATE entries SET excerpt = '翻訳から作成した抜粋', preview_version = 1 WHERE id = 1",
        )
        return db.batch(statements)
      },
    } as D1Database

    await backfillPreviews(concurrent, 10)

    expect(
      sqlite.prepare('SELECT excerpt, preview_version FROM entries').all(),
    ).toEqual([{ excerpt: '翻訳から作成した抜粋', preview_version: 1 }])
  })
})
