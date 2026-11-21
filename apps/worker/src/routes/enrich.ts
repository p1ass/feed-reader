import {
  CompleteRequest,
  FailRequest,
  LeasedEntry,
  LeaseRequest,
  type LeaseResponse,
} from '@feed-reader/shared/enrich'
import { EntryId } from '@feed-reader/shared/entries'
import { Hono } from 'hono'
import { z } from 'zod'
import {
  type EnrichEvent,
  type EnrichStatus,
  LEASABLE_SQL,
  statusFromRow,
  statusToRow,
  transition,
} from '../enrich-state.ts'
import { derivePreview, PREVIEW_VERSION } from '../preview.ts'

export type EnrichEnv = {
  DB: D1Database
  ENRICH_TOKEN?: string
}

export const LEASE_MS = 30 * 60 * 1000

export const enrichRoutes = new Hono<{ Bindings: EnrichEnv }>()

enrichRoutes.use(async (c, next) => {
  const expected = c.env.ENRICH_TOKEN
  const given = c.req.header('Authorization')?.replace(/^Bearer /, '')
  if (!expected || !given || !(await sameSecret(given, expected))) {
    return c.json({ error: 'unauthorized' }, 401)
  }
  await next()
})

enrichRoutes.get('/pending-count', async c => {
  const row = await c.env.DB.prepare(
    `SELECT count(*) AS count FROM entries WHERE ${LEASABLE_SQL}`,
  )
    .bind(Date.now())
    .first<{ count: number }>()
  return c.json({ count: row?.count ?? 0 })
})

enrichRoutes.post('/lease', async c => {
  const body = LeaseRequest.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: body.error.message }, 400)
  const db = c.env.DB
  const now = Date.now()
  const { results } = await db
    .prepare(
      `SELECT e.id, e.url, e.title, f.title AS feed_title, e.published_at, e.content_html,
  e.enrich_state, e.enrich_attempts, e.lease_until, e.enriched_at
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE ${LEASABLE_SQL}
ORDER BY coalesce(e.published_at, e.created_at) DESC
LIMIT ?`,
    )
    .bind(now, body.data.limit)
    .all()

  const event: EnrichEvent = { kind: 'lease', now, leaseMs: LEASE_MS }
  const leases = results.flatMap(row => {
    const from = statusFromRow(row)
    const to = transition(from, event)
    return to ? [{ entry: LeasedEntry.parse(row), from, to }] : []
  })
  const applied = leases.length
    ? await db.batch(
        leases.map(({ entry, from, to }) =>
          applyTransition(db, entry.id, from, to),
        ),
      )
    : []
  const response: LeaseResponse = {
    entries: leases
      .filter((_, i) => applied[i]?.results.length === 1)
      .map(l => l.entry),
    lease_until: now + LEASE_MS,
  }
  return c.json(response)
})

enrichRoutes.post('/:id/complete', async c => {
  const id = parseId(c.req.param('id'))
  const body = CompleteRequest.safeParse(await c.req.json().catch(() => null))
  if (id === null || !body.success) {
    return c.json({ error: body.error?.message ?? 'bad id' }, 400)
  }
  return applyEvent(
    c.env.DB,
    id,
    { kind: 'complete', now: Date.now() },
    body.data,
  )
})

enrichRoutes.post('/:id/fail', async c => {
  const id = parseId(c.req.param('id'))
  const body = FailRequest.safeParse(await c.req.json().catch(() => null))
  if (id === null || !body.success) {
    return c.json({ error: body.error?.message ?? 'bad id' }, 400)
  }
  return applyEvent(c.env.DB, id, { kind: 'fail', now: Date.now() }, body.data)
})

