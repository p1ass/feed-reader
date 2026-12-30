import {
  CompleteRequest,
  FailRequest,
  LeaseRequest,
  type LeaseResponse,
} from '@feed-reader/shared/enrich'
import { EntryId } from '@feed-reader/shared/entries'
import { Hono } from 'hono'
import { saveEmbedding } from '../embeddings/service.ts'
import { replaceFigures } from '../figures/service.ts'
import { idParam, jsonBody, parseOr400 } from '../request.ts'
import { relayToSarashina, type SarashinaApi } from '../sarashina.ts'
import {
  applyTransition,
  leasableCount,
  leasableEntries,
  storedEnrichment,
} from './d1.ts'
import {
  type EnrichReport,
  LEASE_MS,
  reportedColumns,
  transition,
} from './model.ts'

type Env = {
  Bindings: {
    DB: D1Database
    ENRICH_TOKEN?: string
    SARASHINA_API_KEY?: string
  }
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

function attachments(db: D1Database, id: EntryId, report: EnrichReport) {
  switch (report.kind) {
    case 'complete': {
      const { embedding, fulltext_html, figures = [] } = report.request
      return [
        saveEmbedding(db, id, embedding),
        ...(fulltext_html ? replaceFigures(db, id, figures) : []),
      ]
    }
    case 'fail':
      return []
  }
}

async function applyReport(
  db: D1Database,
  id: EntryId,
  report: EnrichReport,
  now: number,
) {
  const found = await storedEnrichment(db, id)
  if (!found) return Response.json({ error: 'not found' }, { status: 404 })
  const to = transition(found.status, { kind: report.kind, now })
  if (!to) return Response.json({ state: found.status.state })

  const update = applyTransition(
    db,
    id,
    found.status,
    to,
    reportedColumns(report, found.stored),
  )
  const [result] = await db.batch([update, ...attachments(db, id, report)])
  if (result?.results.length !== 1) {
    return Response.json({ error: 'state changed, retry' }, { status: 409 })
  }
  return Response.json({ state: to.state })
}

export function enrichRoutes(now: () => number = () => Date.now()) {
  const app = new Hono<Env>()

  app.use(async (c, next) => {
    const expected = c.env.ENRICH_TOKEN
    const given = c.req.header('Authorization')?.replace(/^Bearer /, '')
    if (!expected || !given || !(await sameSecret(given, expected))) {
      return c.json({ error: 'unauthorized' }, 401)
    }
    await next()
  })

  app.get('/pending-count', async c =>
    c.json({ count: await leasableCount(c.env.DB, now()) }),
  )

  app.post('/lease', async c => {
    const req = parseOr400(c, LeaseRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const at = now()
    const leases = (await leasableEntries(db, at, req.limit)).flatMap(
      ({ entry, status }) => {
        const to = transition(status, {
          kind: 'lease',
          now: at,
          leaseMs: LEASE_MS,
        })
        return to ? [{ entry, from: status, to }] : []
      },
    )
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
      lease_until: at + LEASE_MS,
    }
    return c.json(response)
  })

  app.post('/:id/complete', async c => {
    const id = parseOr400(c, idParam(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const request = parseOr400(c, CompleteRequest, await jsonBody(c))
    if (request instanceof Response) return request
    return applyReport(c.env.DB, id, { kind: 'complete', request }, now())
  })

  app.post('/:id/fail', async c => {
    const id = parseOr400(c, idParam(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const request = parseOr400(c, FailRequest, await jsonBody(c))
    if (request instanceof Response) return request
    return applyReport(c.env.DB, id, { kind: 'fail', request }, now())
  })

  for (const api of [
    'translate',
    'chat/completions',
  ] satisfies SarashinaApi[]) {
    app.post(`/sarashina/${api}`, async c => {
      const apiKey = c.env.SARASHINA_API_KEY
      if (!apiKey) return c.json({ error: 'SARASHINA_API_KEY is not set' }, 503)
      return relayToSarashina(apiKey, api, await c.req.text())
    })
  }

  return app
}
