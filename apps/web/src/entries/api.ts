import {
  type Cursor,
  EntryDetail,
  type EntryId,
  EntryPage,
  NewEntryCount,
  type SortOrder,
} from '@feed-reader/shared/entries'
import { type ListScope, viewPath } from '@feed-reader/shared/views'
import { request } from '../ui/request.ts'

export const api = {
  entries: (
    scope: ListScope,
    sort: SortOrder,
    cursor: Cursor | null,
    limit?: number,
  ) => {
    const params = new URLSearchParams({ view: viewPath(scope.view), sort })
    if (scope.unreadOnly) params.set('unread', '1')
    if (cursor) params.set('cursor', cursor)
    if (limit) params.set('limit', String(limit))
    return request(EntryPage, `/entries?${params}`)
  },
  newEntryCount: (scope: ListScope, since: number) => {
    const params = new URLSearchParams({
      view: viewPath(scope.view),
      since: String(since),
    })
    if (scope.unreadOnly) params.set('unread', '1')
    return request(NewEntryCount, `/entries/new-count?${params}`)
  },
  entry: (id: EntryId) => request(EntryDetail, `/entries/${id}`),
}
