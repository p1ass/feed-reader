import { outdatedPreviews, savePreview } from './d1.ts'
import { derivePreview, PREVIEW_VERSION } from './model.ts'

export const PREVIEW_BACKFILL_LIMIT = 500

export async function backfillPreviews(db: D1Database, limit: number) {
  const rows = await outdatedPreviews(db, PREVIEW_VERSION, limit)
  if (rows.length === 0) return { updated: 0, more: false }
  const written = await db.batch(
    rows.map(row =>
      savePreview(
        db,
        row.id,
        derivePreview(row.body, row.base),
        PREVIEW_VERSION,
      ),
    ),
  )
  return {
    updated: written.filter(r => r.results.length === 1).length,
    more: rows.length === limit,
  }
}
