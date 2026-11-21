import { EntryId } from '@feed-reader/shared/entries'
import { z } from 'zod'
import { DISPLAYED_BODY_SQL } from '../entries/model.ts'
import type { Preview } from './model.ts'

const PendingRow = z.object({
  id: EntryId,
  body: z.string().nullable(),
  base: z.string().nullable(),
})
type PendingRow = z.infer<typeof PendingRow>

export async function outdatedPreviews(
  db: D1Database,
  version: number,
  limit: number,
): Promise<PendingRow[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, ${DISPLAYED_BODY_SQL} AS body, coalesce(e.url, f.site_url) AS base
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE e.preview_version < ? ORDER BY e.id DESC LIMIT ?`,
    )
    .bind(version, limit)
    .all()
  return PendingRow.array().parse(results)
}

export function savePreview(
  db: D1Database,
  id: EntryId,
  preview: Preview,
  version: number,
) {
  return db
    .prepare(
      'UPDATE entries SET excerpt = ?, thumbnail_url = ?, preview_version = ? WHERE id = ? AND preview_version < ? RETURNING id',
    )
    .bind(preview.excerpt, preview.thumbnail_url, version, id, version)
}
