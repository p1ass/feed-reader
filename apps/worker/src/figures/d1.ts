import type { EntryId } from '@feed-reader/shared/entries'
import type { Figure, FigureId } from '@feed-reader/shared/figures'
import { z } from 'zod'

const FigureRow = z.object({
  webp: z.union([z.instanceof(Uint8Array), z.array(z.number())]),
})

export async function figureImage(
  db: D1Database,
  id: FigureId,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const row = await db
    .prepare('SELECT webp FROM entry_figures WHERE id = ?')
    .bind(id)
    .first()
  return row ? new Uint8Array(FigureRow.parse(row).webp) : null
}

function bytesOf(figure: Figure): Uint8Array {
  return Uint8Array.from(atob(figure.webp_base64), c => c.charCodeAt(0))
}

export function replaceFigures(
  db: D1Database,
  entryId: EntryId,
  figures: Figure[],
) {
  return [
    db
      .prepare(
        `DELETE FROM entry_figures WHERE entry_id = ?1 AND id NOT IN (SELECT value FROM json_each(?2))
  AND EXISTS (SELECT 1 FROM entries WHERE id = ?1 AND enrich_state = 'done')`,
      )
      .bind(entryId, JSON.stringify(figures.map(f => f.id))),
    ...figures.map(figure =>
      db
        .prepare(
          `INSERT INTO entry_figures (id, entry_id, webp)
SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM entries WHERE id = ?2 AND enrich_state = 'done')
ON CONFLICT (id) DO NOTHING`,
        )
        .bind(figure.id, entryId, bytesOf(figure)),
    ),
  ]
}

export function moveFigures(
  db: D1Database,
  move: { from: EntryId; into: EntryId },
) {
  return db
    .prepare(
      'UPDATE entry_figures SET entry_id = ?1 WHERE entry_id = ?2 AND EXISTS (SELECT 1 FROM entries WHERE id = ?1)',
    )
    .bind(move.into, move.from)
}
