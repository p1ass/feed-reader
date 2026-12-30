import {
  FeedId,
  FeedNode,
  FeedSettings,
  type FeedSource,
  Folder,
  type FolderChoice,
  FolderId,
  type FolderTree,
} from '@feed-reader/shared/subscriptions'
import { z } from 'zod'
import { FeedHealthRow, HEALTH_COLUMNS } from '../crawl/model.ts'

type FolderTarget = { sql: string; params: unknown[]; created: string | null }

function folderTarget(choice: FolderChoice): FolderTarget {
  switch (choice.kind) {
    case 'none':
      return { sql: 'NULL', params: [], created: null }
    case 'existing':
      return { sql: '?', params: [choice.id], created: null }
    case 'new':
      return {
        sql: '(SELECT id FROM folders WHERE name = ?)',
        params: [choice.name],
        created: choice.name,
      }
  }
}

function createFolder(db: D1Database, target: FolderTarget) {
  return target.created === null
    ? []
    : [
        db
          .prepare(
            'INSERT INTO folders (name, position) SELECT ?, coalesce(max(position) + 1, 0) FROM folders WHERE true ON CONFLICT (name) DO NOTHING',
          )
          .bind(target.created),
      ]
}

export async function folderMissing(db: D1Database, choice: FolderChoice) {
  if (choice.kind !== 'existing') return false
  const row = await db
    .prepare('SELECT 1 FROM folders WHERE id = ?')
    .bind(choice.id)
    .first()
  return row === null
}

export async function subscribedIds(db: D1Database, urls: string[]) {
  const { results } = await db
    .prepare(
      'SELECT id, url FROM feeds WHERE url IN (SELECT value FROM json_each(?))',
    )
    .bind(JSON.stringify(urls))
    .all()
  const rows = z.object({ id: FeedId, url: z.string() }).array().parse(results)
  return new Map(rows.map(r => [r.url, r.id]))
}

export async function feedWithUrl(db: D1Database, url: string) {
  const row = await db
    .prepare('SELECT id, title FROM feeds WHERE url = ?')
    .bind(url)
    .first()
  return row ? z.object({ id: FeedId, title: z.string() }).parse(row) : null
}

export async function insertFeed(
  db: D1Database,
  feed: {
    url: string
    source: FeedSource
    title: string
    siteUrl: string | null
    folder: FolderChoice
  },
  now: number,
): Promise<FeedId | null> {
  const target = folderTarget(feed.folder)
  const results = await db.batch([
    ...createFolder(db, target),
    db
      .prepare(
        `INSERT INTO feeds (folder_id, url, source, title, site_url, created_at) VALUES (${target.sql}, ?, ?, ?, ?, ?)
        ON CONFLICT (url) DO NOTHING RETURNING id`,
      )
      .bind(
        ...target.params,
        feed.url,
        feed.source,
        feed.title,
        feed.siteUrl,
        now,
      ),
  ])
  const row = results.at(-1)?.results[0]
  return row ? z.object({ id: FeedId }).parse(row).id : null
}

export async function feedSettings(db: D1Database, id: FeedId) {
  const row = await db
    .prepare(
      `SELECT id, title, url, folder_id,
        (SELECT count(*) FROM entries WHERE feed_id = feeds.id) AS entry_count
      FROM feeds WHERE id = ?`,
    )
    .bind(id)
    .first()
  return row ? FeedSettings.parse(row) : null
}

export async function moveFeed(
  db: D1Database,
  id: FeedId,
  folder: FolderChoice,
) {
  const target = folderTarget(folder)
  const results = await db.batch([
    ...createFolder(db, target),
    db
      .prepare(
        `UPDATE feeds SET folder_id = ${target.sql} WHERE id = ? RETURNING folder_id`,
      )
      .bind(...target.params, id),
  ])
  const row = results.at(-1)?.results[0]
  return row ? z.object({ folder_id: z.nullable(FolderId) }).parse(row) : null
}

