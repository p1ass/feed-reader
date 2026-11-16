import type { DatabaseSync } from 'node:sqlite'
import { EMBEDDING_DIMS } from '@feed-reader/shared/enrich'
import { SearchResult, SimilarEntries } from '@feed-reader/shared/search'
import { beforeEach, describe, expect, it } from 'vitest'
import { fuseRankings } from '../search/rank.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { searchRoutes } from './search.ts'

let sqlite: DatabaseSync
const app = searchRoutes()

function request(path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite) })
}

async function search(q: string, view = 'all') {
  const res = await request(`/search?${new URLSearchParams({ q, view })}`)
  expect(res.status).toBe(200)
  return SearchResult.parse(await res.json()).hits
}

async function semantic(q: string, vec: number[], view?: string) {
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

function unitAt(degrees: number) {
  const v = new Array<number>(EMBEDDING_DIMS).fill(0)
  v[0] = Math.cos((degrees * Math.PI) / 180)
  v[1] = Math.sin((degrees * Math.PI) / 180)
  return v
}

function cosineToAngle(cos: number) {
  return (Math.acos(cos) * 180) / Math.PI
}

function addEntry(
  id: number,
  feedId: number,
  title: string,
  body: string,
  embedding?: number[],
) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, title, content_html, published_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0)',
    )
    .run(id, feedId, `g${id}`, title, body, id * 1000)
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

const ids = (hits: { id: number }[]) => hits.map(h => h.id)

beforeEach(() => {
  sqlite = migratedSqlite()
  sqlite.exec(`
    INSERT INTO feeds (id, url, title, created_at) VALUES
      (10, 'https://a.example/feed', 'A', 0),
      (11, 'https://b.example/feed', 'B', 0);
  `)
})

describe('GET /search', () => {
  beforeEach(() => {
    addEntry(1, 10, 'Kubernetes 1.40 の新機能', '<p>コンテナの話。</p>')
    addEntry(2, 10, 'クラスタ運用', '<p>本番の Kubernetes を半年動かした。</p>')
    addEntry(3, 11, 'Go 1.30 リリース', '<p>ジェネリクスが速くなった。</p>')
    addEntry(4, 11, 'パスキー入門', '<p>認証の仕組みを図で説明する。</p>')
    addEntry(5, 10, '100% 達成', '<p>進捗の報告。</p>')
  })

  it('ranks title matches above body matches', async () => {
    expect(ids(await search('kubernetes'))).toEqual([1, 2])
  })

  it('requires every term to match', async () => {
    expect(ids(await search('Kubernetes 新機能'))).toEqual([1])
  })

  it('finds terms shorter than a trigram', async () => {
    expect(ids(await search('Go'))).toEqual([3])
    expect(ids(await search('認証'))).toEqual([4])
  })

  it('treats LIKE wildcards in short terms literally', async () => {
    expect(ids(await search('%'))).toEqual([5])
    expect(ids(await search('_'))).toEqual([])
  })

  it('restricts results to the view, title matches first then newest', async () => {
    expect(ids(await search('の', 'feed/10'))).toEqual([1, 5, 2])
  })

  it('highlights the match in an escaped body snippet', async () => {
    addEntry(
      6,
      10,
      'XSS',
      '<p>悪い例 &lt;img src=x onerror=alert(1)&gt; と <b>Kubernetes</b> &amp; "quote"</p><script>evil()</script>',
    )
    const [hit] = await search('XSS')
    const snippet = hit?.snippet_html ?? ''
    expect(snippet).toContain('&#60;img src=x onerror=alert(1)&#62;')
    expect(snippet).toContain('&#38;')
    expect(snippet).not.toContain('evil')
    expect(snippet.replace(/<\/?mark>/g, '')).not.toMatch(/[<>"]/)
    const bodyMatch = (await search('kubernetes')).find(h => h.id === 2)
    expect(bodyMatch?.snippet_html).toBe(
      '本番の <mark>Kubernetes</mark> を半年動かした。',
    )
  })

  it('rejects an empty query', async () => {
    expect((await request('/search?q=%20')).status).toBe(400)
  })
})

describe('POST /search/semantic', () => {
  beforeEach(() => {
    addEntry(1, 10, '近い記事', '<p>a</p>', unitAt(0))
    addEntry(2, 10, 'やや近い記事', '<p>b</p>', unitAt(cosineToAngle(0.6)))
    addEntry(3, 11, '遠い記事', '<p>c</p>', unitAt(cosineToAngle(0.34)))
    addEntry(4, 11, 'キーワードだけ合う記事', '<p>マンション</p>', unitAt(90))
    addEntry(5, 11, '埋め込みのない記事', '<p>マンション</p>')
  })

  it('ranks by cosine and drops hits below sem_min', async () => {
    expect(ids(await semantic('無関係な語', unitAt(0)))).toEqual([1, 2])
  })

  it('merges keyword and semantic rankings with RRF', async () => {
    addEntry(6, 10, 'マンション価格の記事', '<p>d</p>', unitAt(10))
    const hits = await semantic('マンション', unitAt(0))
    expect(ids(hits)[0]).toBe(6)
    expect(new Set(ids(hits))).toEqual(new Set([1, 2, 4, 5, 6]))
  })

  it('applies the view to both rankings', async () => {
    const hits = await semantic('マンション', unitAt(0), 'feed/11')
    expect(new Set(ids(hits))).toEqual(new Set([4, 5]))
  })

  it('rejects a vector of the wrong length', async () => {
    const res = await request('/search/semantic', {
      method: 'POST',
      body: JSON.stringify({ q: 'x', vec: unitAt(0).slice(1) }),
    })
    expect(res.status).toBe(400)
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
  beforeEach(() => {
    addEntry(1, 10, '元の記事', '<p>a</p>', unitAt(0))
    addEntry(2, 11, '同じ話題の別記事', '<p>b</p>', unitAt(cosineToAngle(0.97)))
    for (let i = 0; i < 6; i++) {
      addEntry(10 + i, 10, `関連 ${i}`, '<p>c</p>', unitAt(30 + i * 5))
    }
    addEntry(20, 11, '無関係', '<p>d</p>', unitAt(80))
  })

  it('returns the closest entries without the entry itself', async () => {
    const { related, duplicates } = await similar(1)
    expect(ids(duplicates)).toEqual([2])
    expect(ids(related)).toEqual([10, 11, 12, 13, 14])
    expect(related[0]?.score).toBeCloseTo(Math.cos(Math.PI / 6), 5)
  })

  it('returns nothing for an entry without an embedding', async () => {
    addEntry(30, 10, '未処理', '<p>e</p>')
    expect(await similar(30)).toEqual({ related: [], duplicates: [] })
  })
})
