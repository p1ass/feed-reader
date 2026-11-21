import * as z from 'zod/mini'
import { EMBEDDING_DIMS } from './embeddings.ts'
import { EntrySummary } from './entries.ts'
import { ViewParam } from './views.ts'

const SearchText = z.string().check(z.trim(), z.minLength(1), z.maxLength(200))
const SearchView = z._default(ViewParam, { kind: 'all' })

export const SearchQuery = z.object({ q: SearchText, view: SearchView })
export type SearchQuery = z.infer<typeof SearchQuery>

export const SemanticSearchRequest = z.object({
  q: SearchText,
  vec: z.array(z.number()).check(z.length(EMBEDDING_DIMS)),
  view: SearchView,
})
export type SemanticSearchRequest = z.input<typeof SemanticSearchRequest>

export const SearchHit = z.extend(EntrySummary, { snippet_html: z.string() })
export type SearchHit = z.infer<typeof SearchHit>

export const SearchResult = z.object({ hits: z.array(SearchHit) })
export type SearchResult = z.infer<typeof SearchResult>

export const SimilarEntry = z.extend(EntrySummary, { score: z.number() })
export type SimilarEntry = z.infer<typeof SimilarEntry>

export const SimilarEntries = z.object({
  related: z.array(SimilarEntry),
  duplicates: z.array(SimilarEntry),
})
export type SimilarEntries = z.infer<typeof SimilarEntries>