export async function renameFeed(
  db: D1Database,
  id: FeedId,
  title: string,
): Promise<boolean> {
  const row = await db
    .prepare('UPDATE feeds SET title = ? WHERE id = ? RETURNING id')
    .bind(title, id)
    .first()
  return row !== null
}

export async function deleteFeed(
  db: D1Database,
  id: FeedId,
): Promise<number | null> {
  const [count, deleted] = await db.batch([
    db.prepare('SELECT count(*) AS n FROM entries WHERE feed_id = ?').bind(id),
    db.prepare('DELETE FROM feeds WHERE id = ? RETURNING id').bind(id),
  ])
  if (!deleted?.results.length) return null
  return z.object({ n: z.number() }).parse(count?.results[0]).n
}

export async function reorderFolders(
  db: D1Database,
  ids: FolderId[],
): Promise<boolean> {
  const { results } = await db
    .prepare(
      `UPDATE folders
      SET position = (SELECT key FROM json_each(?1) WHERE value = folders.id)
      WHERE json_array_length(?1) = (SELECT count(*) FROM folders)
        AND NOT EXISTS (
          SELECT 1 FROM folders WHERE id NOT IN (SELECT value FROM json_each(?1))
        )
      RETURNING id`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return results.length === ids.length
}

export type FolderRename =
  | { kind: 'renamed'; folder: Folder }
  | { kind: 'name-taken' }
  | { kind: 'not-found' }

export async function renameFolder(
  db: D1Database,
  id: FolderId,
  name: string,
): Promise<FolderRename> {
  const taken = await db
    .prepare('SELECT 1 FROM folders WHERE name = ? AND id != ?')
    .bind(name, id)
    .first()
  if (taken) return { kind: 'name-taken' }
  const row = await db
    .prepare(
      'UPDATE folders SET name = ? WHERE id = ? RETURNING id, name, position',
    )
    .bind(name, id)
    .first()
  return row
    ? { kind: 'renamed', folder: z.object(Folder.shape).parse(row) }
    : { kind: 'not-found' }
}

export type FolderDeletion = 'deleted' | 'not-empty' | 'not-found'

export async function deleteFolder(
  db: D1Database,
  id: FolderId,
): Promise<FolderDeletion> {
  const deleted = await db
    .prepare(
      'DELETE FROM folders WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM feeds WHERE folder_id = ?1) RETURNING id',
    )
    .bind(id)
    .first()
  if (deleted) return 'deleted'
  const exists = await db
    .prepare('SELECT 1 FROM folders WHERE id = ?')
    .bind(id)
    .first()
  return exists ? 'not-empty' : 'not-found'
}

const FeedFields = z.object(FeedNode.shape).omit({ health: true })

export async function folderTree(
  db: D1Database,
): Promise<Omit<FolderTree, 'starred' | 'liked'>> {
  const [folders, feeds] = await db.batch([
    db.prepare(
      'SELECT id, name, position FROM folders ORDER BY position, name',
    ),
    db.prepare(
      `SELECT f.id, f.folder_id, f.title, f.site_url, ${HEALTH_COLUMNS},
        (SELECT count(*) FROM entries e LEFT JOIN entry_states s ON s.entry_id = e.id
          WHERE e.feed_id = f.id AND s.read_at IS NULL) AS unread
      FROM feeds f ORDER BY f.title COLLATE NOCASE`,
    ),
  ])
  const feedNodes: FeedNode[] = (feeds?.results ?? []).map(row => ({
    ...FeedFields.parse(row),
    health: FeedHealthRow.parse(row),
  }))
  return {
    folders: z
      .array(z.object(Folder.shape))
      .parse(folders?.results)
      .map(folder => {
        const children = feedNodes.filter(f => f.folder_id === folder.id)
        return {
          id: folder.id,
          name: folder.name,
          unread: children.reduce((n, f) => n + f.unread, 0),
          feeds: children,
        }
      }),
    unfiled: feedNodes.filter(f => f.folder_id === null),
    unread: feedNodes.reduce((n, f) => n + f.unread, 0),
  }
}