async function applyEvent(
  db: D1Database,
  id: EntryId,
  event: Exclude<EnrichEvent, { kind: 'lease' }>,
  body: CompleteRequest | FailRequest,
) {
  const row = await db
    .prepare(
      `SELECT e.enrich_state, e.enrich_attempts, e.lease_until, e.enriched_at, e.content_html, e.fulltext_html, e.title_ja, e.content_ja_html, e.summary, coalesce(e.url, f.site_url) AS base
FROM entries e JOIN feeds f ON f.id = e.feed_id WHERE e.id = ?`,
    )
    .bind(id)
    .first()
  if (!row) return Response.json({ error: 'not found' }, { status: 404 })
  const from = statusFromRow(row)
  const to = transition(from, event)
  if (!to) return Response.json({ state: from.state })

  const update = applyTransition(
    db,
    id,
    from,
    to,
    extraColumns(event, body, BodyRow.parse(row)),
  )
  const [result] = await db.batch(
    'embedding' in body
      ? [update, saveEmbedding(db, id, body.embedding)]
      : [update],
  )
  if (result?.results.length !== 1) {
    return Response.json({ error: 'state changed, retry' }, { status: 409 })
  }
  return Response.json({ state: to.state })
}

const BodyRow = z.object({
  content_html: z.string().nullable(),
  fulltext_html: z.string().nullable(),
  title_ja: z.string().nullable(),
  content_ja_html: z.string().nullable(),
  summary: z.string().nullable(),
  base: z.string().nullable(),
})

function extraColumns(
  event: EnrichEvent,
  body: CompleteRequest | FailRequest,
  row: z.infer<typeof BodyRow>,
): Record<string, string | number | null> {
  if (event.kind === 'complete' && 'lang' in body) {
    const fulltext = body.fulltext_html ?? row.fulltext_html
    const translated = body.content_ja_html ?? row.content_ja_html
    const preview = derivePreview(
      translated ?? fulltext ?? row.content_html,
      row.base,
    )
    return {
      fulltext_html: fulltext,
      lang: body.lang,
      title_ja: body.title_ja ?? row.title_ja,
      content_ja_html: translated,
      summary: body.summary ?? row.summary,
      enrich_error: null,
      excerpt: preview.excerpt,
      thumbnail_url: preview.thumbnail_url,
      preview_version: PREVIEW_VERSION,
    }
  }
  if ('error' in body) return { enrich_error: body.error }
  return {}
}

function applyTransition(
  db: D1Database,
  id: EntryId,
  from: EnrichStatus,
  to: EnrichStatus,
  extra: Record<string, string | number | null> = {},
) {
  const set = { ...statusToRow(to), ...extra }
  const before = statusToRow(from)
  return db
    .prepare(
      `UPDATE entries SET ${Object.keys(set)
        .map(k => `${k} = ?`)
        .join(', ')}
WHERE id = ? AND enrich_state = ? AND enrich_attempts = ? AND lease_until IS ? AND enriched_at IS ?
RETURNING id`,
    )
    .bind(
      ...Object.values(set),
      id,
      before.enrich_state,
      before.enrich_attempts,
      before.lease_until,
      before.enriched_at,
    )
}

function saveEmbedding(db: D1Database, id: EntryId, embedding: number[]) {
  return db
    .prepare(
      `INSERT INTO entry_embeddings (entry_id, dims, vec)
SELECT ?, ?, ? WHERE EXISTS (SELECT 1 FROM entries WHERE id = ? AND enrich_state = 'done')
ON CONFLICT (entry_id) DO UPDATE SET dims = excluded.dims, vec = excluded.vec`,
    )
    .bind(
      id,
      embedding.length,
      new Uint8Array(new Float32Array(embedding).buffer),
      id,
    )
}

function parseId(raw: string): EntryId | null {
  const parsed = EntryId.safeParse(Number(raw))
  return parsed.success ? parsed.data : null
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder()
  const [ha, hb] = await Promise.all(
    [a, b].map(s => crypto.subtle.digest('SHA-256', encoder.encode(s))),
  )
  const x = new Uint8Array(ha as ArrayBuffer)
  const y = new Uint8Array(hb as ArrayBuffer)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}
