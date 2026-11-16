import { z } from 'zod'
import { EMBEDDING_DIMS } from './enrich.ts'
import { EntrySummary, ViewParam } from './reader.ts'

const SearchText = z.string().trim().min(1).max(200)
const SearchView = ViewParam.default({ kind: 'all' })

export const SearchQuery = z.object({ q: SearchText, view: SearchView })
export type SearchQuery = z.infer<typeof SearchQuery>

export const SemanticSearchRequest = z.object({
  q: SearchText,
  vec: z.array(z.number()).length(EMBEDDING_DIMS),
  view: SearchView,
})
export type SemanticSearchRequest = z.input<typeof SemanticSearchRequest>

export const SearchHit = EntrySummary.extend({ snippet_html: z.string() })
export type SearchHit = z.infer<typeof SearchHit>

export const SearchResult = z.object({ hits: SearchHit.array() })
export type SearchResult = z.infer<typeof SearchResult>

export const SimilarEntry = EntrySummary.extend({ score: z.number() })
export type SimilarEntry = z.infer<typeof SimilarEntry>

export const SimilarEntries = z.object({
  related: SimilarEntry.array(),
  duplicates: SimilarEntry.array(),
})
export type SimilarEntries = z.infer<typeof SimilarEntries>
