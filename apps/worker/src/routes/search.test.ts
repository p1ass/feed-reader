import type { DatabaseSync } from 'node:sqlite'
import { EMBEDDING_DIMS } from '@feed-reader/shared/enrich'
import { SearchResult, SimilarEntries } from '@feed-reader/shared/search'
import { beforeEach, describe, expect, it } from 'vitest'
import { fuseRankings } from '../search/rank.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { searchRoutes } from './search.ts'

let sqlite: DatabaseSync

beforeEach(() => {
  sqlite = migratedSqlite()
})

function request(path: string, init?: RequestInit) {
  return searchRoutes().request(path, init, { DB: d1(sqlite) })
}

async function search(q: string, view: string) {
  const res = await request(`/search?${new URLSearchParams({ q, view })}`)
  expect(res.status).toBe(200)
  return SearchResult.parse(await res.json()).hits
}

async function semantic(q: string, vec: number[], view: string) {
  const res = await request('/search/semantic', {
    method: 'POST',
    body: JSON.stringify({ q, vec, view }),
  })
  expect(res.status).toBe(200)
  return SearchResult.parse(await res.json()).hits
}

async function similar(id: number) {
  const res = await request(`/entries/${id}/similar`)
  expect(res.status).toBe(200)
  return SimilarEntries.parse(await res.json())
}

function vec(x: number, y: number) {
  return [x, y, ...new Array<number>(EMBEDDING_DIMS - 2).fill(0)]
}

function addEntry(
  id: number,
  feedId: number,
  title: string,
  body: string,
  publishedAt: number,
  embedding?: number[],
) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, title, content_html, published_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)',
    )
    .run(id, feedId, `g${id}`, title, body, publishedAt)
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

describe('GET /search', () => {
  it('ranks title matches above body matches', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(
      1,
      10,
      'クラスタ運用',
      '<p>本番の Kubernetes を半年動かした。</p>',
      2000,
    )
    addEntry(2, 10, 'Kubernetes 1.40 の新機能', '<p>コンテナの話。</p>', 1000)

    const hits = await search('kubernetes', 'all')

    expect(hits).toMatchObject([{ id: 2 }, { id: 1 }])
  })

  it('requires every term to match', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 'Kubernetes 1.40 の新機能', '<p>コンテナの話。</p>', 1000)
    addEntry(
      2,
      10,
      'クラスタ運用',
      '<p>本番の Kubernetes を半年動かした。</p>',
      2000,
    )

    const hits = await search('Kubernetes 新機能', 'all')

    expect(hits).toMatchObject([{ id: 1 }])
  })

  it('finds terms shorter than a trigram in titles and bodies', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(
      1,
      10,
      'Go 1.30 リリース',
      '<p>ジェネリクスが速くなった。</p>',
      1000,
    )
    addEntry(2, 10, 'パスキー入門', '<p>認証の仕組みを図で説明する。</p>', 2000)

    const inTitle = await search('Go', 'all')
    const inBody = await search('認証', 'all')

    expect(inTitle).toMatchObject([{ id: 1 }])
    expect(inBody).toMatchObject([{ id: 2 }])
  })

  it('treats LIKE wildcards in short terms literally', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, '100% 達成', '<p>進捗の報告。</p>', 1000)
    addEntry(2, 10, 'パスキー入門', '<p>認証の仕組み。</p>', 2000)

    const percent = await search('%', 'all')
    const underscore = await search('_', 'all')

    expect(percent).toMatchObject([{ id: 1 }])
    expect(underscore).toEqual([])
  })

  it('restricts results to the view, title matches first then newest', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 0),
        (11, 'https://b.example/feed', 'B', 0);
    `)
    addEntry(1, 10, 'Kubernetes の新機能', '<p>コンテナ。</p>', 1000)
    addEntry(2, 10, 'クラスタ運用', '<p>本番の運用。</p>', 2000)
    addEntry(3, 11, 'Go の話', '<p>速い。</p>', 4000)
    addEntry(4, 10, '100% 達成', '<p>進捗の報告。</p>', 3000)

    const hits = await search('の', 'feed/10')

    expect(hits).toMatchObject([{ id: 1 }, { id: 4 }, { id: 2 }])
  })

  it('shows the body as escaped text with scripts dropped in the snippet', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(
      1,
      10,
      'XSS',
      '<p>悪い例 &lt;img src=x onerror=alert(1)&gt; と <b>Kubernetes</b> &amp; "quote"</p><script>evil()</script>',
      1000,
    )

    const hits = await search('XSS', 'all')

    expect(hits).toMatchObject([
      {
        id: 1,
        snippet_html:
          '悪い例 &#60;img src=x onerror=alert(1)&#62; と Kubernetes &#38; &#34;quote&#34;',
      },
    ])
  })

  it('highlights the matched term in the body snippet', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(
      1,
      10,
      'クラスタ運用',
      '<p>本番の Kubernetes を半年動かした。</p>',
      1000,
    )

    const hits = await search('kubernetes', 'all')

    expect(hits).toMatchObject([
      {
        id: 1,
        snippet_html: '本番の <mark>Kubernetes</mark> を半年動かした。',
      },
    ])
  })
})

describe('POST /search/semantic', () => {
  it('ranks by cosine and drops hits below the minimum similarity', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, '近い記事', '<p>a</p>', 1000, vec(1, 0))
    addEntry(2, 10, 'やや近い記事', '<p>b</p>', 2000, vec(0.6, 0.8))
    addEntry(3, 10, '遠い記事', '<p>c</p>', 3000, vec(0.34, 0.94))

    const hits = await semantic('無関係な語', vec(1, 0), 'all')

    expect(hits).toMatchObject([{ id: 1 }, { id: 2 }])
  })

  it('puts an entry found by both keyword and meaning above entries found by only one', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, 'マンション価格', '<p>a</p>', 1000, vec(0.98, 0.2))
    addEntry(2, 10, '住宅の話', '<p>b</p>', 2000, vec(1, 0))
    addEntry(3, 10, '埋め込みのない記事', '<p>マンション</p>', 3000)

    const hits = await semantic('マンション', vec(1, 0), 'all')

    expect(hits).toMatchObject([{ id: 1 }, { id: 2 }, { id: 3 }])
  })

  it('applies the view to both the keyword and the semantic ranking', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (10, 'https://a.example/feed', 'A', 0),
        (11, 'https://b.example/feed', 'B', 0);
    `)
    addEntry(1, 10, 'マンション価格', '<p>a</p>', 1000, vec(1, 0))
    addEntry(2, 11, 'マンション管理', '<p>b</p>', 2000, vec(1, 0))

    const hits = await semantic('マンション', vec(1, 0), 'feed/11')

    expect(hits).toMatchObject([{ id: 2 }])
  })
})

