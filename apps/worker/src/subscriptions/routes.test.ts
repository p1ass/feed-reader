import type { DatabaseSync } from 'node:sqlite'
import { Discovery, SubscribeResult } from '@feed-reader/shared/subscriptions'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRoutes } from '../api.ts'
import { d1, migratedSqlite } from '../testing/d1.ts'

const UA = 'test-reader/1.0 (+https://example.test)'
const NOW = 1_800_000_000_000

let sqlite: DatabaseSync
let app: ReturnType<typeof apiRoutes>
let site: Record<string, () => Response>
let requested: string[]
let rendered: Record<string, string>

const html = (head: string) =>
  new Response(
    `<!doctype html><html><head>${head}</head><body></body></html>`,
    {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    },
  )

const atom = (title: string) =>
  new Response(
    `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>${title}</title></feed>`,
    { headers: { 'Content-Type': 'application/atom+xml' } },
  )

beforeEach(() => {
  sqlite = migratedSqlite()
  site = {}
  requested = []
  rendered = {}
  vi.stubGlobal('fetch', async (input: URL | string) => {
    const url = String(input)
    requested.push(url)
    return site[url]?.() ?? new Response('not found', { status: 404 })
  })
  app = apiRoutes({
    now: () => NOW,
    render: async url => ({
      status: 200,
      url,
      html: rendered[url] ?? '',
      fragments: [],
    }),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function request(path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite), USER_AGENT: UA })
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

async function discover(url: string) {
  const res = await request('/subscriptions/discover', send('POST', { url }))
  expect(res.status).toBe(200)
  return Discovery.parse(await res.json())
}

async function subscribe(
  url: string,
  folder: unknown = { kind: 'none' },
  source = 'feed',
) {
  const res = await request('/feeds', send('POST', { url, source, folder }))
  return { status: res.status, body: SubscribeResult.parse(await res.json()) }
}

const count = (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n

describe('URL からのフィード検索 POST /subscriptions/discover', () => {
  it('ページの相対 alternate リンクをページの URL 基準で解決し、取得できたフィードとして返す', async () => {
    site['https://blog.example/posts/'] = () =>
      html(
        '<link rel="alternate" type="application/atom+xml" title="Blog" href="feed.atom?lang=ja&amp;full=1">',
      )
    site['https://blog.example/posts/feed.atom?lang=ja&full=1'] = () =>
      atom('Example Blog')

    expect(await discover('https://blog.example/posts/')).toEqual({
      kind: 'feed',
      feed: {
        url: 'https://blog.example/posts/feed.atom?lang=ja&full=1',
        title: 'Example Blog',
        subscribed: null,
      },
    })
  })

  it('alternate フィードが複数あるときはすべてを候補として返し、購読済みのものにはフィード ID を付ける', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (7, 'https://blog.example/comments/feed', 'Comments', 0)",
    )
    site['https://blog.example/'] = () =>
      html(`
        <link rel="stylesheet" href="/style.css">
        <link rel="alternate" type="application/rss+xml" title="記事" href="/feed">
        <link rel="alternate" type="application/rss+xml" title="Blog &raquo; コメント" href="https://blog.example/comments/feed">
        <link rel="alternate" type="text/html" hreflang="en" href="/en/">`)

    expect(await discover('https://blog.example/')).toEqual({
      kind: 'candidates',
      candidates: [
        { url: 'https://blog.example/feed', title: '記事', subscribed: null },
        {
          url: 'https://blog.example/comments/feed',
          title: 'Blog » コメント',
          subscribed: 7,
        },
      ],
    })
  })

  it('ページがフィードを宣言していないときは一般的なフィードのパスを試して見つかったものを返す', async () => {
    site['https://blog.example/about'] = () => html('<title>About</title>')
    site['https://blog.example/index.xml'] = () => atom('Hugo Blog')

    expect(await discover('https://blog.example/about')).toMatchObject({
      kind: 'feed',
      feed: { url: 'https://blog.example/index.xml', title: 'Hugo Blog' },
    })
  })

  it('ページも一般的なパスもフィードでないときは見つからなかったと返す', async () => {
    site['https://plain.example/'] = () => html('<title>Plain</title>')

    expect(await discover('https://plain.example/')).toEqual({
      kind: 'not-found',
      url: 'https://plain.example/',
    })
  })

  it('robots.txt で巡回が禁止されたサイトのフィードも見つける', async () => {
    site['https://news.example/robots.txt'] = () =>
      new Response('User-agent: *\nDisallow: /')
    site['https://news.example/rss/search?q=a'] = () => atom('検索結果')

    expect(await discover('https://news.example/rss/search?q=a')).toEqual({
      kind: 'feed',
      feed: {
        url: 'https://news.example/rss/search?q=a',
        title: '検索結果',
        subscribed: null,
      },
    })
  })

  it('一般的なパスのフィードに記事が 1 件もなければ、記事を抽出できたページのほうを返す', async () => {
    site['https://research.example/report/'] = () =>
      html(`<title>レポート</title></head><body><ul>
        <li><a href="/r/3"><h3>三番目に公開した記事</h3></a></li>
        <li><a href="/r/2"><h3>二番目に公開した記事</h3></a></li>
        <li><a href="/r/1"><h3>最初に公開した記事</h3></a></li></ul>`)
    site['https://research.example/feed'] = () => atom('空のフィード')

    expect(await discover('https://research.example/report/')).toMatchObject({
      kind: 'page',
      page: { url: 'https://research.example/report/' },
    })
  })

  it('フィードがないページは、抽出した記事を添えてページとして返す', async () => {
    site['https://research.example/usa/'] = () =>
      html(`<title>米国の調査</title></head><body><ul>
        <li><a href="/r/3">2027年の米国経済見通し 2026年12月24日</a></li>
        <li><a href="/r/2"><h3>金融政策モニターの解説</h3>2026-12-22</a></li>
        <li><a href="/r/1"><h3>州会社法の改正案の解説</h3></a></li></ul>`)

    expect(await discover('https://research.example/usa/')).toEqual({
      kind: 'page',
      page: {
        url: 'https://research.example/usa/',
        title: '米国の調査',
        subscribed: null,
      },
      source: 'page',
      entries: [
        {
          title: '2027年の米国経済見通し 2026年12月24日',
          published_at: Date.UTC(2026, 11, 24),
        },
        {
          title: '金融政策モニターの解説',
          published_at: Date.UTC(2026, 11, 22),
        },
        { title: '州会社法の改正案の解説', published_at: null },
      ],
    })
  })

  it('取得した HTML に記事がなければ、ブラウザで描画したページから記事を抽出する', async () => {
    site['https://asset.example/weekly/'] = () => html('<title>週報</title>')
    rendered['https://asset.example/weekly/'] =
      `<html><head><title>週報</title></head><body><ul>
        <li><a href="/w/3"><h3>12 月 21 日号の投資環境</h3></a></li>
        <li><a href="/w/2"><h3>12 月 14 日号の投資環境</h3></a></li>
        <li><a href="/w/1"><h3>12 月 7 日号の投資環境</h3></a></li></ul></body></html>`

    expect(await discover('https://asset.example/weekly/')).toEqual({
      kind: 'page',
      page: {
        url: 'https://asset.example/weekly/',
        title: '週報',
        subscribed: null,
      },
      source: 'rendered-page',
      entries: [
        { title: '12 月 21 日号の投資環境', published_at: null },
        { title: '12 月 14 日号の投資環境', published_at: null },
        { title: '12 月 7 日号の投資環境', published_at: null },
      ],
    })
  })

  it('日付のないリンクしかないページが記事の一覧の JSON を参照していれば、JSON の記事を返す', async () => {
    site['https://asset.example/insights/'] = () =>
      html(`<title>Insights</title></head><body>
        <div data-comp-prop-url="/api/list.model.json?v=123"></div><ul>
        <li><a href="/bios/a"><h3>チーフ・ストラテジストの経歴</h3></a></li>
        <li><a href="/bios/b"><h3>シニア・ストラテジストの経歴</h3></a></li>
        <li><a href="/bios/c"><h3>マーケット・アナリストの経歴</h3></a></li></ul>`)
    site['https://asset.example/api/list.model.json'] = () =>
      Response.json({
        headline: 'Market Insights',
        pages: [
          { title: '米国株式', url: '/v/3', displayDate: '2026/11/12' },
          { title: '日本株式', url: '/v/2', displayDate: '2026/11/06' },
          { title: '債券', url: '/v/1', displayDate: '2026/10/23' },
        ],
      })

    expect(await discover('https://asset.example/insights/')).toEqual({
      kind: 'page',
      page: {
        url: 'https://asset.example/api/list.model.json',
        title: 'Market Insights',
        subscribed: null,
      },
      source: 'page',
      entries: [
        { title: '米国株式', published_at: Date.UTC(2026, 10, 12) },
        { title: '日本株式', published_at: Date.UTC(2026, 10, 6) },
        { title: '債券', published_at: Date.UTC(2026, 9, 23) },
      ],
    })
  })

  it('日付のないメニューしか抽出できないページは、ブラウザで描画して現れた日付のある記事を返す', async () => {
    const menu =
      '<ul><li><a href="/banking">Investment Banking</a></li><li><a href="/wealth">Wealth Management</a></li><li><a href="/research">Investment Research</a></li><li><a href="/careers">Careers and Benefits</a></li></ul>'
    site['https://bank.example/reports'] = () =>
      html(`<title>Reports</title></head><body>${menu}`)
    rendered['https://bank.example/reports'] =
      `<html><head><title>Reports</title></head><body>${menu}<section>
        <a href="/r/3"><h3>2026: 3 Themes in Charts</h3><p>Dec 18, 2026</p></a>
        <a href="/r/2"><h3>Election Reflections</h3><p>Dec 14, 2026</p></a>
        <a href="/r/1"><h3>Global Macro Outlook</h3><p>Nov 16, 2026</p></a></section></body></html>`

    expect(await discover('https://bank.example/reports')).toMatchObject({
      kind: 'page',
      source: 'rendered-page',
      entries: [
        { title: '2026: 3 Themes in Charts' },
        { title: 'Election Reflections' },
        { title: 'Global Macro Outlook' },
      ],
    })
  })

  it('描画しても日付のある記事が現れなければ、描画せずに抽出できた一覧を返す', async () => {
    const listing =
      '<ul><li><a href="/l/3">The Elephant in the Market</a></li><li><a href="/l/2">The Concentration Game</a></li><li><a href="/l/1">Worth Its Weight in Gold</a></li></ul>'
    site['https://fund.example/library'] = () =>
      html(`<title>Library</title></head><body>${listing}`)
    rendered['https://fund.example/library'] =
      `<html><body>${listing}</body></html>`

    expect(await discover('https://fund.example/library')).toMatchObject({
      kind: 'page',
      source: 'page',
      entries: [
        { title: 'The Elephant in the Market' },
        { title: 'The Concentration Game' },
        { title: 'Worth Its Weight in Gold' },
      ],
    })
  })

  it('アクセスを拒否したサイトは、ブラウザで開かずに取得の失敗を返す', async () => {
    site['https://blocked.example/news/'] = () =>
      new Response('forbidden', { status: 403 })
    rendered['https://blocked.example/news/'] =
      '<ul><li><a href="/3">三番目に公開した記事</a></li><li><a href="/2">二番目に公開した記事</a></li><li><a href="/1">最初に公開した記事</a></li></ul>'

    expect(await discover('https://blocked.example/news/')).toEqual({
      kind: 'fetch-error',
      url: 'https://blocked.example/news/',
      message: 'HTTP 403',
    })
  })

  it.each([
    'file:///etc/passwd',
    'javascript:alert(1)',
    'ftp://example.com/feed',
    'not a url',
  ])('%s は何も取得せずに不正な URL として拒否する', async url => {
    expect(await discover(url)).toMatchObject({ kind: 'invalid-url' })
    expect(requested).toEqual([])
  })
})

describe('フィードの購読 POST /feeds', () => {
  it('新しいフォルダを作成してフィードを保存し、取得した記事も保存する', async () => {
    site['https://blog.example/feed.atom'] = () =>
      new Response(
        `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Example Blog</title>
<entry><id>a</id><title>a</title><updated>2027-01-01T00:00:00Z</updated></entry>
<entry><id>b</id><title>b</title><updated>2027-01-01T00:00:00Z</updated></entry>
</feed>`,
        { headers: { 'Content-Type': 'application/atom+xml' } },
      )

    const { status, body } = await subscribe('https://blog.example/feed.atom', {
      kind: 'new',
      name: 'Blogs',
    })

    expect(status).toBe(201)
    expect(body.kind).toBe('subscribed')
    const feed = sqlite
      .prepare(
        `SELECT f.title, f.last_fetch_status, f.next_fetch_at > ? AS scheduled, d.name AS folder,
          (SELECT count(*) FROM entries WHERE feed_id = f.id) AS entries
        FROM feeds f JOIN folders d ON d.id = f.folder_id WHERE f.url = ?`,
      )
      .get(NOW, 'https://blog.example/feed.atom')
    expect(feed).toEqual({
      title: 'Example Blog',
      last_fetch_status: 'ok',
      scheduled: 1,
      folder: 'Blogs',
      entries: 2,
    })
  })

  it('ページを購読すると掲載済みの記事は既読で保存し、その後に載った記事だけを未読で届ける', async () => {
    const listed = [
      '<li><a href="/r/3"><h3>三番目に公開した記事</h3></a></li>',
      '<li><a href="/r/2"><h3>二番目に公開した記事</h3></a></li>',
      '<li><a href="/r/1"><h3>最初に公開した記事</h3></a></li>',
    ]
    site['https://research.example/usa/'] = () =>
      html(`<title>調査</title></head><body><ul>${listed.join('')}</ul>`)
    const { body } = await subscribe(
      'https://research.example/usa/',
      { kind: 'none' },
      'page',
    )
    listed.unshift('<li><a href="/r/4"><h3>購読後に公開した記事</h3></a></li>')

    await request('/feeds/1/refetch', send('POST'))

    expect(body).toEqual({ kind: 'subscribed', feed_id: 1 })
    expect(
      sqlite
        .prepare(
          `SELECT e.title, s.read_at IS NOT NULL AS read FROM entries e
          LEFT JOIN entry_states s ON s.entry_id = e.id ORDER BY e.url`,
        )
        .all(),
    ).toEqual([
      { title: '最初に公開した記事', read: 1 },
      { title: '二番目に公開した記事', read: 1 },
      { title: '三番目に公開した記事', read: 1 },
      { title: '購読後に公開した記事', read: 0 },
    ])
  })

  it('JSON の一覧で、同じ URL のまま公開日が新しくなった記事を未読の新着として届ける', async () => {
    const listing = (guideDate: string) => () =>
      Response.json({
        pages: [
          { title: 'Guide to the Markets', url: '/guide/', date: guideDate },
          { title: '米国株式', url: '/v/2', date: '2026/11/12' },
          { title: '日本株式', url: '/v/1', date: '2026/11/06' },
        ],
      })
    site['https://asset.example/list.json'] = listing('2026/10/14')
    await subscribe('https://asset.example/list.json', { kind: 'none' }, 'page')
    await request('/feeds/1/refetch', send('POST'))
    site['https://asset.example/list.json'] = listing('2027/01/08')

    await request('/feeds/1/refetch', send('POST'))

    expect(
      sqlite
        .prepare(
          `SELECT e.title, e.url, date(e.published_at / 1000, 'unixepoch') AS published, s.read_at IS NOT NULL AS read
          FROM entries e LEFT JOIN entry_states s ON s.entry_id = e.id ORDER BY e.published_at`,
        )
        .all(),
    ).toEqual([
      {
        title: 'Guide to the Markets',
        url: 'https://asset.example/guide/',
        published: '2026-10-14',
        read: 1,
      },
      {
        title: '日本株式',
        url: 'https://asset.example/v/1',
        published: '2026-11-06',
        read: 1,
      },
      {
        title: '米国株式',
        url: 'https://asset.example/v/2',
        published: '2026-11-12',
        read: 1,
      },
      {
        title: 'Guide to the Markets',
        url: 'https://asset.example/guide/',
        published: '2027-01-08',
        read: 0,
      },
    ])
  })

  it('ブラウザで描画するページを購読すると、再取得でも描画したページから新しい記事を届ける', async () => {
    const listed = [
      '<li><a href="/w/3"><h3>三番目に公開した記事</h3></a></li>',
      '<li><a href="/w/2"><h3>二番目に公開した記事</h3></a></li>',
      '<li><a href="/w/1"><h3>最初に公開した記事</h3></a></li>',
    ]
    rendered['https://asset.example/weekly/'] = `<ul>${listed.join('')}</ul>`
    await subscribe(
      'https://asset.example/weekly/',
      { kind: 'none' },
      'rendered-page',
    )
    rendered['https://asset.example/weekly/'] =
      `<ul><li><a href="/w/4"><h3>購読後に公開した記事</h3></a></li>${listed.join('')}</ul>`

    await request('/feeds/1/refetch', send('POST'))

    expect(
      sqlite
        .prepare(
          `SELECT e.title FROM entries e LEFT JOIN entry_states s ON s.entry_id = e.id
          WHERE s.read_at IS NULL`,
        )
        .all(),
    ).toEqual([{ title: '購読後に公開した記事' }])
  })

  it('購読済みの URL は 409 で拒否し、既存のフィードを返す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (3, 'https://blog.example/feed.atom', 'Existing', 0)",
    )

    expect(await subscribe('https://blog.example/feed.atom')).toEqual({
      status: 409,
      body: { kind: 'duplicate', feed_id: 3, title: 'Existing' },
    })
    expect(count('SELECT count(*) AS n FROM feeds')).toBe(1)
  })

  it('フィードでない URL ではフィードもフォルダも保存しない', async () => {
    site['https://blog.example/'] = () => html('<title>Blog</title>')

    expect(
      await subscribe('https://blog.example/', { kind: 'new', name: 'X' }),
    ).toEqual({
      status: 422,
      body: { kind: 'not-found', url: 'https://blog.example/' },
    })
    expect(count('SELECT count(*) AS n FROM feeds')).toBe(0)
    expect(count('SELECT count(*) AS n FROM folders')).toBe(0)
  })
})

