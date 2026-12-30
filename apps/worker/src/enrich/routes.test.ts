import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiRoutes } from '../api.ts'
import { entryUpsert } from '../entries/service.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { enrichRoutes } from './routes.ts'

function call(sqlite: DatabaseSync, path: string, body?: unknown) {
  return enrichRoutes().request(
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

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('加工用 API /api/enrich', () => {
  it.each([
    ['違うトークンの', 'Bearer wrong'],
    ['トークンのない', ''],
  ])('%sリクエストは 401 で拒否する', async (_, authorization) => {
    const res = await enrichRoutes().request(
      '/pending-count',
      { headers: { Authorization: authorization } },
      { DB: d1(migratedSqlite()), ENRICH_TOKEN: 'secret-token' },
    )

    expect(res.status).toBe(401)
  })

  it('未処理の記事を新しい順に、フィードのタイトル付きでリースする', async () => {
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
          feed_source: 'feed',
          published_at: 300,
          content_html: '<p>body</p>',
        },
        {
          id: 3,
          url: 'https://a.example/3',
          title: 'Post 3',
          feed_title: 'The Go Blog',
          feed_source: 'feed',
          published_at: 200,
          content_html: '<p>body</p>',
        },
      ],
      lease_until: 1_800_001_800_000,
    })
  })

  it('リースした記事はリース中になり、残りだけが未処理として数えられる', async () => {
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

  it('リース期限の前の記事は再リースしない', async () => {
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

  it('リース期限を過ぎた記事は再リースする', async () => {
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

  it('完了の報告の訳文と埋め込みを保存する', async () => {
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

  it('完了の報告の図を保存し、記事の本文から参照できるようにする', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 1800001800000);
    `)

    await call(sqlite, '/2/complete', {
      fulltext_html: '<p>full</p>',
      figures: [
        { id: '0123456789abcdef0123456789abcdef', webp_base64: 'AQL/' },
      ],
      lang: 'en',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    const res = await apiRoutes().request(
      '/figures/0123456789abcdef0123456789abcdef',
      {},
      { DB: d1(sqlite) },
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/webp')
    expect([...new Uint8Array(await res.arrayBuffer())]).toEqual([1, 2, 255])
  })

  it('再加工で全文が変わったら、新しい全文にない図を削除する', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, 0, 'leased', 1800001800000);
      INSERT INTO entry_figures (id, entry_id, webp) VALUES
        ('00000000000000000000000000000001', 2, x'01'),
        ('00000000000000000000000000000002', 2, x'02');
    `)

    await call(sqlite, '/2/complete', {
      fulltext_html: '<p>full</p>',
      figures: [
        { id: '00000000000000000000000000000002', webp_base64: 'Ag==' },
        { id: '00000000000000000000000000000003', webp_base64: 'Aw==' },
      ],
      lang: 'en',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(
      sqlite.prepare('SELECT id FROM entry_figures ORDER BY id').all(),
    ).toEqual([
      { id: '00000000000000000000000000000002' },
      { id: '00000000000000000000000000000003' },
    ])
  })

  it('再加工で全文を取得できなければ、保存済みの全文の図を残す', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, published_at, fulltext_html, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 300, '<p>full</p>', 0, 'leased', 1800001800000);
      INSERT INTO entry_figures (id, entry_id, webp) VALUES
        ('00000000000000000000000000000001', 2, x'01');
    `)

    await call(sqlite, '/2/complete', {
      fulltext_html: null,
      lang: 'en',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(sqlite.prepare('SELECT id FROM entry_figures').all()).toEqual([
      { id: '00000000000000000000000000000001' },
    ])
  })

  it('公開日のない記事に報告の公開日を設定し、次の巡回の後も保持する。公開日のある記事は変更しない', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, source, title, created_at) VALUES (1, 'https://a.example/library', 'page', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, url, title, published_at, created_at, enrich_state, lease_until) VALUES
        (1, 1, 'https://a.example/1', 'https://a.example/1', 'Undated', NULL, 0, 'leased', 1800001800000),
        (2, 1, 'https://a.example/2', 'https://a.example/2', 'Dated', 300, 0, 'leased', 1800001800000);
    `)
    const completion = {
      lang: 'en',
      published_at: 200,
      embedding: [0.25, ...new Array(255).fill(0)],
    }

    await call(sqlite, '/1/complete', completion)
    await call(sqlite, '/2/complete', completion)
    const { sql, params } = entryUpsert(
      1,
      {
        guid: 'https://a.example/1',
        url: 'https://a.example/1',
        title: 'Undated (revised)',
        author: null,
        publishedAt: null,
        contentHtml: null,
      },
      null,
      0,
    )
    sqlite.prepare(sql).run(...params)

    expect(
      sqlite
        .prepare('SELECT title, published_at FROM entries ORDER BY id')
        .all(),
    ).toEqual([
      { title: 'Undated (revised)', published_at: 200 },
      { title: 'Dated', published_at: 300 },
    ])
  })

  it('同じ完了の報告が二度届いても最初の完了時刻を保持する', async () => {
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

  it('訳した本文で検索できるようにする', async () => {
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

  it('完了の報告の訳文から作成した抜粋とサムネイルに差し替える', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 })
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, url, title, published_at, content_html, excerpt, preview_version, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'https://a.example/posts/2', 'Post 2', 300, '<p>English body</p>', 'English body', 1, 0, 'leased', 1800001800000);
    `)

    await call(sqlite, '/2/complete', {
      lang: 'en',
      content_ja_html: '<p>日本語の本文</p><img src="img/fig1.png">',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(
      sqlite
        .prepare(
          'SELECT excerpt, thumbnail_url, preview_version FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({
      excerpt: '日本語の本文',
      thumbnail_url: 'https://a.example/posts/img/fig1.png',
      preview_version: 1,
    })
  })

  it('完了の報告の要約を一覧の抜粋として表示する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, content_html, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', '<p>こんにちは、筆者です。</p>', 0, 'leased', 1800001800000);
    `)

    await call(sqlite, '/2/complete', {
      lang: 'ja',
      summary: '新しい検索基盤により応答時間が半分に短縮された。',
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    const res = await apiRoutes().request('/entries?view=all', undefined, {
      DB: d1(sqlite),
    })
    expect(await res.json()).toMatchObject({
      entries: [
        { id: 2, excerpt: '新しい検索基盤により応答時間が半分に短縮された。' },
      ],
    })
  })

  it('絵文字を含む 120 文字の要約を拒否せずに保存する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', 0, 'leased', 1800001800000);
    `)

    const res = await call(sqlite, '/2/complete', {
      lang: 'ja',
      summary: '🎉'.repeat(120),
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(await res.json()).toEqual({ state: 'done' })
  })

  it('再加工の報告に全文と訳文と要約がなければ既存の値を保持し、抜粋も既存の訳文から作成する', async () => {
    const sqlite = migratedSqlite()
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0);
      INSERT INTO entries (id, feed_id, guid, title, content_html, fulltext_html, title_ja, content_ja_html, summary, created_at, enrich_state, lease_until) VALUES
        (2, 1, 'g2', 'Post 2', '<p>Feed body</p>', '<p>Full body</p>', '投稿', '<p>既存の訳文</p>', '既存の要約', 0, 'leased', 1800001800000);
    `)

    await call(sqlite, '/2/complete', {
      fulltext_html: null,
      lang: 'en',
      title_ja: null,
      content_ja_html: null,
      summary: null,
      embedding: [0.25, ...new Array(255).fill(0)],
    })

    expect(
      sqlite
        .prepare(
          'SELECT fulltext_html, title_ja, content_ja_html, summary, excerpt FROM entries WHERE id = 2',
        )
        .get(),
    ).toEqual({
      fulltext_html: '<p>Full body</p>',
      title_ja: '投稿',
      content_ja_html: '<p>既存の訳文</p>',
      summary: '既存の要約',
      excerpt: '既存の訳文',
    })
  })

  it('失敗した記事は試行回数を 1 増やしエラーを記録して未処理に戻す', async () => {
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

  it('同じリースへの二度目の失敗の報告は無視する', async () => {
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

  it('5 回目の試行が失敗した記事は断念して failed にする', async () => {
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

  it('断念した記事はリースせず、次の記事をリースする', async () => {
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

  it('存在しない記事への報告には 404 を返す', async () => {
    const res = await call(migratedSqlite(), '/99/fail', { error: 'x' })

    expect(res.status).toBe(404)
  })
})

describe('Sarashina API の中継 /api/enrich/sarashina', () => {
  it('API キーを付けて Sarashina の翻訳 API に中継し、応答を返す', async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) =>
      url === 'https://api.sarashina.ai/v1/translate' &&
      new Headers(init.headers).get('Authorization') === 'Bearer sarashina-key'
        ? Response.json({ translated_text: '結果は来週公表される。' })
        : new Response('forbidden', { status: 403 }),
    )

    const res = await enrichRoutes().request(
      '/sarashina/translate',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-token' },
        body: JSON.stringify({
          text: 'The results will be published next week.',
        }),
      },
      {
        DB: d1(migratedSqlite()),
        ENRICH_TOKEN: 'secret-token',
        SARASHINA_API_KEY: 'sarashina-key',
      },
    )

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      translated_text: '結果は来週公表される。',
    })
  })

  it('Sarashina のレート制限の応答は Retry-After を付けたまま返す', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response('{"message":"Too Many Requests"}', {
          status: 429,
          headers: { 'Retry-After': '12' },
        }),
    )

    const res = await enrichRoutes().request(
      '/sarashina/chat/completions',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer secret-token' },
        body: '{}',
      },
      {
        DB: d1(migratedSqlite()),
        ENRICH_TOKEN: 'secret-token',
        SARASHINA_API_KEY: 'sarashina-key',
      },
    )

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('12')
  })

  it('API キーが設定されていなければ 503 を返す', async () => {
    const res = await call(migratedSqlite(), '/sarashina/translate', {
      text: 'Hello',
    })

    expect(res.status).toBe(503)
  })
})
