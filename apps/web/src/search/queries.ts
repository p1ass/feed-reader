import type { EntryId } from '@feed-reader/shared/entries'
import type { EntryState } from '@feed-reader/shared/entry-states'
import type { SearchResult } from '@feed-reader/shared/search'
import { type View, viewPath } from '@feed-reader/shared/views'
import {
  keepPreviousData,
  type QueryClient,
  queryOptions,
  useQuery,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { api } from './api.ts'
import { embedQuery, startEmbedder, useEmbedder } from './embedder.ts'
import { pickResults, searchStatus } from './model.ts'

const keywordSearchQuery = (q: string, view: View) =>
  queryOptions({
    queryKey: ['search', 'keyword', viewPath(view), q],
    queryFn: () => api.search(q, view),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  })

const hybridSearchQuery = (q: string, view: View, ready: boolean) =>
  queryOptions({
    queryKey: ['search', 'hybrid', viewPath(view), q],
    queryFn: async () => api.semanticSearch(q, await embedQuery(q), view),
    enabled: q !== '' && ready,
    staleTime: 5 * 60_000,
  })

export function useSearch(q: string, view: View) {
  const searching = q !== ''
  const embedder = useEmbedder()
  const keyword = useQuery(keywordSearchQuery(q, view))
  const hybrid = useQuery(hybridSearchQuery(q, view, embedder.kind === 'ready'))
  const results = pickResults(keyword, hybrid)

  useEffect(() => {
    if (searching) startEmbedder()
  }, [searching])

  return {
    hits: results?.data.hits ?? [],
    status: results ? 'success' : keyword.status,
    summary: searching ? searchStatus(embedder, results, hybrid.isError) : null,
    retry: () => void keyword.refetch(),
  } as const
}

export const similarQuery = (id: EntryId) =>
  queryOptions({
    queryKey: ['similar', id],
    queryFn: () => api.similar(id),
    staleTime: 5 * 60_000,
  })

export function patchSearchHits(
  client: QueryClient,
  id: EntryId,
  state: Partial<EntryState>,
) {
  client.setQueriesData<SearchResult>(
    { queryKey: ['search'] },
    data =>
      data && {
        hits: data.hits.map(h => (h.id === id ? { ...h, ...state } : h)),
      },
  )
}
