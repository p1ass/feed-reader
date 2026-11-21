import { EntryId } from '@feed-reader/shared/entries'
import {
  type ArrangedStory,
  FrontPageArrangement,
  FrontPageRequest,
} from '@feed-reader/shared/front-page'
import { Hono } from 'hono'
import { z } from 'zod'
import { dot, vectorFromHex } from '../search/rank.ts'
import {
  fromEntries,
  jsonBody,
  parseOr400,
  SummaryRow,
  summaryColumns,
} from './reader.ts'

type Env = { Bindings: { DB: D1Database } }
type Candidate = z.infer<typeof SummaryRow>
type Signal = { weight: number; vec: Float32Array }

const MIN_SIGNALS = 5
const SIGNAL_LIMIT = 500
const UNEMBEDDED_PENALTY = 0.8

const VectorRow = z.object({ id: EntryId, vec: z.string() })
const SignalRow = VectorRow.extend({ weight: z.number() })

async function loadCandidates(db: D1Database, req: FrontPageRequest) {
  const ids = [...new Set(req.ids)]
  const { results } = await db
    .prepare(
      `SELECT ${summaryColumns} ${fromEntries}
      WHERE e.id IN (SELECT value FROM json_each(?)) AND s.read_at IS NULL`,
    )
    .bind(JSON.stringify(ids))
    .all()
  const rows = new Map(
    SummaryRow.array()
      .parse(results)
      .map(r => [r.id, r]),
  )
  return ids
    .flatMap(id => {
      const row = rows.get(id)
      return row ? [row] : []
    })
    .slice(0, req.size)
}

async function loadVectors(db: D1Database, ids: EntryId[]) {
  const { results } = await db
    .prepare(
      `SELECT entry_id AS id, hex(vec) AS vec FROM entry_embeddings
      WHERE entry_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all()
  return new Map(
    VectorRow.array()
      .parse(results)
      .map(r => [r.id, vectorFromHex(r.vec)]),
  )
}

async function loadSignals(
  db: D1Database,
  exclude: EntryId[],
): Promise<Signal[]> {
  const { results } = await db
    .prepare(
      `WITH engaged AS (
        SELECT entry_id, max(at) AS at FROM read_events GROUP BY entry_id
        HAVING sum(kind = 'open') >= 2 OR sum(CASE WHEN kind = 'dwell_ms' THEN value ELSE 0 END) >= 3000
      ), marks AS (
        SELECT entry_id, liked_at AS at, 1.0 AS weight FROM entry_states WHERE liked_at IS NOT NULL
        UNION ALL SELECT entry_id, starred_at, 0.85 FROM entry_states WHERE starred_at IS NOT NULL
        UNION ALL SELECT entry_id, at, 0.7 FROM engaged
      )
      SELECT m.entry_id AS id, max(m.weight) AS weight, hex(x.vec) AS vec
      FROM marks m JOIN entry_embeddings x ON x.entry_id = m.entry_id
      WHERE m.entry_id NOT IN (SELECT value FROM json_each(?))
      GROUP BY m.entry_id ORDER BY max(m.at) DESC LIMIT ?`,
    )
    .bind(JSON.stringify(exclude), SIGNAL_LIMIT)
    .all()
  return SignalRow.array()
    .parse(results)
    .map(r => ({ weight: r.weight, vec: vectorFromHex(r.vec) }))
}

function minMax(values: number[]) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  return values.map(v => (max === min ? 1 : (v - min) / (max - min)))
}

function recencyScores(candidates: Candidate[]) {
  const perFeed = new Map<number, number>()
  for (const c of candidates) {
    perFeed.set(c.feed_id, (perFeed.get(c.feed_id) ?? 0) + 1)
  }
  const freshness = minMax(candidates.map(c => c.sort_at))
  return new Map(
    candidates.map((c, i) => [
      c.id,
      0.6 * (freshness[i] ?? 0) + 0.4 / (perFeed.get(c.feed_id) ?? 1),
    ]),
  )
}

function scoreStories(
  candidates: Candidate[],
  vectors: Map<EntryId, Float32Array>,
  signals: Signal[],
): ArrangedStory[] {
  const recency = recencyScores(candidates)
  const byRecency = (c: Candidate, factor = 1): ArrangedStory => ({
    ...c,
    score: (recency.get(c.id) ?? 0) * factor,
    basis: 'recency',
  })
  if (signals.length < MIN_SIGNALS) return candidates.map(c => byRecency(c))

  const embedded = candidates.flatMap(c => {
    const vec = vectors.get(c.id)
    return vec ? [{ id: c.id, vec }] : []
  })
  const similarity = minMax(
    embedded.map(({ vec }) =>
      Math.max(...signals.map(s => s.weight * dot(vec, s.vec))),
    ),
  )
  const scores = new Map(embedded.map(({ id }, i) => [id, similarity[i] ?? 0]))
  return candidates.map(c => {
    const score = scores.get(c.id)
    return score === undefined
      ? byRecency(c, UNEMBEDDED_PENALTY)
      : { ...c, score, basis: 'similar' }
  })
}

function place(stories: ArrangedStory[], headlines: number) {
  const ranked = [...stories].sort(
    (a, b) => b.score - a.score || b.sort_at - a.sort_at,
  )
  const lead: ArrangedStory[] = []
  const feeds = new Set<number>()
  for (const story of ranked) {
    if (lead.length < headlines && !feeds.has(story.feed_id)) {
      lead.push(story)
      feeds.add(story.feed_id)
    }
  }
  for (const story of ranked) {
    if (lead.length < headlines && !lead.includes(story)) lead.push(story)
  }
  return [...lead, ...ranked.filter(story => !lead.includes(story))]
}

export function editionRoutes() {
  const app = new Hono<Env>()

  app.post('/front-page', async c => {
    const req = parseOr400(c, FrontPageRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const candidates = await loadCandidates(db, req)
    const ids = candidates.map(c => c.id)
    const [vectors, signals] = await Promise.all([
      loadVectors(db, ids),
      loadSignals(db, ids),
    ])
    const edition = FrontPageArrangement.parse({
      stories: place(scoreStories(candidates, vectors, signals), req.headlines),
      basis: signals.length < MIN_SIGNALS ? 'recency' : 'signals',
      signals: signals.length,
    })
    return c.json(edition)
  })

  return app
}
