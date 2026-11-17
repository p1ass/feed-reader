import type { DatabaseSync } from 'node:sqlite'
import {
  EntryDetail,
  EntryPage,
  EntryState,
  FolderTree,
} from '@feed-reader/shared/reader'
import { beforeEach, describe, expect, it } from 'vitest'
import { d1, migratedSqlite } from '../testing/d1.ts'
import { readerRoutes } from './reader.ts'

let sqlite: DatabaseSync
let clock: number
let app: ReturnType<typeof readerRoutes>

function request(path: string, init?: RequestInit) {
  return app.request(path, init, { DB: d1(sqlite) })
}

async function json(path: string, init?: RequestInit) {
  const res = await request(path, init)
  expect(res.status).toBe(200)
  return res.json()
}

const send = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
})

async function page(query: string) {
  return EntryPage.parse(await json(`/entries?${query}`))
}

function addEntry(
  id: number,
  feedId: number,
  publishedAt: number | null,
  createdAt = 0,
) {
  sqlite
    .prepare(
      'INSERT INTO entries (id, feed_id, guid, title, url, published_at, content_html, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      id,
      feedId,
      `g${id}`,
      `title ${id}`,
      `https://example.com/${id}`,
      publishedAt,
      `<p>${id}</p>`,
      createdAt,
    )
}

beforeEach(() => {
  sqlite = migratedSqlite()
  sqlite.exec(`
    INSERT INTO folders (id, name, position) VALUES (1, 'Tech', 0), (2, 'News', 1);
    INSERT INTO feeds (id, folder_id, url, title, last_fetch_status, created_at) VALUES
      (10, 1, 'https://a.example/feed', 'A', 'ok', 0),
      (11, 1, 'https://b.example/feed', 'B', 'http-error', 0),
      (12, 2, 'https://c.example/feed', 'C', NULL, 0),
      (13, NULL, 'https://d.example/feed', 'D', 'not-modified', 0);
  `)
  addEntry(1, 10, 1000)
  addEntry(2, 10, 3000)
  addEntry(3, 11, 2000)
  addEntry(4, 12, null, 2500)
  addEntry(5, 13, 3000)
  clock = 10_000
  app = readerRoutes(() => clock)
})

describe('GET /entries', () => {
  it('lists every entry newest first, falling back to arrival time when unpublished', async () => {
    const { entries } = await page('view=all')
    expect(entries.map(e => e.id)).toEqual([5, 2, 4, 3, 1])
    expect(entries[2]).toMatchObject({
      feed_title: 'C',
      sort_at: 2500,
      read: false,
      starred: false,
    })
  })

  it('walks pages by cursor without repeating or skipping entries', async () => {
    const seen: number[] = []
    let cursor: string | null = ''
    while (cursor !== null) {
      const p = await page(
        `view=all&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      )
      seen.push(...p.entries.map(e => e.id))
      cursor = p.next
    }
    expect(seen).toEqual([5, 2, 4, 3, 1])
  })

  it('walks every entry oldest first by cursor without repeating or skipping', async () => {
    addEntry(6, 12, 3000)
    const seen: number[] = []
    let cursor: string | null = ''
    while (cursor !== null) {
      const p = await page(
        `view=all&sort=oldest&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      )
      seen.push(...p.entries.map(e => e.id))
      cursor = p.next
    }
    expect(seen).toEqual([1, 3, 4, 2, 5, 6])
  })

  it('rejects a cursor from the other sort order', async () => {
    const { next } = await page('view=all&limit=2')
    expect(
      (await request(`/entries?view=all&sort=oldest&cursor=${next}`)).status,
    ).toBe(400)
    const oldest = await page('view=all&sort=oldest&limit=2')
    expect(
      (await request(`/entries?view=all&cursor=${oldest.next}`)).status,
    ).toBe(400)
  })

  it('narrows to a folder or a feed', async () => {
    expect((await page('view=folder/1')).entries.map(e => e.id)).toEqual([
      2, 3, 1,
    ])
    expect((await page('view=feed/12')).entries.map(e => e.id)).toEqual([4])
  })

  it('shows only unread entries when asked', async () => {
    await request('/entries/2/state', send('PUT', { read: true }))
    expect((await page('view=all&unread=1')).entries.map(e => e.id)).toEqual([
      5, 4, 3, 1,
    ])
  })

  it('rejects an unknown view', async () => {
    expect((await request('/entries?view=tag/1')).status).toBe(400)
  })
})

describe('PUT /entries/:id/state', () => {
  it('persists read and star independently and reads them back', async () => {
    expect(
      EntryState.parse(
        await json('/entries/3/state', send('PUT', { starred: true })),
      ),
    ).toEqual({ read: false, starred: true, liked: false })
    expect(
      EntryState.parse(
        await json('/entries/3/state', send('PUT', { read: true })),
      ),
    ).toEqual({ read: true, starred: true, liked: false })
    expect((await page('view=starred')).entries).toMatchObject([
      { id: 3, read: true, starred: true },
    ])
    await json('/entries/3/state', send('PUT', { starred: false }))
    expect((await page('view=starred')).entries).toEqual([])
  })

  it('keeps the first read time when marked read twice', async () => {
    await json('/entries/1/state', send('PUT', { read: true }))
    clock = 20_000
    await json('/entries/1/state', send('PUT', { read: true }))
    expect(sqlite.prepare('SELECT read_at FROM entry_states').all()).toEqual([
      { read_at: 10_000 },
    ])
  })

  it('returns 404 for a missing entry and 400 for an empty patch', async () => {
    expect(
      (await request('/entries/99/state', send('PUT', { read: true }))).status,
    ).toBe(404)
    expect((await request('/entries/1/state', send('PUT', {}))).status).toBe(
      400,
    )
  })
})

