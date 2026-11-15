import type { Opml } from './opml.ts'

export function opmlToSql(opml: Opml, now: number): string {
  const folders = opml.folders.map(
    (folder, position) =>
      `INSERT INTO folders (name, position) VALUES (${quote(folder.name)}, ${position}) ON CONFLICT (name) DO UPDATE SET position = excluded.position WHERE position IS NOT excluded.position;`,
  )
  const feeds = [
    ...opml.folders.flatMap(folder =>
      folder.feeds.map(feed => ({
        feed,
        folderId: `(SELECT id FROM folders WHERE name = ${quote(folder.name)})`,
      })),
    ),
    ...opml.unfiled.map(feed => ({ feed, folderId: 'NULL' })),
  ].map(
    ({ feed, folderId }) =>
      `INSERT INTO feeds (folder_id, url, title, site_url, created_at) VALUES (${folderId}, ${quote(feed.url)}, ${quote(feed.title)}, ${quote(feed.siteUrl)}, ${now}) ON CONFLICT (url) DO UPDATE SET folder_id = excluded.folder_id, title = excluded.title, site_url = excluded.site_url WHERE (folder_id, title, site_url) IS NOT (excluded.folder_id, excluded.title, excluded.site_url);`,
  )
  return [...folders, ...feeds].join('\n')
}

function quote(value: string | null): string {
  return value === null ? 'NULL' : `'${value.replaceAll("'", "''")}'`
}