describe('購読の解除 DELETE /feeds/:id', () => {
  it('フィードと一緒に削除された記事の件数を返す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://f1.example/feed', 'F1', 0);
      INSERT INTO entries (id, feed_id, guid, title, created_at) VALUES
        (10, 1, 'g10', 't', 0), (11, 1, 'g11', 't', 0), (12, 1, 'g12', 't', 0);
    `)

    const res = await request('/feeds/1', send('DELETE'))

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ removed_entries: 3 })
  })

  it('解除したフィードの行を関連するすべてのテーブルから削除し、ほかのフィードの行は残す', async () => {
    sqlite.exec(`
      INSERT INTO feeds (id, url, title, created_at) VALUES
        (1, 'https://f1.example/feed', 'F1', 0),
        (2, 'https://f2.example/feed', 'F2', 0);
      INSERT INTO feed_icons (feed_id, fetched_at, failed) VALUES (1, 0, 1), (2, 0, 1);
      INSERT INTO entries (id, feed_id, guid, title, content_html, created_at) VALUES
        (10, 1, 'g10', 'trigram title', '<p>body</p>', 0),
        (20, 2, 'g20', 'trigram title', '<p>body</p>', 0);
      INSERT INTO entry_states (entry_id, read_at, starred_at) VALUES (10, 1, 1), (20, 1, 1);
      INSERT INTO read_events (entry_id, kind, at) VALUES (10, 'open', 1), (20, 'open', 1);
      INSERT INTO entry_embeddings (entry_id, dims, vec) VALUES (10, 1, zeroblob(4)), (20, 1, zeroblob(4));
    `)

    await request('/feeds/1', send('DELETE'))

    expect(sqlite.prepare('SELECT id FROM feeds').all()).toEqual([{ id: 2 }])
    expect(sqlite.prepare('SELECT feed_id FROM feed_icons').all()).toEqual([
      { feed_id: 2 },
    ])
    expect(sqlite.prepare('SELECT id FROM entries').all()).toEqual([{ id: 20 }])
    expect(sqlite.prepare('SELECT entry_id FROM entry_states').all()).toEqual([
      { entry_id: 20 },
    ])
    expect(sqlite.prepare('SELECT entry_id FROM read_events').all()).toEqual([
      { entry_id: 20 },
    ])
    expect(
      sqlite.prepare('SELECT entry_id FROM entry_embeddings').all(),
    ).toEqual([{ entry_id: 20 }])
    expect(sqlite.prepare('SELECT rowid FROM entries_fts').all()).toEqual([
      { rowid: 20 },
    ])
  })
})

describe('フィードのフォルダ移動 PATCH /feeds/:id', () => {
  it('既存のフォルダを指定するとフィードをそのフォルダに移動する', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'existing', id: 2 } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: 2 })
  })

  it('新しいフォルダ名を指定すると既存のフォルダの後ろにフォルダを作成してフィードを移動する', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'new', name: 'Later' } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite
        .prepare(
          'SELECT d.name, d.position FROM feeds f JOIN folders d ON d.id = f.folder_id WHERE f.id = 5',
        )
        .get(),
    ).toEqual({ name: 'Later', position: 2 })
  })

  it('フォルダなしを指定するとフィードをフォルダから外す', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'none' } }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: null })
  })

  it('存在しないフォルダを指定すると 404 を返し、フィードは元のフォルダに残す', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'existing', id: 99 } }),
    )

    expect(res.status).toBe(404)
    expect(
      sqlite.prepare('SELECT folder_id FROM feeds WHERE id = 5').get(),
    ).toEqual({ folder_id: 1 })
  })
})

describe('フィードの改名 PUT /feeds/:id/title', () => {
  it('変更した名前を、次の巡回の後も保持する', async () => {
    site['https://a.example/feed'] = () => atom('配信元の名前')
    await subscribe('https://a.example/feed')

    const res = await request(
      '/feeds/1/title',
      send('PUT', { title: '  UBS CIO レポート ' }),
    )
    await request('/feeds/1/refetch', send('POST'))

    expect(res.status).toBe(204)
    expect(sqlite.prepare('SELECT title FROM feeds').all()).toEqual([
      { title: 'UBS CIO レポート' },
    ])
  })

  it('空白だけの名前は 400 で拒否し、元の名前を残す', async () => {
    sqlite.exec(
      "INSERT INTO feeds (id, url, title, created_at) VALUES (1, 'https://a.example/feed', 'A', 0)",
    )

    const res = await request('/feeds/1/title', send('PUT', { title: '  ' }))

    expect(res.status).toBe(400)
    expect(sqlite.prepare('SELECT title FROM feeds').all()).toEqual([
      { title: 'A' },
    ])
  })

  it('存在しないフィードには 404 を返す', async () => {
    const res = await request('/feeds/9/title', send('PUT', { title: 'A' }))

    expect(res.status).toBe(404)
  })
})

describe('フォルダの改名 PATCH /folders/:id', () => {
  it('フォルダ名を変更する', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0)",
    )

    const res = await request(
      '/folders/1',
      send('PATCH', { name: 'Programming' }),
    )

    expect(res.status).toBe(200)
    expect(
      sqlite.prepare('SELECT name FROM folders WHERE id = 1').get(),
    ).toEqual({ name: 'Programming' })
  })

  it('ほかのフォルダが使っている名前には 409 を返し、元の名前を残す', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1)",
    )

    const res = await request('/folders/1', send('PATCH', { name: 'News' }))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'name-taken' })
    expect(
      sqlite.prepare('SELECT name FROM folders WHERE id = 1').get(),
    ).toEqual({ name: 'Tech' })
  })
})

describe('フォルダの削除 DELETE /folders/:id', () => {
  it('空のフォルダを削除する', async () => {
    sqlite.exec(
      "INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1)",
    )

    const res = await request('/folders/2', send('DELETE'))

    expect(res.status).toBe(204)
    expect(sqlite.prepare('SELECT id FROM folders').all()).toEqual([{ id: 1 }])
  })

  it('フィードが入っているフォルダは削除せず 409 を返す', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)

    const res = await request('/folders/1', send('DELETE'))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'not-empty' })
    expect(sqlite.prepare('SELECT id FROM folders').all()).toEqual([{ id: 1 }])
  })
})

describe('フォルダの並び替え PUT /folders/order', () => {
  async function treeFolderNames() {
    const res = await apiRoutes().request('/tree', undefined, {
      DB: d1(sqlite),
    })
    const tree = (await res.json()) as { folders: { name: string }[] }
    return tree.folders.map(folder => folder.name)
  }

  it('指定した順序を保存し、ツリーのフォルダがその順序で返る', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1), (3, 'Blog', 2);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [3, 1, 2] }))

    expect(res.status).toBe(204)
    expect(await treeFolderNames()).toEqual(['Blog', 'Tech', 'News'])
  })

  it('同じ順序を 2 回送っても結果は変わらない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    await request('/folders/order', send('PUT', { ids: [2, 1] }))
    const res = await request('/folders/order', send('PUT', { ids: [2, 1] }))

    expect(res.status).toBe(204)
    expect(await treeFolderNames()).toEqual(['News', 'Tech'])
  })

  it('既存のフォルダが欠けた一覧は拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1), (3, 'Blog', 2);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [3, 1] }))

    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ kind: 'folders-changed' })
    expect(await treeFolderNames()).toEqual(['Tech', 'News', 'Blog'])
  })

  it('存在しないフォルダを含む一覧は件数が合っていても拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [2, 99] }))

    expect(res.status).toBe(409)
    expect(await treeFolderNames()).toEqual(['Tech', 'News'])
  })

  it('全フォルダを含んでいても重複のある一覧は拒否し、順序を変更しない', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    `)

    const res = await request('/folders/order', send('PUT', { ids: [2, 1, 1] }))

    expect(res.status).toBe(409)
    expect(await treeFolderNames()).toEqual(['Tech', 'News'])
  })

  it('並び替えた後に作成したフォルダは末尾に並ぶ', async () => {
    sqlite.exec(`
      INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
      INSERT INTO feeds (id, folder_id, url, title, created_at) VALUES (5, 1, 'https://a.example/feed', 'A', 0);
    `)
    await request('/folders/order', send('PUT', { ids: [2, 1] }))

    await request(
      '/feeds/5',
      send('PATCH', { folder: { kind: 'new', name: 'Later' } }),
    )

    expect(await treeFolderNames()).toEqual(['News', 'Tech', 'Later'])
  })
})
