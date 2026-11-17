import { describe, expect, it } from 'vitest'
import { opmlToSql } from './opml-sql.ts'
import { migratedSqlite } from './testing/d1.ts'

describe('opmlToSql', () => {
  it('imports folders and feeds, quoting titles with apostrophes', () => {
    const db = migratedSqlite()

    db.exec(
      opmlToSql(
        {
          folders: [
            {
              name: 'Tech',
              feeds: [
                {
                  url: 'https://a.example/feed',
                  title: "Bob's",
                  siteUrl: 'https://a.example/',
                },
              ],
            },
          ],
          unfiled: [
            { url: 'https://b.example/feed', title: 'Loose', siteUrl: null },
          ],
        },
        1000,
      ),
    )

    expect(
      db
        .prepare(
          'SELECT feeds.title, feeds.site_url, folders.name AS folder, feeds.created_at FROM feeds LEFT JOIN folders ON folders.id = feeds.folder_id ORDER BY feeds.id',
        )
        .all(),
    ).toEqual([
      {
        title: "Bob's",
        site_url: 'https://a.example/',
        folder: 'Tech',
        created_at: 1000,
      },
      { title: 'Loose', site_url: null, folder: null, created_at: 1000 },
    ])
  })

  it('changes nothing when the same OPML is imported again later', () => {
    const db = migratedSqlite()
    const opml = {
      folders: [
        {
          name: 'Tech',
          feeds: [{ url: 'https://a.example/feed', title: 'A', siteUrl: null }],
        },
      ],
      unfiled: [{ url: 'https://b.example/feed', title: 'B', siteUrl: null }],
    }
    db.exec(opmlToSql(opml, 1000))

    db.exec(opmlToSql(opml, 2000))

    expect(db.prepare('SELECT id, name, position FROM folders').all()).toEqual([
      { id: 1, name: 'Tech', position: 0 },
    ])
    expect(
      db
        .prepare('SELECT id, folder_id, url, created_at FROM feeds ORDER BY id')
        .all(),
    ).toEqual([
      { id: 1, folder_id: 1, url: 'https://a.example/feed', created_at: 1000 },
      {
        id: 2,
        folder_id: null,
        url: 'https://b.example/feed',
        created_at: 1000,
      },
    ])
  })

  it('moves a feed to its new folder when the OPML changes', () => {
    const db = migratedSqlite()
    db.exec(
      opmlToSql(
        {
          folders: [
            {
              name: 'A',
              feeds: [
                { url: 'https://a.example/feed', title: 'Feed', siteUrl: null },
              ],
            },
          ],
          unfiled: [],
        },
        0,
      ),
    )

    db.exec(
      opmlToSql(
        {
          folders: [
            { name: 'A', feeds: [] },
            {
              name: 'B',
              feeds: [
                { url: 'https://a.example/feed', title: 'Feed', siteUrl: null },
              ],
            },
          ],
          unfiled: [],
        },
        0,
      ),
    )

    expect(
      db
        .prepare(
          'SELECT feeds.title, folders.name FROM feeds JOIN folders ON folders.id = feeds.folder_id',
        )
        .all(),
    ).toEqual([{ title: 'Feed', name: 'B' }])
  })
})
