import type { EntryId } from '@feed-reader/shared/entries'
import { SearchResult, SimilarEntries } from '@feed-reader/shared/search'
import { type View, viewPath } from '@feed-reader/shared/views'
import { request } from '../ui/request.ts'

export const api = {
  search: (q: string, view: View) =>
    request(
      SearchResult,
      `/search?${new URLSearchParams({ q, view: viewPath(view) })}`,
    ),
  semanticSearch: (q: string, vec: number[], view: View) =>
    request(SearchResult, '/search/semantic', {
      method: 'POST',
      body: { q, vec, view: viewPath(view) },
    }),
  similar: (id: EntryId) => request(SimilarEntries, `/entries/${id}/similar`),
}