describe('GET /entries/:id', () => {
  it('returns the stored bodies and does not mark the entry read', async () => {
    sqlite.exec(
      "UPDATE entries SET title_ja = 'タイトル', content_ja_html = '<p>訳</p>' WHERE id = 2",
    )
    const detail = EntryDetail.parse(await json('/entries/2'))
    expect(detail).toMatchObject({
      title: 'title 2',
      title_ja: 'タイトル',
      content_html: '<p>2</p>',
      content_ja_html: '<p>訳</p>',
      fulltext_html: null,
      read: false,
    })
    expect((await page('view=all&unread=1')).entries).toHaveLength(5)
  })
})

describe('POST /mark-read', () => {
  it('marks only the view entries that arrived before the list was loaded', async () => {
    const { as_of } = await page('view=folder/1')
    addEntry(6, 10, 500, as_of + 1)
    const res = await json(
      '/mark-read',
      send('POST', { view: 'folder/1', older_than: as_of }),
    )
    expect(res).toEqual({ marked: 3 })
    expect((await page('view=all&unread=1')).entries.map(e => e.id)).toEqual([
      5, 4, 6,
    ])
  })

  it('is a no-op the second time', async () => {
    await json('/mark-read', send('POST', { view: 'all', older_than: clock }))
    expect(
      await json(
        '/mark-read',
        send('POST', { view: 'all', older_than: clock }),
      ),
    ).toEqual({ marked: 0 })
  })
})

describe('POST /entries/read', () => {
  it('marks the listed entries read in one request and counts only new reads', async () => {
    await json('/entries/2/state', send('PUT', { read: true, starred: true }))
    clock = 20_000
    const res = await json(
      '/entries/read',
      send('POST', { ids: [1, 2, 3, 99] }),
    )
    expect(res).toEqual({ marked: 2 })
    expect(
      sqlite
        .prepare(
          'SELECT entry_id, read_at, starred_at FROM entry_states ORDER BY entry_id',
        )
        .all(),
    ).toEqual([
      { entry_id: 1, read_at: 20_000, starred_at: null },
      { entry_id: 2, read_at: 10_000, starred_at: 10_000 },
      { entry_id: 3, read_at: 20_000, starred_at: null },
    ])
    expect((await page('view=all&unread=1')).entries.map(e => e.id)).toEqual([
      5, 4,
    ])
  })

  it('is a no-op the second time', async () => {
    await json('/entries/read', send('POST', { ids: [1, 3] }))
    expect(await json('/entries/read', send('POST', { ids: [1, 3] }))).toEqual({
      marked: 0,
    })
  })

  it('rejects an empty batch and one over 200 ids', async () => {
    expect(
      (await request('/entries/read', send('POST', { ids: [] }))).status,
    ).toBe(400)
    const ids = Array.from({ length: 201 }, (_, i) => i + 1)
    expect((await request('/entries/read', send('POST', { ids }))).status).toBe(
      400,
    )
  })
})

describe('GET /tree', () => {
  it('groups feeds into folders with unread counts and fetch status', async () => {
    await json('/entries/2/state', send('PUT', { read: true, starred: true }))
    const tree = FolderTree.parse(await json('/tree'))
    expect(tree.unread).toBe(4)
    expect(tree.starred).toBe(1)
    expect(
      tree.folders.map(f => ({
        name: f.name,
        unread: f.unread,
        feeds: f.feeds.map(feed => [
          feed.title,
          feed.unread,
          feed.last_fetch_status,
        ]),
      })),
    ).toEqual([
      {
        name: 'Tech',
        unread: 2,
        feeds: [
          ['A', 1, 'ok'],
          ['B', 1, 'http-error'],
        ],
      },
      { name: 'News', unread: 1, feeds: [['C', 1, null]] },
    ])
    expect(tree.unfiled.map(f => f.title)).toEqual(['D'])
  })
})

describe('POST /events', () => {
  it('records open, dwell and click events stamped with server time', async () => {
    const res = await request(
      '/events',
      send('POST', [
        { kind: 'open', entry_id: 1 },
        { kind: 'dwell_ms', entry_id: 1, value: 4200 },
        { kind: 'click', entry_id: 1 },
      ]),
    )
    expect(res.status).toBe(204)
    expect(
      sqlite
        .prepare(
          'SELECT entry_id, kind, value, at FROM read_events ORDER BY id',
        )
        .all(),
    ).toEqual([
      { entry_id: 1, kind: 'open', value: null, at: 10_000 },
      { entry_id: 1, kind: 'dwell_ms', value: 4200, at: 10_000 },
      { entry_id: 1, kind: 'click', value: null, at: 10_000 },
    ])
  })

  it('rejects a dwell event without a duration', async () => {
    const res = await request(
      '/events',
      send('POST', [{ kind: 'dwell_ms', entry_id: 1 }]),
    )
    expect(res.status).toBe(400)
    expect(sqlite.prepare('SELECT * FROM read_events').all()).toEqual([])
  })
})
