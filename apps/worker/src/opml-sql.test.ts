import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { parseOpml } from './opml.ts'
import { opmlToSql } from './opml-sql.ts'

function migratedDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(
    readFileSync(
      join(import.meta.dirname, '../migrations/0001_init.sql'),
      'utf8',
    ),
  )
  return db
}

function snapshot(db: DatabaseSync) {
  return {
    folders: db.prepare('SELECT * FROM folders ORDER BY id').all(),
    feeds: db.prepare('SELECT * FROM feeds ORDER BY id').all(),
  }
}

describe('opmlToSql', () => {
  it('imports the Feedly export once and changes nothing on re-import', () => {
    const opml = parseOpml(
      readFileSync(
        join(import.meta.dirname, '../../../data/feedly.opml'),
        'utf8',
      ),
    )
    const db = migratedDb()
    db.exec(opmlToSql(opml, 1000))
    const first = snapshot(db)
    expect(first.folders).toHaveLength(4)
    expect(first.feeds).toHaveLength(95)

    db.exec(opmlToSql(opml, 2000))
    expect(snapshot(db)).toEqual(first)
  })

  it('moves a feed to its new folder when the OPML changes', () => {
    const db = migratedDb()
    const feed = {
      url: 'https://a.example/feed',
      title: "Bob's",
      siteUrl: null,
    }
    db.exec(
      opmlToSql({ folders: [{ name: 'A', feeds: [feed] }], unfiled: [] }, 0),
    )
    db.exec(
      opmlToSql(
        {
          folders: [
            { name: 'A', feeds: [] },
            { name: 'B', feeds: [feed] },
          ],
          unfiled: [],
        },
        0,
      ),
    )
    const rows = db
      .prepare(
        'SELECT feeds.title, folders.name FROM feeds JOIN folders ON folders.id = feeds.folder_id',
      )
      .all()
    expect(rows).toEqual([{ title: "Bob's", name: 'B' }])
  })
})