describe('fuseRankings', () => {
  it('puts items ranked by both lists first', () => {
    expect(
      fuseRankings([
        ['a', 'b', 'c'],
        ['c', 'd'],
      ]),
    ).toEqual(['c', 'a', 'b', 'd'])
  })
})

describe('GET /entries/:id/similar', () => {
  it('lists near-identical entries as duplicates rather than related', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, '元の記事', '<p>a</p>', 1000, vec(1, 0))
    addEntry(2, 10, '同じ話題の別記事', '<p>b</p>', 2000, vec(0.97, 0.243))
    addEntry(3, 10, '関連する記事', '<p>c</p>', 3000, vec(0.866, 0.5))

    const { duplicates, related } = await similar(1)

    expect(duplicates).toMatchObject([{ id: 2 }])
    expect(related).toMatchObject([{ id: 3 }])
  })

  it('lists the five closest other entries as related, closest first', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, '元の記事', '<p>a</p>', 1000, vec(1, 0))
    addEntry(10, 10, '関連 30度', '<p>c</p>', 1000, vec(0.866, 0.5))
    addEntry(11, 10, '関連 35度', '<p>c</p>', 1000, vec(0.819, 0.574))
    addEntry(12, 10, '関連 40度', '<p>c</p>', 1000, vec(0.766, 0.643))
    addEntry(13, 10, '関連 45度', '<p>c</p>', 1000, vec(0.71, 0.7))
    addEntry(14, 10, '関連 50度', '<p>c</p>', 1000, vec(0.643, 0.766))
    addEntry(15, 10, '関連 55度', '<p>c</p>', 1000, vec(0.574, 0.819))

    const { related } = await similar(1)

    expect(related).toMatchObject([
      { id: 10, score: expect.closeTo(0.866, 5) },
      { id: 11 },
      { id: 12 },
      { id: 13 },
      { id: 14 },
    ])
  })

  it('returns nothing for an entry without an embedding', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (10, 'https://a.example/feed', 'A', 0)",
    )
    addEntry(1, 10, '関連する記事', '<p>a</p>', 1000, vec(1, 0))
    addEntry(30, 10, '未処理', '<p>e</p>', 2000)

    expect(await similar(30)).toEqual({ related: [], duplicates: [] })
  })
})
