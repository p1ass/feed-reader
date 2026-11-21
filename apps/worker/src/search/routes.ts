import { EntryId } from '@feed-reader/shared/entries'
import {
  type SearchHit,
  SearchQuery,
  type SearchResult,
  SemanticSearchRequest,
  type SimilarEntries,
} from '@feed-reader/shared/search'
import { Hono } from 'hono'
import { vectorOf, vectorsInView } from '../embeddings/service.ts'
import { displayedBodiesOf, summariesOf } from '../entries/service.ts'
import { htmlToText } from '../html.ts'
import { idParam, jsonBody, parseOr400 } from '../request.ts'
import { keywordRanking } from './d1.ts'
import {
  DUPLICATE_MIN,
  fuseRankings,
  RESULT_LIMIT,
  rankByCosine,
  type Scored,
  SIMILAR_LIMIT,
  searchTerms,
  snippetHtml,
} from './model.ts'

type Env = { Bindings: { DB: D1Database } }

async function toHits(
  db: D1Database,
  ids: EntryId[],
  terms: string[],
): Promise<SearchResult> {
  const [summaries, bodies] = await Promise.all([
    summariesOf(db, ids),
    displayedBodiesOf(db, ids),
  ])
  const hits: SearchHit[] = ids.flatMap(id => {
    const summary = summaries.get(id)
    if (!summary) return []
    const text = htmlToText(bodies.get(id) ?? '')
    return [{ ...summary, snippet_html: snippetHtml(text, terms) }]
  })
  return { hits }
}

export function searchRoutes() {
  const app = new Hono<Env>()

  app.get('/search', async c => {
    const query = parseOr400(c, SearchQuery, c.req.query())
    if (query instanceof Response) return query
    const terms = searchTerms(query.q)
    const ids = await keywordRanking(c.env.DB, terms, query.view)
    return c.json(await toHits(c.env.DB, ids, terms))
  })

  app.post('/search/semantic', async c => {
    const req = parseOr400(c, SemanticSearchRequest, await jsonBody(c))
    if (req instanceof Response) return req
    const db = c.env.DB
    const terms = searchTerms(req.q)
    const [keyword, vectors] = await Promise.all([
      keywordRanking(db, terms, req.view),
      vectorsInView(db, req.view, null),
    ])
    const semantic = rankByCosine(req.vec, vectors)
      .slice(0, RESULT_LIMIT)
      .map(s => s.id)
    const ids = fuseRankings([keyword, semantic]).slice(0, RESULT_LIMIT)
    return c.json(await toHits(db, ids, terms))
  })

  app.get('/entries/:id/similar', async c => {
    const id = parseOr400(c, idParam(EntryId), c.req.param('id'))
    if (id instanceof Response) return id
    const db = c.env.DB
    const vec = await vectorOf(db, id)
    if (!vec) {
      const empty: SimilarEntries = { related: [], duplicates: [] }
      return c.json(empty)
    }
    const ranked = rankByCosine(
      vec,
      await vectorsInView(db, { kind: 'all' }, id),
    )
    const duplicates = ranked
      .filter(s => s.score >= DUPLICATE_MIN)
      .slice(0, SIMILAR_LIMIT)
    const related = ranked
      .filter(s => s.score < DUPLICATE_MIN)
      .slice(0, SIMILAR_LIMIT)
    const summaries = await summariesOf(
      db,
      [...duplicates, ...related].map(s => s.id),
    )
    const withSummary = (scored: Scored[]) =>
      scored.flatMap(s => {
        const summary = summaries.get(s.id)
        return summary ? [{ ...summary, score: s.score }] : []
      })
    const result: SimilarEntries = {
      related: withSummary(related),
      duplicates: withSummary(duplicates),
    }
    return c.json(result)
  })

  return app
}
